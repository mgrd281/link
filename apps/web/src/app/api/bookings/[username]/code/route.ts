import { z } from "zod";

import { routeUsername, visitorBooking } from "@/features/bookings/server/create";
import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { authoriseToken, isRefusal } from "@/features/bookings/server/manage";
import { answer, databaseRefusal, failSafe, refuse, refusal } from "@/features/bookings/server/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.strictObject({
  token: z.string().max(80),
  action: z.enum(["confirm", "resend", "extend", "release"]),
  code: z.string().max(12).optional(),
});

/**
 * The code screen of a `pending_code` hold (ADR 0110 §8, §10), authorised by the manage token from the create answer:
 *
 *   POST { token, action: confirm | resend | extend | release, code? }
 *   200 { ok, accepted, booking, triesLeft?, answer? }
 *
 * `accepted` is false for a wrong code (with `triesLeft`), true once confirmed (the booking moves on by the option's
 * approval) or for another action that succeeded; `answer: "notice"` when a request would now be too close to its start.
 * 404 for a wrong token, 429 `limit` (`extend` once, `code_sends` 1 + 3) with Retry-After. Until B5 the new mails wait
 * unsent (their claim lapses, plan B3 item 8).
 */
export async function POST(request: Request, { params }: { params: Promise<{ username: string }> }) {
  const call = await visitorPost(request, "code");
  if (call instanceof Response) return call;
  if (routeUsername((await params).username) === null) return refuse(refusal(404, "notFound"));
  const parsed = body.safeParse(call.body);
  if (!parsed.success) return refuse(refusal(400, "invalid", { field: String(parsed.error.issues[0]?.path[0] ?? "input") }));
  return failSafe("code", async () => {
    const booking = await authoriseToken(call, parsed.data.token);
    if (isRefusal(booking)) return refuse(booking);
    const { data, error } = await call.client.rpc("booking_code", {
      hold_id: booking.id,
      code_action: parsed.data.action,
      ...(parsed.data.code === undefined ? {} : { code: parsed.data.code.trim() }),
    });
    if (error) return refuse(databaseRefusal(error, call.now));
    const row = data as { ok?: unknown; tries_left?: unknown; answer?: unknown; reference: string; status: string; starts_at: string; ends_at: string; expires_at: string | null };
    return answer({
      ok: true,
      accepted: row.ok === true,
      booking: visitorBooking(row),
      ...(typeof row.tries_left === "number" ? { triesLeft: row.tries_left } : {}),
      ...(typeof row.answer === "string" ? { answer: row.answer } : {}),
    });
  });
}

export function GET() {
  return postOnly();
}
