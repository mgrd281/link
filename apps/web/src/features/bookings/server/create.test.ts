import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import type { AvailabilityRows } from "@/features/bookings/slots";
import type { Db } from "@/lib/supabase/server";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { createBooking, createdBody, earlyText, HONEYPOT, readBookingBody, REPLAY_TOKEN_MINUTES, requestHash, routeUsername, type BookingRequest } from "./create";
import { emailKeys } from "./keys";
import { readReceipt } from "./receipt";
import { formStart, manageTokenValid, tokenBooking, type BookingSecrets } from "./tokens";

const secrets: BookingSecrets = { current: "a-new-booking-secret-of-forty-bytes-00002", previous: null };
const ACCOUNT = "6a1f3c7e-2b4d-4e8f-9a0b-1c2d3e4f5a6b";
const OPTION = "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11";
const KEY = "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77";
const BOOKING = "7b2e4d8f-3c5e-4f90-8b1c-2d3e4f5a6b7c";
const NOW = new Date("2027-02-26T07:00:00Z");

const body = (over: Record<string, unknown> = {}) => ({
  optionId: OPTION,
  startsAt: "2027-03-02T09:00:00.000Z",
  name: "Mila Mustermann",
  email: "Mila.Mustermann@Example.com",
  idempotencyKey: KEY,
  locale: "en",
  timeZone: "Europe/Lisbon",
  ...over,
});

const answer = (over: Record<string, unknown> = {}) => ({
  id: BOOKING,
  reference: "LY-7K3M9Q",
  status: "confirmed",
  token_version: 0,
  starts_at: "2027-03-02T09:00:00+00:00",
  ends_at: "2027-03-02T10:00:00+00:00",
  expires_at: null,
  sequence: 0,
  claim: "9d9e8f7a-1111-4222-8333-944455556666",
  notifications: [
    { id: "aaaaaaaa-1111-4222-8333-944455556666", kind: "confirmation", recipient: "visitor" },
    { id: "bbbbbbbb-1111-4222-8333-944455556666", kind: "owner_new", recipient: "owner" },
  ],
  ...over,
});

const free: AvailabilityRows = {
  timeZone: "Europe/Berlin",
  holidayRegion: null,
  slotStepMinutes: null,
  dailyCap: null,
  hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start: 540, end: 720 })),
  overrides: [],
  timeOff: [],
  holidays: [],
  bookings: [{ start: "2027-03-02T09:00:00Z", end: "2027-03-02T10:00:00Z", before: 0, after: 0 }],
  counts: [],
  options: [{ id: OPTION, serviceId: "s", minutes: 60, before: 0, after: 0, minNoticeMinutes: 0, maxDaysAhead: 365, approval: "auto" }],
};

/**
 * A service client whose profile lookup finds `profile`, whose RPCs answer in turn and whose booking row was made at
 * `booking.created_at` (NOW unless a test sets it).
 */
function fakeClient(profile: { id: string } | null, ...answers: { data: unknown; error: unknown }[]) {
  const rpc = vi.fn();
  for (const next of answers) rpc.mockResolvedValueOnce(next);
  const booking = { created_at: NOW.toISOString() };
  const maybeSingle = vi.fn().mockResolvedValue({ data: profile, error: null });
  const eq = vi.fn(() => ({ maybeSingle }));
  const made = vi.fn(() => ({ maybeSingle: () => Promise.resolve({ data: booking, error: null }) }));
  const from = vi.fn((table: string) => ({ select: () => ({ eq: table === "bookings" ? made : eq }) }));
  return { client: { rpc, from } as unknown as Db, rpc, from, eq, booking, made };
}

const input = (rpc: ReturnType<typeof vi.fn>) => (rpc.mock.calls[0]?.[1] as { input: Record<string, unknown> }).input;

