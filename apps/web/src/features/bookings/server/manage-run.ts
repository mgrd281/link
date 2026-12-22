import "server-only";

import { createHash } from "node:crypto";

import { withNearest } from "./availability";
import { visitorBooking, type VisitorBooking } from "./create";
import type { VisitorCall } from "./guard";
import { authorise, isRefusal } from "./manage";
import { sendInline } from "./outbox";
import { databaseRefusal, isTimeRefusal, refusal, type Refusal } from "./respond";
import { isManageRow, stillOpens, type ManageRow } from "./view";

/**
 * The manage page's work (ADR 0110 §9), shared by the JSON route (`/api/bookings/manage`, the island's and B3's) and
 * the page's own server action (`app/[locale]/termin`, with and without JavaScript): authorise by token or by
 * reference and code, read the booking, then view, cancel, move or forget it. Nothing here runs on a GET.
 */

export interface ManageInput {
  token?: string | undefined;
  reference?: string | undefined;
  code?: string | undefined;
  action: "view" | "cancel" | "reschedule" | "forget";
  reason?: string | undefined;
  startsAt?: string | undefined;
  optionId?: string | undefined;
  idempotencyKey?: string | undefined;
}

export type ManageResult =
  /** The booking as it stands (`view`), with its id for the move's availability read (`except_booking`). */
  | { kind: "view"; id: string; row: ManageRow }
  | { kind: "changed"; id: string; row: ManageRow; booking: VisitorBooking }
  | { kind: "forgotten"; id: string; row: ManageRow };

export const isManageRefusal = (value: ManageResult | Refusal): value is Refusal => "ok" in value;

export async function runManage(call: VisitorCall, input: ManageInput): Promise<ManageResult | Refusal> {
  const booking = await authorise(call, input);
  if (isRefusal(booking)) return booking;
  const { data, error } = await call.client.rpc("booking_for_manage", { manage_id: booking.id, manage_version: booking.version });
  if (error) return databaseRefusal(error, call.now);
  if (!isManageRow(data) || !stillOpens(data, call.now)) return refusal(404, "notFound");
  const row = data;
  const id = booking.id;

  if (input.action === "view") return { kind: "view", id, row };

  if (input.action === "forget") {
    const forgot = await call.client.rpc("booking_visitor_forget", { manage_id: id, manage_version: booking.version });
    return forgot.error ? databaseRefusal(forgot.error, call.now) : { kind: "forgotten", id, row };
  }

  if (input.action === "cancel") {
    const cancelled = await call.client.rpc("booking_visitor_cancel", {
      manage_id: id,
      manage_version: booking.version,
      reason: input.reason ?? "",
      request_key: (input.idempotencyKey ?? null) as unknown as string,
    });
    if (cancelled.error) return databaseRefusal(cancelled.error, call.now);
    sendInline(cancelled.data);
    return { kind: "changed", id, row, booking: visitorBooking(cancelled.data as unknown as Parameters<typeof visitorBooking>[0]) };
  }

  // reschedule
  const start = new Date(input.startsAt ?? "");
  if (Number.isNaN(start.getTime()) || start.getTime() % 60_000 !== 0) return refusal(400, "invalid", { field: "startsAt" });
  if (input.idempotencyKey === undefined) return refusal(400, "invalid", { field: "idempotencyKey" });
  // A move keeps the booking's option (booking_visitor_reschedule refuses another with 410 `option`); an option the
  // creator deleted since leaves the booking without one (option_id null), and nothing to move it to.
  const chosen = input.optionId ?? row.option_id;
  if (chosen === null) return refusal(410, "option");
  const optionId = chosen.toLowerCase();
  const moveHash = createHash("sha256").update(JSON.stringify([start.toISOString(), optionId])).digest("hex");
  const moved = await call.client.rpc("booking_visitor_reschedule", {
    manage_id: id,
    manage_version: booking.version,
    move_to: start.toISOString(),
    move_option: optionId,
    move_key: input.idempotencyKey.toLowerCase(),
    move_hash: moveHash,
  });
  if (moved.error) {
    const outcome = databaseRefusal(moved.error, call.now);
    if (!isTimeRefusal(outcome.error)) return outcome;
    return withNearest(outcome, { client: call.client, username: row.account.username, optionId, start, now: call.now, exceptBooking: id });
  }
  sendInline(moved.data);
  return { kind: "changed", id, row, booking: visitorBooking(moved.data as unknown as Parameters<typeof visitorBooking>[0]) };
}
