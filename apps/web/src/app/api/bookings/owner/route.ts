import { after } from "next/server";

import { isBlocked } from "@/features/account/server/auth";
import { bookingRoutesOn } from "@/features/bookings/server/guard";
import { claimMails, ownerBody, runOwnerAction, sendClaimed } from "@/features/bookings/server/owner";
import { absent, answer } from "@/features/bookings/server/respond";
import { bookingSecrets } from "@/features/bookings/server/tokens";
import { addressKey, MINUTE, rateLimit, retryHeaders, valueKey } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";
import { requireUser } from "@/lib/server/user";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** `calendarRead` waits for the calendar: at most 15 s for the file and 3 s to read it. */
export const maxDuration = 30;

/** A burst brake per client address and per account (the real limits are the database's, ADR 0110 §10). */
const ADDRESS_LIMIT = rateLimit({ name: "bookings-owner-address", max: 120, windowMs: MINUTE });
const ACCOUNT_LIMIT = rateLimit({ name: "bookings-owner-account", max: 60, windowMs: MINUTE });

/** An owner action's body is small. */
const MAX_BODY = 4096;

/**
 * The owner's actions that send mail, the live times of a move, and "Neu lesen" of a connected calendar (ADR 0110 §4,
 * §13, §14; plan B6 item 2a, B7 item 4):
 *
 *   POST { action: "add", optionId, startsAt, name, email?, phone?, address?, note?, locale?, override, key }
 *   POST { action: "move", booking, startsAt, optionId, key, override }
 *   POST { action: "cancel", booking, message? }
 *   POST { action: "decide", booking, accept, message? }
 *   POST { action: "resend", notification }
 *   POST { action: "notifyEmail", email }
 *   POST { action: "times", booking, fromDay, toDay }        the move's days without the booking itself
 *   POST { action: "calendarRead", connection }              reads the calendar now; its state says what came of it
 *   200  { ok: true, … }                                       saved, warnings, mailed, decided; or rows
 *
 * - Bearer only (`requireUser`, as `/api/account/publish`): 401 for a refused token, 503 when Auth cannot check it.
 *   The functions run as the service role with the signed-in account's id first; none takes an account from the body.
 * - Off until live: 404 without real accounts or without the flag; 503 `unavailable` without the booking secret.
 * - Refusals: 409 `taken`, `state`, `too_late`, `conflict`, `agreed`; 410 `option`; 404 `notFound`; 400 `invalid` with the
 *   field; 422 `key_reuse`; 429 `limit` with the reason (`email`, `resend`, `notify_code`) and `Retry-After`, or
 *   `tooSoon` (a calendar whose last read began less than a minute ago, whoever asked for it); 503
 *   `busy_retry` with `Retry-After: 2` for a lock wait or a deadlock; 403 `forbidden` (suspended, blocked address).
 * - The e-mails a call wrote are claimed by id before the answer and sent in `after()` (plan B5 sends them).
 */
export async function POST(request: Request) {
  if (!bookingRoutesOn()) return absent();
  const place = requestPlace(request.headers);
  const byAddress = ADDRESS_LIMIT.take(addressKey(place.ip));
  if (!byAddress.ok) return answer({ ok: false, error: "rateLimited" }, 429, retryHeaders(byAddress));
  const signedIn = await requireUser(request, { outage: "unavailable" });
  if (signedIn instanceof Response) return signedIn;
  const byAccount = ACCOUNT_LIMIT.take(valueKey("account", signedIn.user.id));
  if (!byAccount.ok) return answer({ ok: false, error: "rateLimited" }, 429, retryHeaders(byAccount));
  const secrets = bookingSecrets();
  if (secrets === null) {
    console.error("bookings: BOOKING_TOKEN_SECRET is not set (or shorter than 32 bytes)");
    return answer({ ok: false, error: "unavailable" }, 503);
  }
  const service = serviceSupabase();
  if (await isBlocked(service, place)) return answer({ ok: false, error: "forbidden" }, 403);

  const raw = await readBody(request, MAX_BODY);
  if (raw === null) return answer({ ok: false, error: "tooLarge" }, 413);
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return answer({ ok: false, error: "invalid", field: "input" }, 400);
  }
  const parsed = ownerBody.safeParse(input);
  if (!parsed.success) return answer({ ok: false, error: "invalid", field: parsed.error.issues[0]?.path.join(".") ?? "input" }, 400);

  try {
    const outcome = await runOwnerAction(service, signedIn.user.id, parsed.data, secrets);
    if (!outcome.ok) return answer(outcome.body, outcome.status, outcome.headers ?? {});
    const claimed = await claimMails(service, outcome.mails);
    if (claimed.length > 0) after(() => sendClaimed(claimed));
    return answer(outcome.body, outcome.status);
  } catch (error) {
    // The route and the error's name only: never its message, which may hold a name or an address.
    console.error("bookings: owner failed", error instanceof Error ? error.name : "unknown");
    return answer({ ok: false, error: "failed" }, 502);
  }
}

/** A method this route does not take: 405 with `Allow: POST` (404 while bookings are off). */
function notAllowed() {
  if (!bookingRoutesOn()) return absent();
  return answer({ ok: false, error: "method" }, 405, { Allow: "POST" });
}
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
