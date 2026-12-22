import { createHash } from "node:crypto";

import { buildFeed, feedWords, readFeed } from "@/features/bookings/server/feed";
import { bookingRoutesOn, feedBrake } from "@/features/bookings/server/guard";
import { absent, noStore } from "@/features/bookings/server/respond";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The 64 hex characters of `booking_feed_rotate()`; some calendars want the address to end in a file name. */
const TOKEN = /^([0-9a-f]{64})(?:\.ics)?$/;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Whether `If-None-Match` names this copy: one tag, a list, `*`, and the weak form a proxy that compressed it sends. */
const holdsCopy = (header: string | null, etag: string): boolean =>
  (header ?? "").split(",").some((sent) => sent.trim() === "*" || sent.trim().replace(/^W\//, "") === etag);

/** The database could not say: no body and nothing kept, so a calendar keeps its copy and comes back. */
function unavailable(why: string): Response {
  // A code or an error's name, never a message: that could repeat the token's hash.
  console.error("bookings: feed failed", /^\w{1,32}$/.test(why) ? why : "unknown");
  return new Response(null, { status: 503, headers: noStore });
}

/**
 * The creator's bookings as a calendar subscription (ADR 0110 §13; plan B7 item 1), read by calendar apps and services:
 *
 *   GET /api/booking-feed/<token>   200 text/calendar, `private, max-age=300`, with an ETag (304 when it still holds)
 *
 * The token is the whole key: 64 hex characters, stored only as their SHA-256, shown once and replaced or removed by
 * the creator. A malformed, an unknown, a replaced and a stopped one answer alike, 404 with no body, as the route does
 * while bookings are off. 429 `rateLimited` over 30 reads a minute per address, 503 when the database cannot say.
 * What the file may hold is `features/bookings/server/feed.ts`'s rule. Neither the token nor its hash is ever logged.
 *
 * The address stands outside `/api/bookings/`, whose next segment is a username: no name can take it.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  if (!bookingRoutesOn()) return absent();
  const token = TOKEN.exec((await params).token)?.[1];
  if (token === undefined) return absent();
  const refused = feedBrake(request);
  if (refused !== null) return refused;
  try {
    const { data, error } = await serviceSupabase().rpc("booking_feed", { token_hash: sha256(token) });
    if (error) return unavailable(error.code);
    const feed = readFeed(data);
    if (feed === null) return absent();
    const file = buildFeed(feed, await feedWords(feed.locale));
    const etag = `"${sha256(file).slice(0, 32)}"`;
    const headers = {
      "Cache-Control": "private, max-age=300",
      ETag: etag,
      "X-Robots-Tag": "noindex",
      "Referrer-Policy": "no-referrer",
    };
    if (holdsCopy(request.headers.get("if-none-match"), etag))
      return new Response(null, { status: 304, headers });
    return new Response(file, {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="linkyo.ics"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return unavailable(error instanceof Error ? error.name : "unknown");
  }
}

/** What GET would answer, without its body. */
export async function HEAD(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { status, headers } = await GET(request, context);
  return new Response(null, { status, headers });
}

/** The feed is only read (and does not exist at all while bookings are off). */
function readOnly(): Response {
  return bookingRoutesOn()
    ? new Response(null, { status: 405, headers: { ...noStore, Allow: "GET, HEAD" } })
    : absent();
}
export { readOnly as DELETE, readOnly as OPTIONS, readOnly as PATCH, readOnly as POST, readOnly as PUT };
