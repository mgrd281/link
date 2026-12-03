import "server-only";

import { isEventFeedProvider, type EventFeedProvider } from "@linkyo/blocks/rules";

import type { Database } from "@/lib/supabase/database.types";
import { toJson } from "@/lib/supabase/json";
import type { Db } from "@/lib/supabase/server";

import { FEED_INTERVAL_HOURS, LEASE_SECONDS, SYNC_BATCH, SYNC_BUDGET_MS, SYNC_CHUNK, SYNC_CONCURRENCY, SYNC_DAILY_CALLS, SYNC_RATE_PER_SECOND } from "../limits";
import type { FeedErrorCode, FeedProblem } from "../types";

import { readShows, type FeedProvider } from "./provider";
import { RpcFailed, takeCalls, type QuotaAnswer } from "./quota";
import { feedHash } from "./ticketmaster";
import { FeedUnavailable } from "./unavailable";

/**
 * Tour dates from ticket providers (ADR 0104): the scheduled job behind /api/maintenance/event-feeds. It reads the
 * feeds that are due from their provider and stores the answers; nothing here writes a page document.
 *
 *  - Feeds are claimed SYNC_CHUNK at a time (event_feeds_claim, each leased for LEASE_SECONDS), so a run never leases
 *    feeds it will not reach, and no new chunk is claimed once SYNC_BUDGET_MS have passed or SYNC_BATCH were taken.
 *  - A chunk goes through a pool of SYNC_CONCURRENCY workers behind one rate gate of SYNC_RATE_PER_SECOND starts a
 *    second for the whole run, so the provider never sees more than that, however fast or slow it answers.
 *  - Each feed draws one call from the `sync` share of the day's quota, and a second one only when the provider lists
 *    no shows at all, to ask whether it still knows the artist (`readShows`). A spent share stops the run: the feed and
 *    every feed of the chunk not started yet are recorded as `quota` (they are due again the next UTC day). Our key
 *    refused (`unauthorized`) stops it too; the feeds not started are left to their lease.
 *  - An answer is stored only under its own claim (event_feed_store), so overlapping or repeated runs never write over
 *    each other; pages whose shows changed are revalidated once at the end.
 */

export interface SyncDeps {
  /** The service client: every function the job calls is service_role only. */
  service: Db;
  provider: (id: EventFeedProvider) => FeedProvider | null;
  now: () => Date;
  revalidate: (usernames: string[]) => void;
  sleep: (ms: number) => Promise<void>;
  /** Milliseconds, for the budget and the rate gate (fake time in tests). */
  clock: () => number;
}

/** One feed the job holds: its row, its claim and the account's address. */
export type Claimed = Database["public"]["Functions"]["event_feeds_claim"]["Returns"][number];

/** What happened to one feed: stored (changed or the same), the claim lost, not tried, or the failure recorded. */
export type SyncOutcome = "changed" | "same" | "lost" | "skipped" | FeedErrorCode;

export interface SyncRun {
  claimed: number;
  /** Stored under their claim (changed or not). */
  synced: number;
  changed: number;
  /** The provider could not be read or no longer knows the artist, or the database failed for that feed. */
  failed: number;
  /** Not tried: an unknown or unconfigured provider, the quota spent, or the claim lost meanwhile. */
  skipped: number;
  /** The day's sync share ran out during this run. */
  quota: boolean;
}

/** Never aborted: the job lets every call it started finish (each has its own UPSTREAM_TIMEOUT_MS). */
const NO_ABORT = new AbortController().signal;

async function recordFailure(service: Db, claimed: Claimed, code: FeedErrorCode): Promise<void> {
  const { error } = await service.rpc("event_feed_failed", { feed: claimed.feed, feed_claim: claimed.claim, code });
  if (error) throw new RpcFailed(error);
}

/**
 * A gate of `perSecond` starts in any one second (a sliding window), driven by deps.clock and deps.sleep. Callers wait
 * in the order they arrive.
 */
export function rateGate({ clock, sleep }: Pick<SyncDeps, "clock" | "sleep">, perSecond: number): () => Promise<void> {
  const starts: number[] = [];
  let queue: Promise<void> = Promise.resolve();
  const pass = async (): Promise<void> => {
    for (;;) {
      const now = clock();
      while (starts.length > 0 && now - (starts[0] ?? now) >= 1000) starts.shift();
      const oldest = starts[0];
      if (starts.length < perSecond || oldest === undefined) {
        starts.push(now);
        return;
      }
      await sleep(oldest + 1000 - now);
    }
  };
  return () => {
    const turn = queue.then(pass);
    queue = turn.catch(() => undefined);
    return turn;
  };
}

/**
 * Reads one claimed feed and stores or records the result. `gate` is awaited right before the provider call. Throws
 * RpcFailed when the database fails (the feed's lease then simply ends).
 */
export async function syncOne(deps: SyncDeps, claimed: Claimed, gate: () => Promise<void> = () => Promise.resolve()): Promise<SyncOutcome> {
  const provider = isEventFeedProvider(claimed.provider) ? deps.provider(claimed.provider) : null;
  if (!provider) return "skipped";
  if ((await takeCalls(deps.service, { wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS })) !== "ok") {
    await recordFailure(deps.service, claimed, "quota");
    return "quota";
  }
  await gate();
  // An empty answer asks the provider once more whether it still knows the artist: one more call of the sync share,
  // behind the same rate gate; with the share spent, the empty list is stored and the next read asks again.
  const more = async (): Promise<boolean> => {
    if ((await takeCalls(deps.service, { wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS }).catch((): QuotaAnswer => "quota")) !== "ok") return false;
    await gate();
    return true;
  };
  let shows: Awaited<ReturnType<FeedProvider["shows"]>>;
  try {
    shows = await readShows(provider, claimed.external_id, { now: deps.now(), signal: NO_ABORT }, more);
  } catch (error) {
    const code: FeedProblem = error instanceof FeedUnavailable ? error.code : "upstream";
    await recordFailure(deps.service, claimed, code);
    return code;
  }
  if (shows === null) {
    await recordFailure(deps.service, claimed, "notFound");
    return "notFound";
  }
  const { data, error } = await deps.service.rpc("event_feed_store", {
    feed: claimed.feed,
    feed_claim: claimed.claim,
    feed_items: toJson(shows.items),
    feed_hash: feedHash(shows.items),
    feed_total: shows.total,
    interval_hours: FEED_INTERVAL_HOURS,
  });
  if (error) throw new RpcFailed(error);
  // null: the claim was lost (another run holds the feed now); nothing was written.
  if (typeof data !== "boolean") return "lost";
  return data ? "changed" : "same";
}

type Stop = "quota" | "unauthorized";

/**
 * One run of the job (see the file head). Throws RpcFailed when the first claim fails (missingInDatabase tells a
 * database without the migration); a later claim that fails ends the run with what it has done.
 */
export async function runDueFeeds(deps: SyncDeps): Promise<SyncRun> {
  const started = deps.clock();
  const gate = rateGate(deps, SYNC_RATE_PER_SECOND);
  const run: SyncRun = { claimed: 0, synced: 0, changed: 0, failed: 0, skipped: 0, quota: false };
  const changed = new Set<string>();
  const halt: { reason: Stop | null } = { reason: null };
  /** Read through a call: the workers change it while the loop awaits them. */
  const stopped = (): Stop | null => halt.reason;

  const count = (claimed: Claimed, outcome: SyncOutcome | "database") => {
    switch (outcome) {
      case "changed":
        run.changed += 1;
        run.synced += 1;
        changed.add(claimed.username);
        return;
      case "same":
        run.synced += 1;
        return;
      case "lost":
      case "skipped":
        run.skipped += 1;
        return;
      case "quota":
        run.skipped += 1;
        run.quota = true;
        halt.reason ??= "quota";
        return;
      case "unauthorized":
        run.failed += 1;
        if (halt.reason === null) {
          halt.reason = "unauthorized";
          console.error("event_feeds_unauthorized");
        }
        return;
      default:
        run.failed += 1;
    }
  };

  while (halt.reason === null && run.claimed < SYNC_BATCH && deps.clock() - started < SYNC_BUDGET_MS) {
    const { data, error } = await deps.service.rpc("event_feeds_claim", { max_feeds: Math.min(SYNC_CHUNK, SYNC_BATCH - run.claimed), lease_seconds: LEASE_SECONDS });
    if (error) {
      if (run.claimed === 0) throw new RpcFailed(error);
      console.error("event_feeds_claim_failed", { code: error.code });
      break;
    }
    const chunk = Array.isArray(data) ? data : [];
    if (chunk.length === 0) break;
    run.claimed += chunk.length;

    let next = 0;
    const worker = async () => {
      while (halt.reason === null) {
        const claimed = chunk[next];
        if (claimed === undefined) return;
        next += 1;
        let outcome: SyncOutcome | "database";
        try {
          outcome = await syncOne(deps, claimed, gate);
        } catch (error) {
          outcome = "database";
          console.error("event_feeds_database", { code: error instanceof RpcFailed ? error.code : "" });
        }
        count(claimed, outcome);
      }
    };
    await Promise.all(Array.from({ length: Math.min(SYNC_CONCURRENCY, chunk.length) }, worker));

    // The share is spent: the feeds of this chunk that were never started are due again the next UTC day.
    if (stopped() === "quota") {
      for (const claimed of chunk.slice(next)) {
        run.skipped += 1;
        try {
          await recordFailure(deps.service, claimed, "quota");
        } catch {
          // Its lease ends on its own; the next run takes it.
        }
      }
    }
  }

  if (changed.size > 0) deps.revalidate([...changed]);
  return run;
}
