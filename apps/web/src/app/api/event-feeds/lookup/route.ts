import { isEventFeedProvider } from "@linkyo/blocks/rules";

import { ACCOUNT_DAILY_CALLS, INTERACTIVE_DAILY_CALLS } from "@/features/event-feeds/limits";
import { eventFeedsEnabled } from "@/features/event-feeds/server/config";
import { FeedUnavailable, providerFor } from "@/features/event-feeds/server/provider";
import { RpcFailed, takeCalls } from "@/features/event-feeds/server/quota";
import { absent, answer, databaseRefusal, quotaRefusal, rateLimited, refuse } from "@/features/event-feeds/server/respond";
import type { FeedArtist, LookupResult } from "@/features/event-feeds/types";
import { addressKey, MINUTE, rateLimit, valueKey } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { requireUser } from "@/lib/server/user";
import { supabaseEnabled } from "@/lib/supabase/config";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Tour dates from ticket providers (ADR 0104, spec §5.4): the dashboard's artist search.
 *
 *   GET ?provider=ticketmaster&q=<name or artist link>    200 { ok, artists: FeedArtist[], match: string | null }
 *
 * - Bearer only (`requireUser`); 404 in a demo build. Owners and team members alike: a team member's lookups count
 *   on the team member's own account.
 * - `q` is trimmed and 2–200 characters. A typed name is searched as it is. A pasted link must be an artist link of
 *   this provider (`fromLink`, else 400 `invalidLink`); its name is searched, and `match` is the result the link names
 *   (`linkMatch`). A link without a name in its address finds nothing and calls nobody.
 * - One provider call from the interactive share and the account's day. Answers 400 `invalid`; 401; 429 `rateLimited`
 *   (30 per account and 60 per client address in 10 minutes) or `accountQuota`; 503 `unavailable` or `quota`; 502
 *   `failed`.
 */

const ACCOUNT_LIMIT = rateLimit({ name: "event-feeds-lookup-account", max: 30, windowMs: 10 * MINUTE });
const ADDRESS_LIMIT = rateLimit({ name: "event-feeds-lookup-address", max: 60, windowMs: 10 * MINUTE });

const QUERY_MIN = 2;
const QUERY_MAX = 200;

/** Something typed as an address: a scheme, `www.`, or a host followed by a path. */
const LOOKS_LIKE_LINK = /^(?:[a-z][a-z\d+.-]*:\/\/|www\.|[^\s/]+\.[a-z]{2,}\/)/i;

export async function GET(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const account = signedIn.user.id;
  const byAccount = ACCOUNT_LIMIT.take(valueKey("account", account));
  if (!byAccount.ok) return rateLimited(byAccount);
  const byAddress = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!byAddress.ok) return rateLimited(byAddress);

  const params = new URL(request.url).searchParams;
  const providerId = params.get("provider") ?? "ticketmaster";
  const q = (params.get("q") ?? "").trim();
  if (!isEventFeedProvider(providerId) || q.length < QUERY_MIN || q.length > QUERY_MAX) return refuse("invalid", 400);
  const provider = eventFeedsEnabled() ? providerFor(providerId) : null;
  if (!provider) return refuse("unavailable", 503);

  let link: { query: string; artistId: string } | null = null;
  if (LOOKS_LIKE_LINK.test(q)) {
    link = provider.fromLink(/^[a-z][a-z\d+.-]*:\/\//i.test(q) ? q : `https://${q}`);
    if (!link) return refuse("invalidLink", 400);
    if (link.query === "") return answer({ ok: true, artists: [], match: null } satisfies { ok: true } & LookupResult);
  }

  try {
    const taken = await takeCalls(serviceSupabase(), { wanted: 1, share: "interactive", cap: INTERACTIVE_DAILY_CALLS, account, accountCap: ACCOUNT_DAILY_CALLS });
    if (taken !== "ok") return quotaRefusal(taken);
  } catch (error) {
    return databaseRefusal(error instanceof RpcFailed ? error : {});
  }

  let artists: FeedArtist[];
  try {
    artists = await provider.search(link ? link.query : q, { signal: request.signal });
  } catch (error) {
    if (error instanceof FeedUnavailable) return refuse("failed", 502);
    throw error;
  }
  const match = link ? provider.linkMatch(artists, link) : null;
  return answer({ ok: true, artists, match } satisfies { ok: true } & LookupResult);
}