describe("the booking body (ADR 0110 §8, §10)", () => {
  it("is normalised: whole minutes in UTC, one-line fields without control characters, the note's lines kept", () => {
    const read = readBookingBody(
      body({ startsAt: "2027-03-02T10:00:00+01:00", name: "  Mila\r\nATTENDEE:x  ", phone: " +49 30 1234 ", note: " Erste Zeile\r\nZweite\u0007 ", serviceId: OPTION.toUpperCase() }),
    ) as BookingRequest;
    expect(read).toMatchObject({
      startsAt: "2027-03-02T09:00:00.000Z",
      name: "Mila ATTENDEE:x",
      email: "mila.mustermann@example.com",
      phone: "+49 30 1234",
      note: "Erste Zeile\nZweite",
      serviceId: OPTION,
      locale: "en",
      timeZone: "Europe/Lisbon",
      address: null,
    });
  });

  it("refuses with the field: an unknown key, seconds in the time, no name, no address, too long a phone or note", () => {
    expect(readBookingBody(body({ price: 0 }))).toMatchObject({ status: 400, error: "invalid" });
    expect(readBookingBody(body({ startsAt: "2027-03-02T09:00:30Z" }))).toMatchObject({ extra: { field: "startsAt" } });
    expect(readBookingBody(body({ startsAt: "tomorrow" }))).toMatchObject({ extra: { field: "startsAt" } });
    expect(readBookingBody(body({ name: " \u0000 " }))).toMatchObject({ extra: { field: "name" } });
    expect(readBookingBody(body({ email: "mila@" }))).toMatchObject({ extra: { field: "email" } });
    expect(readBookingBody(body({ phone: "1".repeat(33) }))).toMatchObject({ extra: { field: "phone" } });
    expect(readBookingBody(body({ note: "x".repeat(501) }))).toMatchObject({ extra: { field: "note" } });
    expect(readBookingBody(body({ optionId: "1" }))).toMatchObject({ extra: { field: "optionId" } });
    expect(readBookingBody(body({ locale: "fr" }))).toMatchObject({ extra: { field: "locale" } });
    expect(readBookingBody("not an object")).toMatchObject({ extra: { field: "input" } });
  });

  it.each([
    ["Europe/Kiev", "Europe/Kyiv"],
    ["Asia/Calcutta", "Asia/Kolkata"],
    ["europe/berlin", "Europe/Berlin"],
    [" Europe/Lisbon ", "Europe/Lisbon"],
    ["Factory", null],
    ["Mars/Olympus_Mons", null],
    ["+01:00", null],
    ["", null],
  ])("stores the visitor's zone %j as its IANA primary name: %j (EG15)", (zone, stored) => {
    expect((readBookingBody(body({ timeZone: zone })) as BookingRequest).timeZone).toBe(stored);
  });

  it("is refused without a field when the honeypot holds anything", () => {
    expect(readBookingBody(body({ [HONEYPOT]: "https://spam.example" }))).toEqual({ ok: false, status: 400, error: "invalid" });
    expect(readBookingBody(body({ [HONEYPOT]: "" }))).not.toHaveProperty("error");
  });

  it("hashes the booking's fields, not the key, the form start or the honeypot", () => {
    const first = readBookingBody(body()) as BookingRequest;
    expect(requestHash(first)).toMatch(/^[0-9a-f]{64}$/);
    expect(requestHash(readBookingBody(body({ idempotencyKey: OPTION, formStart: "x" })) as BookingRequest)).toBe(requestHash(first));
    expect(requestHash(readBookingBody(body({ note: "anders" })) as BookingRequest)).not.toBe(requestHash(first));
  });

  it("takes the offer's digest and the ticked box, hashes both, and leaves a free appointment's hash as it was", () => {
    const free = readBookingBody(body()) as BookingRequest;
    expect(free).toMatchObject({ agreed: null, early: false });
    const paid = readBookingBody(body({ agreed: "0123456789abcdef", early: true })) as BookingRequest;
    expect(paid).toMatchObject({ agreed: "0123456789abcdef", early: true });
    const hashes = [free, paid, { ...paid, agreed: "fedcba9876543210" }, { ...paid, early: false }].map(requestHash);
    expect(new Set(hashes).size).toBe(4);
    const { agreed, early, idempotencyKey, formStart: start, ...before } = free;
    expect([agreed, early, idempotencyKey, start]).toEqual([null, false, KEY, null]);
    expect(requestHash(free)).toBe(createHash("sha256").update(JSON.stringify(Object.values(before))).digest("hex"));
    // A box is ticked or it is not there; the words beside it are never the browser's.
    for (const over of [{ early: false }, { early: "1" }, { early_text: "x" }, { earlyText: "x" }, { agreed: "x".repeat(65) }]) expect(readBookingBody(body(over)), JSON.stringify(over)).toMatchObject({ status: 400 });
  });

  it("names a creator by a username the rules allow", () => {
    expect(routeUsername("Mila")).toBe("mila");
    for (const value of ["", "ab", "-mila", "mila_", "mi la", "x".repeat(31), "%2e%2e"]) expect(routeUsername(value), value).toBeNull();
  });
});

