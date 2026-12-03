import type { FeedShow } from "@linkyo/blocks/event-feeds";
import type { EventFeedProvider } from "@linkyo/blocks/rules";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { missingInDatabase } from "@/lib/supabase/missing";
import type { Db } from "@/lib/supabase/server";

import { FEED_INTERVAL_HOURS, LEASE_SECONDS, SYNC_BATCH, SYNC_BUDGET_MS, SYNC_CHUNK, SYNC_CONCURRENCY, SYNC_DAILY_CALLS, SYNC_RATE_PER_SECOND } from "../limits";
import type { FeedArtist } from "../types";

import type { FeedProvider, FeedShows } from "./provider";
import { RpcFailed } from "./quota";
import { type Claimed, rateGate, runDueFeeds, syncOne, type SyncDeps } from "./sync";
import { createTicketmaster, feedHash } from "./ticketmaster";
import { FeedUnavailable } from "./unavailable";

/**
 * The scheduled job (ADR 0104, spec §5.4 and §10.1): chunked claims, a pool of SYNC_CONCURRENCY, SYNC_RATE_PER_SECOND
 * starts a second and the SYNC_BUDGET_MS edge, all on a virtual clock: `sleep` registers a timer and `drive` moves the
 * clock to the next one only once every promise that can move has moved. The database and the provider are fakes;
 * the global fetch throws.
 */

// ---------------------------------------------------------------------------------------------------- virtual time

function virtualTime(start = 1_800_000_000_000) {
  let now = start;
  let order = 0;
  const timers: { at: number; order: number; resolve: () => void }[] = [];
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      timers.push({ at: now + Math.max(0, ms), order: order++, resolve });
    });
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

  /** Runs `promise` to the end, moving the clock from timer to timer whenever nothing else can happen. */
  async function drive<T>(promise: Promise<T>): Promise<T> {
    const state = { settled: false };
    const done = promise.finally(() => {
      state.settled = true;
    });
    done.catch(() => undefined);
    let idle = 0;
    for (let step = 0; step < 200_000; step += 1) {
      await settle();
      if (state.settled) return done;
      timers.sort((a, b) => a.at - b.at || a.order - b.order);
      const next = timers.shift();
      if (!next) {
        // Nothing on the virtual clock: give real work (a Response body, a stream) a moment, then give up.
        idle += 1;
        if (idle > 50) throw new Error("the run waits for something that never comes");
        await new Promise((resolve) => setTimeout(resolve, 1));
        continue;
      }
      idle = 0;
      now = Math.max(now, next.at);
      next.resolve();
    }
    throw new Error("the run did not end");
  }

  return { clock: () => now, sleep, drive, elapsed: () => now - start };
}

type Time = ReturnType<typeof virtualTime>;

// ---------------------------------------------------------------------------------------------------- fakes

const SHOW: FeedShow = { id: "Z7Tf00001", date: "2027-05-14", time: "20:00", city: "Leipzig", venue: "Werk 2", country: "DE", url: "https://www.ticketmaster.de/event/Z7Tf00001", status: "onsale" };
const SHOWS: FeedShows = { items: [SHOW], total: 1 };

function claimed(n: number, overrides: Partial<Claimed> = {}): Claimed {
  const tag = String(n).padStart(4, "0");
  return { feed: `feed-${tag}`, claim: `claim-${tag}`, username: `artist${tag}`, provider: "ticketmaster", external_id: `K8vZ9T${tag}`, fail_count: 0, ...overrides };
}
const many = (count: number) => Array.from({ length: count }, (_, index) => claimed(index + 1));

interface RpcCall {
  name: string;
  args: Record<string, unknown>;
  at: number;
}
interface DbError {
  code: string;
  message: string;
}

interface WorldOptions {
  /** The feeds that are due, handed out in order, at most `max_feeds` a claim. */
  due?: Claimed[];
  /** At most this many feeds per claim (the database may hand out fewer than asked). */
  perClaim?: number;
  /** The answer to the n-th quota take (1-based). */
  quota?: (n: number) => string;
  /** The answer of event_feed_store for a feed: changed, the same, or the claim lost (null). */
  store?: (feed: string) => boolean | null;
  storeError?: (feed: string) => DbError | null;
  claimError?: (n: number) => DbError | null;
  /** How long one provider call takes. */
  callMs?: number | ((id: string) => number);
  /** What the provider answers (after callMs). */
  shows?: (id: string) => FeedShows | null | Error;
  /** What the artist lookup answers: asked only after a read that lists no shows at all. */
  artist?: (id: string) => FeedArtist | null | Error;
  /** The provider for an id (null: not configured). */
  provider?: (id: EventFeedProvider) => FeedProvider | null;
}

