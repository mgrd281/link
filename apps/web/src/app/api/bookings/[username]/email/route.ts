import * as z from "zod";

import { routeUsername } from "@/features/bookings/server/create";
import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { answer, failSafe, refuse, refusal } from "@/features/bookings/server/respond";
import { correctEmail } from "@/features/bookings/server/visitor-calls";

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
    const outcome = await correctEmail(call, parsed.data.token, parsed.data.email);
    return "ok" in outcome ? refuse(outcome) : answer({ ok: true, ...outcome });
  });
}

export function GET() {
  return postOnly();
}
