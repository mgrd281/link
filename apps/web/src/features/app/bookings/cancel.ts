import { errorCode, type BookingDetail, type BookingsClient, type BookingsErrorCode } from "./types";

/*
 * The owner's "Absagen" (ADR 0110 §14; plan B5 after the merge with B6). The one way to cancel from the dashboard:
 * `client.cancel`, which the real client sends to POST /api/bookings/owner, whose booking_owner_cancel writes the
 * visitor's cancellation e-mail for B5's sender. The route takes no key for a cancellation (its body is strict): the
 * booking's own state is the guard, since booking_owner_cancel refuses a booking that is no longer live (409 `state`)
 * and writes nothing then. So a tap while a cancellation runs joins it here, and an answer that was lost is resolved by
 * reading the booking, never by sending again (the rule of a lost answer, as for a visitor's booking).
 */

/**
 * The owner's cancellation as the booking now stands, or null when it is not cancelled by the owner. The Linkyo team's
 * cancellation leaves the same status (admin_booking_cancel, ADR 0110 §15), but the owner's own did not happen then: her
 * message to the visitor was not sent.
 */
export function cancelled(detail: BookingDetail | null): { mailed: boolean } | null {
  if (detail?.status !== "cancelled_owner") return null;
  if (detail.events.some((event) => event.action === "cancelled" && event.actor === "team")) return null;
  return { mailed: detail.mails.some((mail) => mail.recipient === "visitor" && mail.kind === "cancelled" && mail.sequence === detail.sequence) };
}

/** Errors after which the cancellation may have gone through (or already had): the booking says. */
const UNSETTLED: readonly BookingsErrorCode[] = ["failed", "offline", "busy_retry", "state"];

const running = new WeakMap<BookingsClient, Map<string, Promise<{ mailed: boolean }>>>();

async function settle(client: BookingsClient, booking: string, message: string | null): Promise<{ mailed: boolean }> {
  try {
    return await client.cancel(booking, message);
  } catch (error) {
    if (!UNSETTLED.includes(errorCode(error))) throw error;
    const now = await client.detail(booking).catch(() => null);
    const done = cancelled(now);
    if (done) return done;
    throw error;
  }
}

/** Cancels once: a second call for the same booking while the first runs gets the first's answer. */
export function cancelBooking(client: BookingsClient, booking: string, message: string | null): Promise<{ mailed: boolean }> {
  let calls = running.get(client);
  if (!calls) {
    calls = new Map();
    running.set(client, calls);
  }
  const current = calls.get(booking);
  if (current) return current;
  const work = settle(client, booking, message).finally(() => calls.delete(booking));
  calls.set(booking, work);
  return work;
}