function world(time: Time, options: WorldOptions = {}) {
  const due = [...(options.due ?? [])];
  const rpc: RpcCall[] = [];
  const revalidated: string[][] = [];
  const starts: number[] = [];
  const lookups: number[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let takes = 0;
  let claims = 0;

  const answer = (data: unknown, error: DbError | null = null) => Promise.resolve({ data: error ? null : data, error });

  const service = {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpc.push({ name, args, at: time.clock() });
      switch (name) {
        case "event_feeds_claim": {
          claims += 1;
          const error = options.claimError?.(claims) ?? null;
          if (error) return answer(null, error);
          const wanted = Math.min(Number(args.max_feeds), options.perClaim ?? Number.POSITIVE_INFINITY);
          return answer(due.splice(0, wanted));
        }
        case "event_feed_quota_take":
          takes += 1;
          return answer(options.quota?.(takes) ?? "ok");
        case "event_feed_store": {
          const feed = String(args.feed);
          const error = options.storeError?.(feed) ?? null;
          return error ? answer(null, error) : answer(options.store ? options.store(feed) : true);
        }
        case "event_feed_failed":
          return answer(null);
        default:
          throw new Error(`unexpected rpc ${name}`);
      }
    },
  } as unknown as Db;

  const fake: FeedProvider = {
    id: "ticketmaster",
    search: () => Promise.reject(new Error("the job never searches")),
    artist(id) {
      lookups.push(time.clock());
      const result = options.artist ? options.artist(id) : new Error("read only after a read that lists no shows");
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
    fromLink: () => null,
    linkMatch: () => null,
    async shows(id) {
      starts.push(time.clock());
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        const ms = typeof options.callMs === "function" ? options.callMs(id) : (options.callMs ?? 0);
        await time.sleep(ms);
        const result = options.shows ? options.shows(id) : SHOWS;
        if (result instanceof Error) throw result;
        return result;
      } finally {
        inFlight -= 1;
      }
    },
  };

  const deps: SyncDeps = {
    service,
    provider: options.provider ?? (() => fake),
    now: () => new Date(time.clock()),
    revalidate: (usernames) => revalidated.push(usernames),
    sleep: time.sleep,
    clock: time.clock,
  };

  return {
    deps,
    rpc,
    revalidated,
    starts,
    lookups,
    maxInFlight: () => maxInFlight,
    calls: (name: string) => rpc.filter((call) => call.name === name),
    failed: () => rpc.filter((call) => call.name === "event_feed_failed").map((call) => [call.args.feed, call.args.code]),
  };
}

let errors: unknown[][] = [];
let warnings: unknown[][] = [];

beforeEach(() => {
  errors = [];
  warnings = [];
  vi.stubGlobal("fetch", () => {
    throw new Error("a test reached the global fetch");
  });
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args);
  });
  vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
    warnings.push(args);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------------- the rate gate

describe("rateGate", () => {
  it("lets SYNC_RATE_PER_SECOND through in any one second, in the order they came", async () => {
    const time = virtualTime(0);
    const gate = rateGate(time, SYNC_RATE_PER_SECOND);
    const passed: [number, number][] = [];
    await time.drive(Promise.all(Array.from({ length: 10 }, (_, index) => gate().then(() => passed.push([index, time.clock()])))));
    expect(passed).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [4, 1000],
      [5, 1000],
      [6, 1000],
      [7, 1000],
      [8, 2000],
      [9, 2000],
    ]);
  });

  it("is a sliding window: a start frees its place exactly one second later", async () => {
    const time = virtualTime(0);
    const gate = rateGate(time, 2);
    const passed: number[] = [];
    const pass = async () => {
      await gate();
      passed.push(time.clock());
    };
    await time.drive(
      (async () => {
        await pass();
        await time.sleep(400);
        await pass();
        await pass();
        await pass();
      })(),
    );
    expect(passed).toEqual([0, 400, 1000, 1400]);
  });
});

