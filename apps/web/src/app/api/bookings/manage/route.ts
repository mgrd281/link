import { createHash } from "node:crypto";

import { z } from "zod";

import { visitorBooking } from "@/features/bookings/server/create";
import { withNearest } from "@/features/bookings/server/availability";
import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { authorise, isRefusal } from "@/features/bookings/server/manage";
import { answer, databaseRefusal, failSafe, isTimeRefusal, refuse, refusal } from "@/features/bookings/server/respond";
import { isManageRow, manageView, stillOpens } from "@/features/bookings/server/view";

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
    const booking = await authorise(call, input);
    if (isRefusal(booking)) return refuse(booking);
    const { data, error } = await call.client.rpc("booking_for_manage", { manage_id: booking.id, manage_version: booking.version });
    if (error) return refuse(databaseRefusal(error, call.now));
    if (!isManageRow(data) || !stillOpens(data, call.now)) return refuse(refusal(404, "notFound"));
    const row = data;

    if (input.action === "view") return answer({ ok: true, booking: manageView(row, call.now) });

    if (input.action === "forget") {
      const forgot = await call.client.rpc("booking_visitor_forget", { manage_id: booking.id, manage_version: booking.version });
      return forgot.error ? refuse(databaseRefusal(forgot.error, call.now)) : answer({ ok: true, forgotten: true });
    }

    if (input.action === "cancel") {
      const cancelled = await call.client.rpc("booking_visitor_cancel", {
        manage_id: booking.id,
        manage_version: booking.version,
        reason: input.reason ?? "",
        request_key: (input.idempotencyKey ?? null) as unknown as string,
      });
      if (cancelled.error) return refuse(databaseRefusal(cancelled.error, call.now));
      return answer({ ok: true, booking: visitorBooking(cancelled.data as unknown as Parameters<typeof visitorBooking>[0]) });
    }

    // reschedule
    const start = new Date(input.startsAt ?? "");
    if (Number.isNaN(start.getTime()) || start.getTime() % 60_000 !== 0) return refuse(refusal(400, "invalid", { field: "startsAt" }));
    if (input.idempotencyKey === undefined) return refuse(refusal(400, "invalid", { field: "idempotencyKey" }));
    // A move keeps the booking's option (booking_visitor_reschedule refuses another with 410 `option`); an option the
    // creator deleted since leaves the booking without one (option_id null), and nothing to move it to.
    const chosen = input.optionId ?? row.option_id;
    if (chosen === null) return refuse(refusal(410, "option"));
    const optionId = chosen.toLowerCase();
    const moveHash = createHash("sha256").update(JSON.stringify([start.toISOString(), optionId])).digest("hex");
    const moved = await call.client.rpc("booking_visitor_reschedule", {
      manage_id: booking.id,
      manage_version: booking.version,
      move_to: start.toISOString(),
      move_option: optionId,
      move_key: input.idempotencyKey.toLowerCase(),
      move_hash: moveHash,
    });
    if (moved.error) {
      const outcome = databaseRefusal(moved.error, call.now);
      if (!isTimeRefusal(outcome.error)) return refuse(outcome);
      return refuse(await withNearest(outcome, { client: call.client, username: row.account.username, optionId, start, now: call.now, exceptBooking: booking.id }));
    }
    return answer({ ok: true, booking: visitorBooking(moved.data as unknown as Parameters<typeof visitorBooking>[0]) });
  });
}

export function GET() {
  return postOnly();
}
