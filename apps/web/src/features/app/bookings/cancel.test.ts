import { describe, expect, it, vi } from "vitest";

import { cancelBooking, cancelled } from "./cancel";
import { BookingsError, type BookingDetail, type BookingEvent, type BookingMail, type BookingsClient, type BookingStatus } from "./types";

/*
 * The owner's "Absagen" (ADR 0110 §14; plan B5 after the merge with B6): one request to POST /api/bookings/owner, whose
 * booking_owner_cancel writes the visitor's cancellation e-mail. The route takes no key for a cancellation: the booking's
 * state is the guard (a second cancellation is refused as `state` and writes nothing). A tap while one runs joins it;
 * an answer that was lost, or a refusal because it is already cancelled, is resolved by reading the booking, never by
 * sending again.
 */

const mail = (over: Partial<BookingMail> = {}): BookingMail => ({
  id: "m1",
  kind: "cancelled",
  recipient: "visitor",
  state: "queued",
  delivery: null,
  sequence: 1,
  createdAt: "2027-03-01T08:00:00.000Z",
  expiresAt: "2027-03-02T09:00:00.000Z",
  dueAt: "2027-03-01T08:00:00.000Z",
  sentAt: null,
  ...over,
});

const booking = (status: BookingStatus, mails: BookingMail[] = [], sequence = 1, by: BookingEvent["actor"] = "owner") =>
  ({ id: "b1", status, sequence, mails, events: status.startsWith("cancelled") ? [{ at: "2027-03-01T08:00:00.000Z", actor: by, action: "cancelled" }] : [] }) as unknown as BookingDetail;

function fakeClient(cancel: BookingsClient["cancel"], detail: BookingsClient["detail"] = () => Promise.resolve(null)) {
  const client = { cancel: vi.fn(cancel), detail: vi.fn(detail) };
  return { client, typed: client as unknown as BookingsClient };
}

describe("a cancellation as the booking stands", () => {
  it("is done when the owner cancelled it, mailed when the person's cancellation of this state is written", () => {
    expect(cancelled(booking("cancelled_owner", [mail()]))).toEqual({ mailed: true });
    expect(cancelled(booking("cancelled_owner", [mail({ sequence: 0 })]))).toEqual({ mailed: false });
    expect(cancelled(booking("cancelled_owner", [mail({ recipient: "owner", kind: "owner_cancelled" })]))).toEqual({ mailed: false });
    expect(cancelled(booking("cancelled_owner"))).toEqual({ mailed: false });
    expect(cancelled(booking("cancelled_visitor", [mail()]))).toBeNull();
    expect(cancelled(booking("confirmed"))).toBeNull();
    expect(cancelled(null)).toBeNull();
  });
});

describe("cancelBooking", () => {
  it("sends one request and says what the route answered", async () => {
    const { client, typed } = fakeClient(() => Promise.resolve({ mailed: true }));
    await expect(cancelBooking(typed, "b1", "Krank.")).resolves.toEqual({ mailed: true });
    expect(client.cancel).toHaveBeenCalledTimes(1);
    expect(client.cancel).toHaveBeenCalledWith("b1", "Krank.");
    expect(client.detail).not.toHaveBeenCalled();
  });

  it("joins a second tap to the request already running: one cancellation, one answer", async () => {
    let release: (value: { mailed: boolean }) => void = () => undefined;
    const { client, typed } = fakeClient(() => new Promise((resolve) => (release = resolve)));
    const first = cancelBooking(typed, "b1", null);
    const second = cancelBooking(typed, "b1", null);
    expect(second).toBe(first);
    release({ mailed: false });
    await expect(Promise.all([first, second])).resolves.toEqual([{ mailed: false }, { mailed: false }]);
    expect(client.cancel).toHaveBeenCalledTimes(1);
    // Once it ended, a new tap is a new request (the route refuses it if the booking has already ended).
    void cancelBooking(typed, "b1", null);
    expect(client.cancel).toHaveBeenCalledTimes(2);
  });

  it("reads the booking when the answer was lost: cancelled means done, and nothing is sent again", async () => {
    const { client, typed } = fakeClient(
      () => Promise.reject(new BookingsError("failed")),
      () => Promise.resolve(booking("cancelled_owner", [mail()])),
    );
    await expect(cancelBooking(typed, "b1", null)).resolves.toEqual({ mailed: true });
    expect(client.cancel).toHaveBeenCalledTimes(1);
    expect(client.detail).toHaveBeenCalledWith("b1");
  });

  it("says the error when the booking still stands: the cancellation did not happen", async () => {
    const { client, typed } = fakeClient(
      () => Promise.reject(new BookingsError("offline")),
      () => Promise.resolve(booking("confirmed")),
    );
    await expect(cancelBooking(typed, "b1", null)).rejects.toMatchObject({ code: "offline" });
    expect(client.cancel).toHaveBeenCalledTimes(1);
  });

  it("takes a refusal as `state` for done when the owner's cancellation is already there (a repeat of a lost answer)", async () => {
    const { typed } = fakeClient(
      () => Promise.reject(new BookingsError("state")),
      () => Promise.resolve(booking("cancelled_owner")),
    );
    await expect(cancelBooking(typed, "b1", null)).resolves.toEqual({ mailed: false });
  });

  it("keeps `state` when the Linkyo team cancelled it first: the owner's message never went out", async () => {
    const { typed } = fakeClient(
      () => Promise.reject(new BookingsError("state")),
      () => Promise.resolve(booking("cancelled_owner", [mail()], 1, "team")),
    );
    await expect(cancelBooking(typed, "b1", "Krank.")).rejects.toMatchObject({ code: "state" });
  });

  it("keeps `state` when the person cancelled first, and an error the booking cannot settle without reading it", async () => {
    const visitor = fakeClient(
      () => Promise.reject(new BookingsError("state")),
      () => Promise.resolve(booking("cancelled_visitor")),
    );
    await expect(cancelBooking(visitor.typed, "b1", null)).rejects.toMatchObject({ code: "state" });
    const unreadable = fakeClient(
      () => Promise.reject(new BookingsError("failed")),
      () => Promise.reject(new BookingsError("offline")),
    );
    await expect(cancelBooking(unreadable.typed, "b1", null)).rejects.toMatchObject({ code: "failed" });
    const signedOut = fakeClient(() => Promise.reject(new BookingsError("signedOut")));
    await expect(cancelBooking(signedOut.typed, "b1", null)).rejects.toMatchObject({ code: "signedOut" });
    expect(signedOut.client.detail).not.toHaveBeenCalled();
  });
});
