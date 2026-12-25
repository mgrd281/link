import { runTeamAction, teamBody } from "@/features/admin/bookings/server";
import { bookingRoutesOn } from "@/features/bookings/server/guard";
import { sendClaimedAfter } from "@/features/bookings/server/outbox";
import { claimMails } from "@/features/bookings/server/owner";
import { absent, answer } from "@/features/bookings/server/respond";
import { addressKey, MINUTE, rateLimit, retryHeaders, valueKey } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";
import { requireUser } from "@/lib/server/user";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** A burst brake per client address and per member; the hourly limits are the database's (`team_hour`). */
const ADDRESS_LIMIT = rateLimit({ name: "admin-bookings-address", max: 120, windowMs: MINUTE });
const MEMBER_LIMIT = rateLimit({ name: "admin-bookings-member", max: 30, windowMs: MINUTE });

const MAX_BODY = 1024;

/**
 * The team's booking actions that send mail (ADR 0110 §15, programme B8 item 1a):
 *
 *   POST { action: "resend", reference, notification }   200 { ok: true }
 *   POST { action: "cancel", reference, reason }         200 { ok: true, mailed }
 *   POST { action: "cancelFuture", customer }            200 { ok: true, cancelled, creatorMailed }
 *
 * - Bearer only; every function runs as the member, so `bookings.manage` and the second factor are checked in SQL.
 *   403 `mfaRequired` or `stepUpRequired`: the console asks for the code and sends the same request again.
 * - Off until live: 404 without real accounts or without the flag. 503 `unavailable` on a database without
 *   20261225100000_booking_team.sql.
 * - Refusals: 400 `invalid` with the field; 403 `forbidden`; 404 `notFound`; 409 `state` (over already; reason
 *   `unknown`: that e-mail may have gone out; `notStopped`: the account is not stopped), `too_late` (the e-mail expired),
 *   `notYourself`; 413 `tooLarge`; 429 `limit` with the reason (`resend`, `email`) or `rateLimited`, both with
 *   `Retry-After`; 503 `busy_retry`; 502 `failed`.
 * - The e-mails a call wrote are claimed by id before the answer and sent in `after()`; those of `cancelFuture` are
 *   not: the job sends them within 5 minutes. A claim that fails changes nothing of the answer: the booking is done, the
 *   rows stay unclaimed and the job sends them.
 * - `creatorMailed` (left out when nothing was cancelled): whether the creator's own e-mail about a mass cancellation went
 *   out, null when the mail service gave no clear answer. It is sent before the answer (creator-mail.ts); `false` and null
 *   are still a 200, for the bookings are cancelled.
 */
export async function POST(request: Request) {
  if (!bookingRoutesOn()) return absent();
  const byAddress = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!byAddress.ok) return answer({ ok: false, error: "rateLimited" }, 429, retryHeaders(byAddress));
  const signedIn = await requireUser(request, { outage: "unavailable" });
  if (signedIn instanceof Response) return signedIn;
  const byMember = MEMBER_LIMIT.take(valueKey("account", signedIn.user.id));
  if (!byMember.ok) return answer({ ok: false, error: "rateLimited" }, 429, retryHeaders(byMember));

  const raw = await readBody(request, MAX_BODY);
  if (raw === null) return answer({ ok: false, error: "tooLarge" }, 413);
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return answer({ ok: false, error: "invalid", field: "input" }, 400);
  }
  const parsed = teamBody.safeParse(input);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path ?? [];
    return answer({ ok: false, error: "invalid", field: path.length > 0 ? path.join(".") : "input" }, 400);
  }

  try {
    const outcome = await runTeamAction(signedIn.db, parsed.data);
    if (outcome.mails.length > 0) await sendAfterAnswer(outcome.mails);
    return answer(outcome.body, outcome.status, outcome.headers ?? {});
  } catch (error) {
    // The error's name only: its message may hold a name or an address.
    console.error("bookings: team action failed", error instanceof Error ? error.name : "unknown");
    return answer({ ok: false, error: "failed" }, 502);
  }
}

/** Claims the rows and sends them after the answer. What fails here is the job's: the action itself stands. */
async function sendAfterAnswer(mails: string[]) {
  try {
    sendClaimedAfter(await claimMails(serviceSupabase(), mails));
  } catch (error) {
    console.error("bookings: team mails wait for the job", error instanceof Error ? error.name : "unknown");
  }
}

/** A method this route does not take: 405 with `Allow: POST` (404 while bookings are off). */
function notAllowed() {
  if (!bookingRoutesOn()) return absent();
  return answer({ ok: false, error: "method" }, 405, { Allow: "POST" });
}
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE };
