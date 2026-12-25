import { EVENT_FEED_ID, EVENT_FEED_PROVIDERS } from "@linkyo/blocks/rules";
import * as z from "zod";

import { revalidateCreatorPages } from "@/features/creator/revalidate";
import { ACCOUNT_DAILY_CALLS, FEED_INTERVAL_HOURS, INTERACTIVE_DAILY_CALLS, SYNC_DAILY_CALLS, SYNC_NOW_GAP_SECONDS } from "@/features/event-feeds/limits";
import { FEED_COLUMNS, toFeedState } from "@/features/event-feeds/rows";
import { eventFeedsEnabled } from "@/features/event-feeds/server/config";
import { readFresh } from "@/features/event-feeds/server/fresh";
import { FeedUnavailable, type FeedShows, providerFor, readShows } from "@/features/event-feeds/server/provider";
import { RpcFailed, takeCalls } from "@/features/event-feeds/server/quota";
import { absent, answer, databaseRefusal, quotaRefusal, readJson, refuse } from "@/features/event-feeds/server/respond";
import { feedHash } from "@/features/event-feeds/server/ticketmaster";
import type { FeedErrorCode } from "@/features/event-feeds/types";
import { requireUser } from "@/lib/server/user";
import { supabaseEnabled } from "@/lib/supabase/config";
import { toJson } from "@/lib/supabase/json";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Tour dates from ticket providers (ADR 0104, spec §5.4): "update now" for one connected artist, and the dashboard's
 * refresh of an older feed on open.
 *
 *   POST { provider, id, reason: "button" | "open" }      200 { ok, feed: FeedState, changed }
 *
 * - The feed carries `fresh`, its new shows after this read (ADR 0104, "Follow-up: new shows": event_feed_store records
 *   the ids a changed read lists for the first time), read as the account; a database without the table answers [].
 *
 * - Bearer only (`requireUser`); 404 in a demo build. The feed is the account's own and the account active
 *   (event_feed_claim_one checks both: a suspended account calls no provider), at most once per SYNC_NOW_GAP_SECONDS
 *   per feed (failures count too), and leased for a minute while it is read.
 * - One provider call from the account's day and from the `sync` share on open, else the `interactive` one, and a
 *   second from the same when the provider lists no shows at all, to ask whether it still knows the artist
 *   (`readShows`). A client that sends "open" for every press gains nothing: the gap per feed and the account's day
 *   hold either way. A refused take releases nothing: the lease simply ends.
 * - Answers 400 `invalid`; 401; 403 `inactive` (the account is suspended or deactivated); 404 `notFound` (no such feed
 *   of this account); 429 `tooSoon` / `busy` with Retry-After
 *   and `retryAfter`, or `accountQuota`; 503 `unavailable` or `quota`; 502 `failed` (the provider could not be read:
 *   recorded with event_feed_failed). An artist the provider no longer knows is recorded too and answered as the
 *   feed, now `gone`, with `changed` true (the page drops its shows).
 */

/** The body is one small object. */
const MAX_BODY = 1024;
/** A tap holds the feed this long; the job leaves it alone meanwhile. */
const LEASE_SECONDS = 60;

const bodySchema = z.strictObject({ provider: z.enum(EVENT_FEED_PROVIDERS), id: z.string().regex(EVENT_FEED_ID), reason: z.enum(["button", "open"]) });

const claimSchema = z.union([
  z.object({ feed: z.guid(), claim: z.guid(), username: z.string().nullable() }),
  z.object({ error: z.literal("notFound") }),
  z.object({ error: z.literal("inactive") }),
  z.object({ error: z.enum(["tooSoon", "busy"]), retryAfter: z.number().int() }),
]);

const waitAnswer = (error: "tooSoon" | "busy", seconds: number) => {
  const wait = Math.max(1, seconds);
  return refuse(error, 429, { retryAfter: wait }, { "Retry-After": String(wait) });
};

export async function POST(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const account = signedIn.user.id;

  const body = bodySchema.safeParse(await readJson(request, MAX_BODY));
  if (!body.success) return refuse("invalid", 400);
  const { provider: providerId, id, reason } = body.data;
  const provider = eventFeedsEnabled() ? providerFor(providerId) : null;
  if (!provider) return refuse("unavailable", 503);

  const service = serviceSupabase();
  const claimed = await service.rpc("event_feed_claim_one", {
    account,
    feed_provider: providerId,
    feed_id: id,
    min_gap_seconds: SYNC_NOW_GAP_SECONDS,
    lease_seconds: LEASE_SECONDS,
  });
  if (claimed.error) return databaseRefusal(claimed.error);
  const claim = claimSchema.safeParse(claimed.data);
  if (!claim.success) return refuse("failed", 502);
  if ("error" in claim.data) {
    const refusal = claim.data;
    if (refusal.error === "notFound") return refuse("notFound", 404);
    if (refusal.error === "inactive") return refuse("inactive", 403);
    return waitAnswer(refusal.error, refusal.retryAfter);
  }
  const { feed, username } = claim.data;
  const feedClaim = claim.data.claim;

  const share = reason === "open" ? "sync" : "interactive";
  const take = () => takeCalls(service, { wanted: 1, share, cap: share === "sync" ? SYNC_DAILY_CALLS : INTERACTIVE_DAILY_CALLS, account, accountCap: ACCOUNT_DAILY_CALLS });
  try {
    const taken = await take();
    if (taken !== "ok") return quotaRefusal(taken);
  } catch (error) {
    return databaseRefusal(error instanceof RpcFailed ? error : {});
  }

  const record = async (code: FeedErrorCode) => (await service.rpc("event_feed_failed", { feed, feed_claim: feedClaim, code })).error;

  let shows: FeedShows | null;
  try {
    // No shows at all: one more call, from the same share and the account's day, asks whether the artist still exists.
    shows = await readShows(provider, id, { now: new Date(), signal: request.signal }, async () => (await take().catch(() => null)) === "ok");
  } catch (error) {
    if (!(error instanceof FeedUnavailable)) throw error;
    const failed = await record(error.code);
    return failed ? databaseRefusal(failed) : refuse("failed", 502);
  }

  let changed: boolean;
  if (shows === null) {
    const failed = await record("notFound");
    if (failed) return databaseRefusal(failed);
    changed = true;
  } else {
    const stored = await service.rpc("event_feed_store", {
      feed,
      feed_claim: feedClaim,
      feed_items: toJson(shows.items),
      feed_hash: feedHash(shows.items),
      feed_total: shows.total,
      interval_hours: FEED_INTERVAL_HOURS,
    });
    if (stored.error) return databaseRefusal(stored.error);
    // null: the lease ran out and the job took the feed meanwhile; nothing was written.
    if (typeof stored.data !== "boolean") return waitAnswer("busy", LEASE_SECONDS);
    changed = stored.data;
  }
  if (changed) revalidateCreatorPages([username]);

  const [row, fresh] = await Promise.all([signedIn.db.from("event_feeds").select(FEED_COLUMNS).eq("id", feed).maybeSingle(), readFresh(signedIn.db, account)]);
  if (row.error) return databaseRefusal(row.error);
  const state = toFeedState(row.data, fresh);
  if (!state) return refuse("failed", 502);
  return answer({ ok: true, feed: state, changed });
}
