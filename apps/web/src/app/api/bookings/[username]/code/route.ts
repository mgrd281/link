import * as z from "zod";

import { routeUsername } from "@/features/bookings/server/create";
import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { answer, failSafe, refuse, refusal } from "@/features/bookings/server/respond";
import { holdCode } from "@/features/bookings/server/visitor-calls";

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
    const outcome = await holdCode(call, parsed.data.token, parsed.data.action, parsed.data.code);
    return "ok" in outcome ? refuse(outcome) : answer({ ok: true, ...outcome });
  });
}

export function GET() {
  return postOnly();
}