// ---------------------------------------------------------------------------------------------------- one feed

describe("syncOne", () => {
  it("takes one call from the sync share, reads the shows and stores them under its claim with their hash", async () => {
    const time = virtualTime();
    const { deps, rpc } = world(time);
    expect(await time.drive(syncOne(deps, claimed(1)))).toBe("changed");
    expect(rpc.map((call) => [call.name, call.args])).toEqual([
      ["event_feed_quota_take", { wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS }],
      ["event_feed_store", { feed: "feed-0001", feed_claim: "claim-0001", feed_items: [SHOW], feed_hash: feedHash([SHOW]), feed_total: 1, interval_hours: FEED_INTERVAL_HOURS }],
    ]);
  });

  it("answers same when the stored shows did not change, and lost when the claim is gone", async () => {
    const time = virtualTime();
    expect(await time.drive(syncOne(world(time, { store: () => false }).deps, claimed(1)))).toBe("same");
    expect(await time.drive(syncOne(world(time, { store: () => null }).deps, claimed(1)))).toBe("lost");
  });

  it("records notFound when the provider no longer knows the artist", async () => {
    const time = virtualTime();
    const { deps, failed, calls } = world(time, { shows: () => null });
    expect(await time.drive(syncOne(deps, claimed(1)))).toBe("notFound");
    expect(failed()).toEqual([["feed-0001", "notFound"]]);
    expect(calls("event_feed_store")).toEqual([]);
  });

  it("asks once more when the provider lists no shows at all, and records notFound for an artist it no longer knows", async () => {
    // The Discovery API answers an unknown artist's events with an empty page (200); only the lookup answers 404.
    const time = virtualTime();
    const { deps, failed, calls, lookups } = world(time, { shows: () => ({ items: [], total: 0 }), artist: () => null });
    expect(await time.drive(syncOne(deps, claimed(1)))).toBe("notFound");
    expect(calls("event_feed_quota_take").map((call) => call.args)).toEqual([
      { wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS },
      { wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS },
    ]);
    expect(lookups).toHaveLength(1);
    expect(failed()).toEqual([["feed-0001", "notFound"]]);
    expect(calls("event_feed_store")).toEqual([]);
  });

  it("stores the empty list for an artist still known, a lookup that fails, or a share with no room for it", async () => {
    const time = virtualTime();
    const known: FeedArtist = { provider: "ticketmaster", id: "K8vZ9T0001", name: "Nachtfalter", url: null, genre: null, upcoming: 0 };
    for (const [artist, quota, looked] of [
      [() => known, () => "ok", 1],
      [() => new FeedUnavailable("timeout"), () => "ok", 1],
      [() => null, (n: number) => (n === 2 ? "quota" : "ok"), 0],
    ] as const) {
      const { deps, calls, failed, lookups } = world(time, { shows: () => ({ items: [], total: 0 }), artist, quota });
      expect(await time.drive(syncOne(deps, claimed(1)))).toBe("changed");
      expect(calls("event_feed_store").map((call) => call.args)).toEqual([expect.objectContaining({ feed_items: [], feed_total: 0 })]);
      expect(lookups).toHaveLength(looked);
      expect(failed()).toEqual([]);
    }
  });

  it("never asks about the artist when the provider lists shows, or counts some it did not send", async () => {
    const time = virtualTime();
    const { deps, calls, lookups } = world(time, { shows: () => ({ items: [], total: 4 }) });
    expect(await time.drive(syncOne(deps, claimed(1)))).toBe("changed");
    expect(calls("event_feed_quota_take")).toHaveLength(1);
    expect(lookups).toEqual([]);
  });

  it("records the provider's failure code, and upstream for anything else it throws", async () => {
    const time = virtualTime();
    for (const code of ["rateLimited", "timeout", "upstream", "unauthorized"] as const) {
      const { deps, failed } = world(time, { shows: () => new FeedUnavailable(code) });
      expect(await time.drive(syncOne(deps, claimed(1)))).toBe(code);
      expect(failed()).toEqual([["feed-0001", code]]);
    }
    const { deps, failed } = world(time, { shows: () => new TypeError("boom") });
    expect(await time.drive(syncOne(deps, claimed(1)))).toBe("upstream");
    expect(failed()).toEqual([["feed-0001", "upstream"]]);
  });

  it("records quota and calls nobody when the sync share is spent", async () => {
    const time = virtualTime();
    const { deps, failed, starts } = world(time, { quota: () => "quota" });
    expect(await time.drive(syncOne(deps, claimed(1)))).toBe("quota");
    expect(failed()).toEqual([["feed-0001", "quota"]]);
    expect(starts).toEqual([]);
  });

  it("skips a provider this server does not know or has not configured, without taking a call", async () => {
    const time = virtualTime();
    const unknown = world(time);
    expect(await time.drive(syncOne(unknown.deps, claimed(1, { provider: "eventim" })))).toBe("skipped");
    expect(unknown.rpc).toEqual([]);
    const off = world(time, { provider: () => null });
    expect(await time.drive(syncOne(off.deps, claimed(1)))).toBe("skipped");
    expect(off.rpc).toEqual([]);
  });

  it("throws RpcFailed when the store fails", async () => {
    const time = virtualTime();
    const { deps } = world(time, { storeError: () => ({ code: "XX000", message: "boom" }) });
    await expect(time.drive(syncOne(deps, claimed(1)))).rejects.toMatchObject({ name: "RpcFailed", code: "XX000" });
  });
});

