import { EVENT_FEED_ID, EVENT_FEED_PROVIDERS } from "@linkyo/blocks/rules";
import * as z from "zod";

import { usernameOf, revalidateCreatorPages } from "@/features/creator/revalidate";
import { ACCOUNT_DAILY_CALLS, FEED_INTERVAL_HOURS, FEED_RECENT_MINUTES, FEEDS_PER_ACCOUNT, INTERACTIVE_DAILY_CALLS } from "@/features/event-feeds/limits";
import { FEED_COLUMNS, toFeedState } from "@/features/event-feeds/rows";
import { eventFeedsEnabled } from "@/features/event-feeds/server/config";
import { readFresh } from "@/features/event-feeds/server/fresh";
import { FeedUnavailable, type FeedShows, providerFor } from "@/features/event-feeds/server/provider";
import { RpcFailed, takeCalls } from "@/features/event-feeds/server/quota";
import { absent, answer, databaseRefusal, quotaRefusal, rateLimited, readJson, refuse } from "@/features/event-feeds/server/respond";
import { feedHash } from "@/features/event-feeds/server/ticketmaster";
import type { FeedArtist, FeedState } from "@/features/event-feeds/types";
import { addressKey, MINUTE, rateLimit, valueKey } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { requireUser } from "@/lib/server/user";
import { supabaseEnabled } from "@/lib/supabase/config";
import { toJson } from "@/lib/supabase/json";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Tour dates from ticket providers (ADR 0104, spec §5.4): the signed-in account's connected artists.
 *
 *   GET                         200 { ok, available, feeds: FeedState[] }
 *   POST { provider, id }       connect an artist: 200 { ok, feed: FeedState }
 *
 * - Each FeedState carries `fresh`, its new shows (ADR 0104, "Follow-up: new shows"), read from event_feed_seen as the
 *   account (`readFresh`); a database without that table answers `fresh: []`.
 *
 * - Bearer only (`requireUser`); 404 in a demo build. GET reads as the account under row-level security; `available`
 *   is false while the feature is off (no key, a refused base address) or the hosted database lacks the table, and then
 *   the dashboard shows "coming soon".
 * - POST takes two provider calls (the artist and its shows) from the interactive share and the account's day, reads
 *   both, and stores them with event_feed_connect on the service client for the verified account (never an id from
 *   the body). It drops the cached public page, so a pending events block shows the shows at once.
 * - POST answers 400 `invalid`; 401; 429 `rateLimited` (10 per account, 30 per client address an hour) or
 *   `accountQuota` (+ Retry-After until the next UTC day); 503 `unavailable` (off, or the migration missing) or
 *   `quota`; 404 `notFound` (the provider has no such artist); 409 `tooMany` with `max`; 403 `inactive`; 502 `failed`
 *   (the provider could not be read, or the database answered otherwise).
 */

const ACCOUNT_LIMIT = rateLimit({ name: "event-feeds-connect-account", max: 10, windowMs: 60 * MINUTE });
const ADDRESS_LIMIT = rateLimit({ name: "event-feeds-connect-address", max: 30, windowMs: 60 * MINUTE });

/** The body is one small object. */
const MAX_BODY = 1024;
const bodySchema = z.strictObject({ provider: z.enum(EVENT_FEED_PROVIDERS), id: z.string().regex(EVENT_FEED_ID) });

export async function GET(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const [{ data, error }, fresh] = await Promise.all([
    signedIn.db.from("event_feeds").select(FEED_COLUMNS).eq("profile_id", signedIn.user.id).order("created_at"),
    readFresh(signedIn.db, signedIn.user.id),
  ]);
  if (error) return missingInDatabase(error) ? answer({ ok: true, available: false, feeds: [] }) : refuse("failed", 502);
  const feeds = (Array.isArray(data) ? (data as unknown[]) : []).map((row) => toFeedState(row, fresh)).filter((feed): feed is FeedState => feed !== null);
  return answer({ ok: true, available: eventFeedsEnabled(), feeds });
}

/** The database's own refusals of event_feed_connect (P0001 `linkyo:…`). */
function connectRefusal(error: { code?: string | undefined; message?: string | undefined }): Response {
  if (error.code === "P0001" && error.message === "linkyo:tooMany") return refuse("tooMany", 409, { max: FEEDS_PER_ACCOUNT });
  if (error.code === "P0001" && error.message === "linkyo:inactive") return refuse("inactive", 403);
  return databaseRefusal(error);
}

export async function POST(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const account = signedIn.user.id;
  const byAccount = ACCOUNT_LIMIT.take(valueKey("account", account));
  if (!byAccount.ok) return rateLimited(byAccount);
  const byAddress = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!byAddress.ok) return rateLimited(byAddress);

  const body = bodySchema.safeParse(await readJson(request, MAX_BODY));
  if (!body.success) return refuse("invalid", 400);
  const { provider: providerId, id } = body.data;
  const provider = eventFeedsEnabled() ? providerFor(providerId) : null;
  if (!provider) return refuse("unavailable", 503);

  const service = serviceSupabase();
  try {
    const taken = await takeCalls(service, { wanted: 2, share: "interactive", cap: INTERACTIVE_DAILY_CALLS, account, accountCap: ACCOUNT_DAILY_CALLS });
    if (taken !== "ok") return quotaRefusal(taken);
  } catch (error) {
    return databaseRefusal(error instanceof RpcFailed ? error : {});
  }

  let artist: FeedArtist | null;
  let shows: FeedShows | null;
  try {
    artist = await provider.artist(id, { signal: request.signal });
    shows = artist ? await provider.shows(id, { now: new Date(), signal: request.signal }) : null;
  } catch (error) {
    if (error instanceof FeedUnavailable) return refuse("failed", 502);
    throw error;
  }
  if (!artist || !shows) return refuse("notFound", 404);

  const { data, error } = await service.rpc("event_feed_connect", {
    account,
    feed_provider: providerId,
    feed_id: id,
    feed_name: artist.name,
    feed_items: toJson(shows.items),
    feed_hash: feedHash(shows.items),
    feed_total: shows.total,
    max_feeds: FEEDS_PER_ACCOUNT,
    interval_hours: FEED_INTERVAL_HOURS,
    recent_minutes: FEED_RECENT_MINUTES,
    ...(artist.url === null ? {} : { feed_url: artist.url }),
  });
  if (error) return connectRefusal(error);
  // A connect records its shows as seen at connect; a reconnect within the week keeps the ones that were new before.
  const feed = toFeedState(data, await readFresh(signedIn.db, account));
  if (!feed) return refuse("failed", 502);
  revalidateCreatorPages([await usernameOf(service, account)]);
  return answer({ ok: true, feed });
}
