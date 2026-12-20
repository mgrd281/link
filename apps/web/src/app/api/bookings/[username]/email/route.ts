import { z } from "zod";

import { routeUsername, visitorBooking } from "@/features/bookings/server/create";
import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { emailKeys } from "@/features/bookings/server/keys";
import { authoriseToken, isRefusal } from "@/features/bookings/server/manage";
import { answer, databaseRefusal, failSafe, refuse, refusal } from "@/features/bookings/server/respond";
import { manageToken } from "@/features/bookings/server/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.strictObject({ token: z.string().max(80), email: z.string().max(254) });

/**
 * "Falsche Adresse? Korrigieren" (ADR 0110 §8): within 15 minutes of the booking and once, authorised by the manage
 * token only, never by anything in an address (the receipt in the success view's address authorises nothing).
 *
 *   POST { token, email }   200 { ok, booking, manageToken }
 *
 * Both e-mail keys of the new address are computed here (the subkeys live only on the server); booking_email_correct
 * runs the global cap and the account's limits on it, replaces the address and raises `token_version`, so the old link
 * is dead and the answer carries the new token. 400 `invalid` (+ field), 404 (wrong token), 409 `once` | `too_late`,
 * 429 `limit` with Retry-After.
 */
export async function POST(request: Request, { params }: { params: Promise<{ username: string }> }) {
  const call = await visitorPost(request, "email");
  if (call instanceof Response) return call;
  if (routeUsername((await params).username) === null) return refuse(refusal(404, "notFound"));
  const parsed = body.safeParse(call.body);
  if (!parsed.success) return refuse(refusal(400, "invalid", { field: String(parsed.error.issues[0]?.path[0] ?? "input") }));
  return failSafe("email", async () => {
    const booking = await authoriseToken(call, parsed.data.token);
    if (isRefusal(booking)) return refuse(booking);
    const { data: owner, error: lookup } = await call.client.from("bookings").select("profile_id").eq("id", booking.id).maybeSingle();
    if (lookup) return refuse(databaseRefusal(lookup, call.now));
    if (owner === null) return refuse(refusal(404, "notFound"));
    const email = parsed.data.email.trim().toLowerCase();
    const keys = emailKeys(call.secrets, owner.profile_id, email);
    if (keys === null) return refuse(refusal(400, "invalid", { field: "email" }));
    const { data, error } = await call.client.rpc("booking_email_correct", {
      manage_id: booking.id,
      manage_version: booking.version,
      new_email: email,
      address_hmac: keys.account,
      global_hmac: keys.global,
    });
    if (error) return refuse(databaseRefusal(error, call.now));
    const row = data as { id: string; token_version: number; reference: string; status: string; starts_at: string; ends_at: string; expires_at: string | null };
    return answer({ ok: true, booking: visitorBooking(row), manageToken: manageToken(call.secrets, row.id, row.token_version) });
  });
}

export function GET() {
  return postOnly();
}