// ---------------------------------------------------------------------------------------------------- the run

describe("runDueFeeds: chunks, pool and rate", () => {
  it("claims SYNC_CHUNK at a time with LEASE_SECONDS, never more than SYNC_BATCH, and stops on an empty claim", async () => {
    const time = virtualTime();
    const { deps, calls } = world(time, { due: many(30) });
    const run = await time.drive(runDueFeeds(deps));
    expect(calls("event_feeds_claim").map((call) => call.args)).toEqual([
      { max_feeds: SYNC_CHUNK, lease_seconds: LEASE_SECONDS },
      { max_feeds: SYNC_CHUNK, lease_seconds: LEASE_SECONDS },
      { max_feeds: SYNC_CHUNK, lease_seconds: LEASE_SECONDS },
      { max_feeds: SYNC_CHUNK, lease_seconds: LEASE_SECONDS },
    ]);
    expect(run).toEqual({ claimed: 30, synced: 30, changed: 30, failed: 0, skipped: 0, quota: false });
  });

  it("keeps at most SYNC_CONCURRENCY calls in flight when the provider is slow", async () => {
    const time = virtualTime();
    const world30 = world(time, { due: many(30), callMs: 2_500 });
    await time.drive(runDueFeeds(world30.deps));
    expect(world30.starts).toHaveLength(30);
    expect(world30.maxInFlight()).toBe(SYNC_CONCURRENCY);
  });

  it("starts at most SYNC_RATE_PER_SECOND calls in any one second when the provider is fast", async () => {
    const time = virtualTime();
    const fast = world(time, { due: many(60), callMs: 5 });
    await time.drive(runDueFeeds(fast.deps));
    expect(fast.starts).toHaveLength(60);
    const busiest = Math.max(...fast.starts.map((start) => fast.starts.filter((other) => other >= start && other < start + 1000).length));
    expect(busiest).toBe(SYNC_RATE_PER_SECOND);
    expect(fast.maxInFlight()).toBeLessThanOrEqual(SYNC_CONCURRENCY);
  });

  it("reads at least 100 feeds in a run when each call takes 500 ms, and ends well inside maxDuration", async () => {
    const time = virtualTime();
    const slow = world(time, { due: many(400), callMs: 500 });
    const run = await time.drive(runDueFeeds(slow.deps));
    expect(run.synced).toBeGreaterThanOrEqual(100);
    expect(run.claimed).toBeLessThanOrEqual(SYNC_BATCH);
    expect(run.synced).toBe(run.claimed);
    expect(time.elapsed()).toBeLessThan(60_000);
    expect(slow.maxInFlight()).toBeLessThanOrEqual(SYNC_CONCURRENCY);
    // The last claim asks only for what is left of SYNC_BATCH.
    const asked = slow.calls("event_feeds_claim").map((call) => Number(call.args.max_feeds));
    expect(asked.every((max) => max <= SYNC_CHUNK)).toBe(true);
    expect(asked.reduce((sum, max) => sum + max, 0)).toBeLessThanOrEqual(SYNC_BATCH);
  });

  it("uses the sync share only, one call per feed, without an account", async () => {
    const time = virtualTime();
    const { deps, calls } = world(time, { due: many(20), callMs: 50 });
    await time.drive(runDueFeeds(deps));
    const takes = calls("event_feed_quota_take").map((call) => call.args);
    expect(takes).toHaveLength(20);
    for (const take of takes) expect(take).toEqual({ wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS });
  });
});

