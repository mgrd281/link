import * as z from "zod";

import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { isManageRefusal, runManage } from "@/features/bookings/server/manage-run";
import { answer, failSafe, refuse, refusal } from "@/features/bookings/server/respond";
import { manageView } from "@/features/bookings/server/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const body = z.strictObject({
  token: z.string().max(80).optional(),
  reference: z.string().max(20).optional(),
  code: z.string().max(20).optional(),
  action: z.enum(["view", "cancel", "reschedule", "forget"]),
  reason: z.string().max(300).optional(),
  startsAt: z.string().max(40).optional(),
  optionId: z.string().regex(GUID).optional(),
  idempotencyKey: z.string().regex(GUID).optional(),
});

/**
 * The manage page's one address (ADR 0110 §9). The page script reads the token from `location.hash` and POSTs it here
 * in the body; without the fragment the code form posts the reference and the manage code. No GET changes anything.
 *
 *   POST { token | reference + code, action: view }                                   200 { ok, booking: view }
 *   POST { …, action: cancel, reason?, idempotencyKey? }                              200 { ok, booking }
 *   POST { …, action: reschedule, startsAt, optionId?, idempotencyKey }               200 { ok, booking }
 *   POST { …, action: forget }                                                         200 { ok, forgotten: true }
 *
 * A wrong token or code is a generic 404 (manage.ts counts and locks wrong tries: 429 `limit`); a booking ended more
 * than 30 days ago is a 404 too. Moves answer ADR §5's map (409 with the three nearest free times, the booking itself
 * left out), plus 409 `state` | `cutoff` | `moves`; 410 `option` when the booking's option is gone or another one is
 * asked for; 422 `key_reuse`; 503 `busy_retry` with Retry-After: 2.
 */
export async function POST(request: Request) {
  const call = await visitorPost(request, "manage");
  if (call instanceof Response) return call;
  const parsed = body.safeParse(call.body);
  if (!parsed.success) return refuse(refusal(400, "invalid", { field: String(parsed.error.issues[0]?.path[0] ?? "input") }));
  const input = parsed.data;
  return failSafe("manage", async () => {
    const result = await runManage(call, input);
    if (isManageRefusal(result)) return refuse(result);
    if (result.kind === "view") return answer({ ok: true, booking: manageView(result.row, call.now) });
    if (result.kind === "forgotten") return answer({ ok: true, forgotten: true });
    return answer({ ok: true, booking: result.booking });
  });
}

export function GET() {
  return postOnly();
}