describe("createBooking (the create code of the route and B4's server action)", () => {
  const ok = { data: answer(), error: null };

  it("books: keyed e-mail, keyed address, a 201 with the manage token and the receipt, the claim kept on the server", async () => {
    const { client, rpc, eq } = fakeClient({ id: ACCOUNT }, ok);
    const created = await createBooking({ client, secrets, username: "Mila", body: body(), ip: "203.0.113.7", now: NOW });
    expect(eq).toHaveBeenCalledWith("username", "mila");
    expect(rpc).toHaveBeenCalledWith("booking_create", expect.anything());
    const sent = input(rpc);
    const keys = emailKeys(secrets, ACCOUNT, "mila.mustermann@example.com");
    expect(sent).toMatchObject({
      handle: "mila",
      option_id: OPTION,
      starts_at: "2027-03-02T09:00:00.000Z",
      email: "mila.mustermann@example.com",
      email_hmac: keys?.account,
      global_hmac: keys?.global,
      locale: "en",
      time_zone: "Europe/Lisbon",
      idempotency_key: KEY,
      escalate: true,
    });
    expect(sent.ip_key).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(sent)).not.toContain("203.0.113.7");
    expect(sent.request_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(created).toMatchObject({ ok: true, status: 201, booking: { reference: "LY-7K3M9Q", status: "confirmed", startsAt: "2027-03-02T09:00:00.000Z", endsAt: "2027-03-02T10:00:00.000Z", expiresAt: null } });
    if (!created.ok) throw new Error("refused");
    expect(tokenBooking(created.manageToken)).toBe(BOOKING);
    expect(manageTokenValid(secrets, created.manageToken, BOOKING, 0)).toBe(true);
    expect(readReceipt(secrets, created.receipt, NOW)).toEqual({ id: BOOKING, full: true });
    expect(created.claim).toBe("9d9e8f7a-1111-4222-8333-944455556666");
    expect(created.notifications).toHaveLength(2);
    expect(createdBody(created)).toEqual({ ok: true, booking: created.booking, manageToken: created.manageToken, receipt: created.receipt });
  });

  it("sends a paid appointment's digest and the words beside the box in the request's language, the name left open", async () => {
    for (const [locale, messages] of [["de", de], ["en", en], ["ar", ar]] as const) {
      const { client, rpc } = fakeClient({ id: ACCOUNT }, ok);
      await createBooking({ client, secrets, username: "mila", body: body({ locale, agreed: "0123456789abcdef", early: true }), ip: "203.0.113.7", now: NOW });
      expect(input(rpc)).toMatchObject({ agreed: "0123456789abcdef", early_text: messages.booking.flow.early.label });
      expect(await earlyText(locale)).toContain("{name}");
    }
  });

  it("sends a free appointment what it always sent, and no words for a box that is not ticked", async () => {
    const free = fakeClient({ id: ACCOUNT }, ok);
    await createBooking({ client: free.client, secrets, username: "mila", body: body(), ip: "203.0.113.7", now: NOW });
    expect(Object.keys(input(free.rpc)).filter((key) => key === "agreed" || key === "early_text")).toEqual([]);
    const paid = fakeClient({ id: ACCOUNT }, { data: null, error: { code: "P0001", message: "linkyo:invalid", details: "early" } });
    const refused = await createBooking({ client: paid.client, secrets, username: "mila", body: body({ agreed: "0123456789abcdef" }), ip: "203.0.113.7", now: NOW });
    expect(input(paid.rpc)).not.toHaveProperty("early_text");
    expect(refused).toMatchObject({ status: 400, error: "invalid", extra: { field: "early" } });
  });

  it("books nothing when the offer is not the one that was shown: 409 changed, and no other times", async () => {
    const { client, rpc } = fakeClient({ id: ACCOUNT }, { data: null, error: { code: "P0001", message: "linkyo:changed" } });
    const refused = await createBooking({ client, secrets, username: "mila", body: body({ agreed: "0123456789abcdef", early: true }), ip: "203.0.113.7", now: NOW });
    expect(refused).toEqual({ ok: false, status: 409, error: "changed" });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("asks for the code when the form start is missing, foreign or too fast, and not when a person filled it", async () => {
    const shown = new Date(NOW.getTime() - 20_000);
    const cases: [unknown, boolean][] = [
      [undefined, true],
      [formStart(secrets, "chili", shown), true],
      [formStart(secrets, "mila", new Date(NOW.getTime() - 1_000)), true],
      [formStart(secrets, "mila", shown), false],
    ];
    for (const [start, escalate] of cases) {
      const { client, rpc } = fakeClient({ id: ACCOUNT }, ok);
      await createBooking({ client, secrets, username: "mila", body: body(start === undefined ? {} : { formStart: start }), ip: "203.0.113.7", now: NOW });
      expect(input(rpc).escalate, String(start)).toBe(escalate);
    }
  });

  it("keys no address for the machine itself, and answers a retry with the first booking (200)", async () => {
    const { client, rpc } = fakeClient({ id: ACCOUNT }, { data: answer({ claim: null, notifications: [] }), error: null });
    const created = await createBooking({ client, secrets, username: "mila", body: body(), ip: "127.0.0.1", now: NOW });
    expect(input(rpc).ip_key).toBeNull();
    expect(created).toMatchObject({ ok: true, status: 200, claim: null });
  });

  it("answers a repeat with the manage token only while the booking is new: later the key alone hands out nothing", async () => {
    const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
    const lost = fakeClient({ id: ACCOUNT }, { data: answer({ claim: null, notifications: [] }), error: null });
    lost.booking.created_at = minutesAgo(REPLAY_TOKEN_MINUTES - 1);
    const retry = await createBooking({ client: lost.client, secrets, username: "mila", body: body(), ip: "203.0.113.9", now: NOW });
    if (!retry.ok) throw new Error("the retry is refused");
    expect(retry.status).toBe(200);
    expect(manageTokenValid(secrets, retry.manageToken, BOOKING, 0)).toBe(true);
    expect(lost.made).toHaveBeenCalledWith("id", BOOKING);

    const found = fakeClient({ id: ACCOUNT }, { data: answer({ claim: null, notifications: [] }), error: null });
    found.booking.created_at = minutesAgo(REPLAY_TOKEN_MINUTES + 1);
    const late = await createBooking({ client: found.client, secrets, username: "mila", body: body(), ip: "203.0.113.9", now: NOW });
    if (!late.ok) throw new Error("the late repeat is refused");
    expect(late).toMatchObject({ status: 200, booking: { reference: "LY-7K3M9Q" }, manageToken: "" });
    expect(createdBody(late).manageToken).toBe("");

    // A first answer never asks for the row's age.
    const first = fakeClient({ id: ACCOUNT }, ok);
    first.booking.created_at = minutesAgo(600);
    const made = await createBooking({ client: first.client, secrets, username: "mila", body: body(), ip: "203.0.113.9", now: NOW });
    expect(made.ok && manageTokenValid(secrets, made.manageToken, BOOKING, 0)).toBe(true);
    expect(first.made).not.toHaveBeenCalled();
  });

  it("refuses the honeypot, a bad username and an unknown account before booking_create", async () => {
    const trap = fakeClient({ id: ACCOUNT });
    expect(await createBooking({ client: trap.client, secrets, username: "mila", body: body({ [HONEYPOT]: "x" }), ip: "203.0.113.7", now: NOW })).toMatchObject({ status: 400, error: "invalid" });
    expect(trap.from).not.toHaveBeenCalled();
    expect(trap.rpc).not.toHaveBeenCalled();
    expect(await createBooking({ client: trap.client, secrets, username: "../x", body: body(), ip: "203.0.113.7", now: NOW })).toMatchObject({ status: 404, error: "notFound" });
    const nobody = fakeClient(null);
    expect(await createBooking({ client: nobody.client, secrets, username: "nobody", body: body(), ip: "203.0.113.7", now: NOW })).toMatchObject({ status: 404, error: "notFound" });
    expect(nobody.rpc).not.toHaveBeenCalled();
  });

  it("answers a taken time with 409 and the three nearest free times from a fresh read", async () => {
    const { client, rpc } = fakeClient({ id: ACCOUNT }, { data: null, error: { code: "P0001", message: "linkyo:taken" } }, { data: free, error: null });
    const refused = await createBooking({ client, secrets, username: "mila", body: body(), ip: "203.0.113.7", now: NOW });
    expect(refused).toMatchObject({ ok: false, status: 409, error: "taken" });
    expect(rpc.mock.calls[1]?.[0]).toBe("booking_availability");
    if (refused.ok) throw new Error("booked");
    const nearest = refused.extra?.nearest as { start: string }[];
    expect(nearest.map((slot) => slot.start)).toEqual(["2027-03-01T10:00:00.000Z", "2027-03-02T08:00:00.000Z", "2027-03-02T10:00:00.000Z"]);
  });

  it("answers a lock wait with 503 busy_retry and Retry-After: 2, and a limit with 429", async () => {
    const busy = fakeClient({ id: ACCOUNT }, { data: null, error: { code: "55P03", message: "lock timeout" } });
    expect(await createBooking({ client: busy.client, secrets, username: "mila", body: body(), ip: "203.0.113.7", now: NOW })).toEqual({
      ok: false,
      status: 503,
      error: "busy_retry",
      headers: { "Retry-After": "2" },
    });
    const capped = fakeClient({ id: ACCOUNT }, { data: null, error: { code: "P0001", message: "linkyo:limit", details: "ip_holds" } });
    expect(await createBooking({ client: capped.client, secrets, username: "mila", body: body(), ip: "203.0.113.7", now: NOW })).toMatchObject({
      status: 429,
      error: "limit",
      extra: { reason: "ip_holds" },
      headers: { "Retry-After": "600" },
    });
  });
});