describe("runDueFeeds: the budget", () => {
  it("runs a chunk claimed at 44.9 s", async () => {
    const time = virtualTime();
    // One feed per claim: the first call ends at 44.9 s, the second at 45.0 s.
    const { deps, calls } = world(time, { due: many(5), perClaim: 1, callMs: (id) => (id.endsWith("0001") ? SYNC_BUDGET_MS - 100 : 100) });
    const run = await time.drive(runDueFeeds(deps));
    const claims = calls("event_feeds_claim");
    const first = claims[0]?.at ?? 0;
    const at = claims.map((call) => call.at - first);
    expect(at).toEqual([0, 44_900]);
    expect(run).toMatchObject({ claimed: 2, synced: 2 });
  });

  it("claims nothing at 45.0 s", async () => {
    const time = virtualTime();
    const { deps, calls } = world(time, { due: many(5), perClaim: 1, callMs: SYNC_BUDGET_MS });
    const run = await time.drive(runDueFeeds(deps));
    expect(calls("event_feeds_claim")).toHaveLength(1);
    expect(run).toMatchObject({ claimed: 1, synced: 1 });
  });
});

describe("runDueFeeds: outcomes", () => {
  it("revalidates each changed page once at the end, and nothing that did not change or was lost", async () => {
    const time = virtualTime();
    const due = [claimed(1, { username: "anna" }), claimed(2, { username: "ben" }), claimed(3, { username: "anna" }), claimed(4, { username: "cleo" }), claimed(5, { username: "dora" })];
    const answers: Record<string, boolean | null> = { "feed-0001": true, "feed-0002": false, "feed-0003": true, "feed-0004": null, "feed-0005": true };
    const { deps, revalidated } = world(time, { due, store: (feed) => answers[feed] ?? null });
    const run = await time.drive(runDueFeeds(deps));
    expect(revalidated).toHaveLength(1);
    expect([...(revalidated[0] ?? [])].sort()).toEqual(["anna", "dora"]);
    expect(run).toEqual({ claimed: 5, synced: 4, changed: 3, failed: 0, skipped: 1, quota: false });
  });

  it("revalidates nothing when nothing changed", async () => {
    const time = virtualTime();
    const { deps, revalidated } = world(time, { due: many(3), store: () => false });
    await time.drive(runDueFeeds(deps));
    expect(revalidated).toEqual([]);
  });

  it("stops when the sync share is spent: no new claim, the chunk's feeds not started recorded as quota", async () => {
    const time = virtualTime();
    const { deps, calls, failed } = world(time, { due: many(30), callMs: 100, quota: (n) => (n >= 5 ? "quota" : "ok") });
    const run = await time.drive(runDueFeeds(deps));
    expect(calls("event_feeds_claim")).toHaveLength(1);
    expect(run.quota).toBe(true);
    expect(run.synced).toBe(4);
    expect(run.synced + run.skipped).toBe(SYNC_CHUNK);
    const recorded = failed();
    expect(recorded.every(([, code]) => code === "quota")).toBe(true);
    expect(recorded.map(([feed]) => feed).sort()).toEqual(many(SYNC_CHUNK).slice(4).map((feed) => feed.feed));
  });

  it("stops when the provider refuses our key: one error line, no new claim, the rest left to their lease", async () => {
    const time = virtualTime();
    const { deps, calls, failed } = world(time, { due: many(30), callMs: 100, shows: () => new FeedUnavailable("unauthorized") });
    const run = await time.drive(runDueFeeds(deps));
    expect(calls("event_feeds_claim")).toHaveLength(1);
    expect(errors).toEqual([["event_feeds_unauthorized"]]);
    // The three in flight when the refusal came; nothing after them.
    expect(failed()).toEqual([
      ["feed-0001", "unauthorized"],
      ["feed-0002", "unauthorized"],
      ["feed-0003", "unauthorized"],
    ]);
    expect(run).toMatchObject({ claimed: SYNC_CHUNK, synced: 0, failed: 3, quota: false });
  });

  it("goes on past notFound and provider failures, counting them as failed", async () => {
    const time = virtualTime();
    const shows = (id: string): FeedShows | null | Error => (id.endsWith("0002") ? null : id.endsWith("0003") ? new FeedUnavailable("rateLimited") : SHOWS);
    const { deps, failed } = world(time, { due: many(5), shows });
    const run = await time.drive(runDueFeeds(deps));
    expect(failed()).toEqual([
      ["feed-0002", "notFound"],
      ["feed-0003", "rateLimited"],
    ]);
    expect(run).toEqual({ claimed: 5, synced: 3, changed: 3, failed: 2, skipped: 0, quota: false });
  });

  it("skips feeds of a provider that is not configured, without a call", async () => {
    const time = virtualTime();
    const { deps, calls } = world(time, { due: many(4), provider: () => null });
    const run = await time.drive(runDueFeeds(deps));
    expect(run).toEqual({ claimed: 4, synced: 0, changed: 0, failed: 0, skipped: 4, quota: false });
    expect(calls("event_feed_quota_take")).toEqual([]);
  });

  it("counts a feed whose store fails as failed and logs only the code", async () => {
    const time = virtualTime();
    const { deps } = world(time, { due: many(3), storeError: (feed) => (feed === "feed-0002" ? { code: "40001", message: "could not serialize access for feed-0002" } : null) });
    const run = await time.drive(runDueFeeds(deps));
    expect(run).toMatchObject({ claimed: 3, synced: 2, failed: 1 });
    expect(errors).toEqual([["event_feeds_database", { code: "40001" }]]);
  });
});

describe("runDueFeeds: the database", () => {
  it("throws RpcFailed when the first claim fails, so the route can tell a missing migration", async () => {
    const time = virtualTime();
    const { deps } = world(time, { claimError: () => ({ code: "PGRST202", message: "Could not find the function public.event_feeds_claim" }) });
    const thrown = await time.drive(runDueFeeds(deps)).catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(RpcFailed);
    expect(missingInDatabase(thrown as RpcFailed)).toBe(true);
  });

  it("ends with what it has done when a later claim fails", async () => {
    const time = virtualTime();
    const { deps, revalidated } = world(time, { due: many(30), claimError: (n) => (n === 2 ? { code: "57014", message: "canceling statement due to statement timeout" } : null) });
    const run = await time.drive(runDueFeeds(deps));
    expect(run).toMatchObject({ claimed: SYNC_CHUNK, synced: SYNC_CHUNK });
    expect(revalidated).toHaveLength(1);
    expect(errors).toEqual([["event_feeds_claim_failed", { code: "57014" }]]);
  });

  it("ends at once when nothing is due", async () => {
    const time = virtualTime();
    const { deps, revalidated } = world(time);
    expect(await time.drive(runDueFeeds(deps))).toEqual({ claimed: 0, synced: 0, changed: 0, failed: 0, skipped: 0, quota: false });
    expect(revalidated).toEqual([]);
  });
});

describe("runDueFeeds with the Ticketmaster client", () => {
  it("never logs or throws the key, the apikey parameter or the artist id's query", async () => {
    const time = virtualTime();
    const KEY = "tm-secret-key-456";
    const requested: string[] = [];
    const client = createTicketmaster({
      base: "http://127.0.0.1:55301/discovery/v2",
      key: KEY,
      fetch: (input) => {
        requested.push(input.toString());
        return Promise.resolve(new Response("{}", { status: 401 }));
      },
    });
    const { deps } = world(time, { due: many(3), provider: () => client });
    const thrown = await time.drive(runDueFeeds(deps)).then(
      () => null,
      (error: unknown) => error,
    );
    expect(thrown).toBeNull();
    expect(requested.length).toBeGreaterThan(0);
    expect(requested.every((url) => url.includes(`apikey=${KEY}`))).toBe(true);
    const logged = JSON.stringify([errors, warnings]);
    expect(logged).not.toContain(KEY);
    expect(logged).not.toContain("apikey");
    expect(logged).not.toContain("attractionId");
    expect(errors).toContainEqual(["event_feeds_unauthorized"]);
    expect(warnings).toContainEqual(["event_feed_failed", { provider: "ticketmaster", code: "unauthorized" }]);
  });
});
