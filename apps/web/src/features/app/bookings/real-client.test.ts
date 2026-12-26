import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readBusySpan, readCalendarRow, readDayStats, readExportRow, readSettings, readState } from "./read";
import { realClient, settingsPatch } from "./real-client";
import { BookingsError } from "./types";

/*
 * The real client's calendars (ADR 0110 §13; plan B7, D.1): which function each call names and with which arguments,
 * the rows read field by field, and the refusals the screens word. The functions themselves are proven in
 * supabase/tests/bookings_calendars.test.sql.
 */

const rpc = vi.hoisted(() =>
  vi.fn<(name: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>>(),
);
vi.mock("@/lib/supabase/browser", () => ({ loadBrowserSupabase: () => Promise.resolve({ rpc }) }));
const session = vi.hoisted((): { token: string | null } => ({ token: "token" }));
vi.mock("@/lib/supabase/access-token", () => ({ accessToken: () => Promise.resolve(session.token) }));

const answer = (data: unknown) => rpc.mockResolvedValueOnce({ data, error: null });
const refuse = (error: { code: string; message?: string; details?: string }) =>
  rpc.mockResolvedValueOnce({ data: null, error });
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => (error instanceof BookingsError ? [error.code, error.detail] : error),
  );

const ID = "6b0b6f0e-1111-4222-8333-444455556666";
const ROW = {
  id: ID,
  label: "Privat",
  host: "calendar.google.com",
  state: "stale",
  stale: true,
  last_read_at: "2026-12-22T09:15:00+00:00",
  last_ok_at: "2026-12-22T08:00:00+00:00",
  last_error: "timeout",
  events: 7,
  created_at: "2026-12-20T08:00:00+00:00",
};

beforeEach(() => rpc.mockReset());
afterEach(() => vi.unstubAllGlobals());

describe("the calendars of a real account", () => {
  it("lists them from my_booking_calendars, field by field", async () => {
    answer([ROW, { ...ROW, id: null }, "nonsense"]);
    expect(await realClient.calendars()).toEqual([
      {
        id: ID,
        label: "Privat",
        host: "calendar.google.com",
        state: "stale",
        stale: true,
        lastReadAt: "2026-12-22T09:15:00.000Z",
        lastOkAt: "2026-12-22T08:00:00.000Z",
        lastError: "timeout",
        events: 7,
        createdAt: "2026-12-20T08:00:00.000Z",
      },
    ]);
    expect(rpc).toHaveBeenCalledWith("my_booking_calendars", undefined);
  });

  it("adds one with booking_calendar_add and removes it with booking_calendar_remove", async () => {
    answer({ id: ID, label: "Google", host: "calendar.google.com" });
    expect(await realClient.addCalendar("webcal://calendar.google.com/x.ics", null)).toEqual({
      id: ID,
      label: "Google",
      host: "calendar.google.com",
    });
    expect(rpc).toHaveBeenLastCalledWith("booking_calendar_add", {
      url: "webcal://calendar.google.com/x.ics",
      label: null,
    });
    answer(null);
    await realClient.removeCalendar(ID);
    expect(rpc).toHaveBeenLastCalledWith("booking_calendar_remove", { connection: ID });
  });

  it("words the database's refusals with their detail", async () => {
    for (const [code, detail] of [
      ["invalid", "url"],
      ["invalid", "label"],
      ["conflict", "duplicate"],
      ["limit", "calendars"],
      ["limit", "calendar_adds"],
      ["agreement", "dpa"],
      ["agreement", "health"],
    ] as const) {
      refuse({ code: "P0001", message: `linkyo:${code}`, details: detail });
      expect(await refusal(realClient.addCalendar("https://example.org/x.ics", null))).toEqual([
        code,
        detail,
      ]);
    }
    refuse({ code: "P0001", message: "linkyo:notFound" });
    expect(await refusal(realClient.removeCalendar(ID))).toEqual(["notFound", null]);
  });

  it("says that calendars are not there yet while the database lacks them", async () => {
    refuse({ code: "PGRST202", message: "Could not find the function public.my_booking_calendars" });
    expect(await refusal(realClient.calendars())).toEqual(["unavailable", null]);
  });

  it("reads the week's busy times from my_booking_busy", async () => {
    answer([
      { start_at: "2026-12-22T09:00:00+00:00", end_at: "2026-12-22T10:00:00+00:00", all_day: false },
      { start_at: null },
    ]);
    expect(await realClient.busy("2026-12-21T00:00:00.000Z", "2026-12-28T00:00:00.000Z")).toEqual([
      { start: "2026-12-22T09:00:00.000Z", end: "2026-12-22T10:00:00.000Z", allDay: false },
    ]);
    expect(rpc).toHaveBeenCalledWith("my_booking_busy", {
      from_at: "2026-12-21T00:00:00.000Z",
      to_at: "2026-12-28T00:00:00.000Z",
    });
  });

  it("ends the feed with booking_feed_stop and saves the all-day choice as busy_all_day", async () => {
    answer(null);
    await realClient.stopFeed();
    expect(rpc).toHaveBeenCalledWith("booking_feed_stop", undefined);
    expect(settingsPatch({ busyAllDay: false, busyStale: "closed", feedIncludesNames: true })).toEqual({
      busy_all_day: false,
      busy_stale: "closed",
      feed_includes_names: true,
    });
  });
});

describe("the page's copy in the cache after a save (ADR 0110 §7)", () => {
  const send = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  const DAY = "2027-01-05";
  beforeEach(() => {
    send.mockReset();
    send.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ ok: true }))));
    vi.stubGlobal("fetch", send);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["the weekly hours", () => realClient.saveHours([{ weekday: 1, start: 540, end: 1020 }], 3)],
    ["a day with other hours", () => realClient.saveOverride(DAY, [{ start: 600, end: 720 }], 3)],
    ["a day off", () => realClient.saveTimeOff({ fromDay: DAY, toDay: DAY }, "", 3)],
    ["a day off taken back", () => realClient.deleteTimeOff(ID, 3)],
    ["an opened holiday", () => realClient.saveHolidayOverride(DAY, true, 3)],
    ["the places", () => realClient.savePlaces([], 3)],
    ["the owner's yes", () => realClient.saveSettings({ hoursAreOpening: true }, 3)],
    ["the state", () => realClient.saveSettings({ holidayRegion: "DE-BY" }, 3)],
    ["the time zone", () => realClient.saveSettings({ timeZone: "Europe/Vienna" }, 3)],
  ])("is dropped with %s, so nobody reads the old opening hours", async (_what, save) => {
    answer({ id: ID, revision: 4, ids: [] });
    await save();
    await settled();
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]?.[0]).toBe("/api/account/revalidate");
    expect(JSON.parse(send.mock.calls[0]?.[1]?.body as string)).toEqual({ previous: "" });
  });

  it("stays after a refused save and after a setting the opening hours do not read", async () => {
    refuse({ code: "P0001", message: "linkyo:conflict" });
    expect(await refusal(realClient.saveHours([], 3))).toEqual(["conflict", null]);
    answer({ revision: 4 });
    await realClient.saveSettings({ dailyCap: 4 }, 3);
    await settled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("accepting the contract", () => {
  it("answers `conflict` when a newer version came since the page was read, so the new one is loaded and asked for", async () => {
    refuse({ code: "P0001", message: "linkyo:invalid", details: "version" });
    expect(await refusal(realClient.acceptDpa("2026-12-25"))).toEqual(["conflict", "version"]);
    expect(rpc).toHaveBeenLastCalledWith("booking_dpa_accept", { accepted_version: "2026-12-25" });
  });

  it("leaves every other refusal what it is", async () => {
    refuse({ code: "P0001", message: "linkyo:invalid" });
    expect(await refusal(realClient.acceptDpa("2026-12-25"))).toEqual(["invalid", null]);
    refuse({ code: "P0001", message: "linkyo:forbidden" });
    expect(await refusal(realClient.acceptDpa("2026-12-25"))).toEqual(["forbidden", null]);
    answer({ version: "2026-12-25" });
    expect(await refusal(realClient.acceptDpa("2026-12-25"))).toBeNull();
  });
});

describe("reading a calendar now", () => {
  const route = (status: number, body: unknown) => {
    const call = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(new Response(JSON.stringify(body), { status })),
    );
    vi.stubGlobal("fetch", call);
    return call;
  };

  it("asks the owner route for one calendar", async () => {
    const call = route(200, { ok: true });
    expect(await realClient.readCalendar(ID)).toBe("read");
    expect(call.mock.calls[0]?.[0]).toBe("/api/bookings/owner");
    expect(JSON.parse(call.mock.calls[0]?.[1]?.body as string)).toEqual({
      action: "calendarRead",
      connection: ID,
    });
  });

  it("tells a read less than a minute ago from the route's own brake and from a calendar that is gone", async () => {
    route(429, { ok: false, error: "tooSoon" });
    expect(await realClient.readCalendar(ID)).toBe("tooSoon");
    route(429, { ok: false, error: "rateLimited" });
    expect(await refusal(realClient.readCalendar(ID))).toEqual(["limit", null]);
    route(404, { ok: false, error: "notFound" });
    expect(await refusal(realClient.readCalendar(ID))).toEqual(["notFound", null]);
  });
});

describe("a refusal that names nobody's mistake", () => {
  const route = (status: number, body: BodyInit) => vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(body, { status }))));
  const cancel = () => refusal(realClient.cancel(ID, null));
  afterEach(() => {
    session.token = "token";
  });

  it("asks to sign in again only when the session is gone: no token, or a 401", async () => {
    session.token = null;
    expect(await cancel()).toEqual(["signedOut", null]);
    session.token = "token";
    route(401, JSON.stringify({ ok: false, error: "unauthorized" }));
    expect(await cancel()).toEqual(["signedOut", null]);
  });

  it("does not for a suspended account or a blocked address (403), where signing in changes nothing", async () => {
    route(403, JSON.stringify({ ok: false, error: "forbidden" }));
    expect(await cancel()).toEqual(["forbidden", null]);
    // A firewall's page in front of the route.
    route(403, "<html>");
    expect(await cancel()).toEqual(["forbidden", null]);
    refuse({ code: "P0001", message: "linkyo:forbidden" });
    expect(await refusal(realClient.removeCalendar(ID))).toEqual(["forbidden", null]);
  });
});

describe("the rows", () => {
  it("read an unknown state, error or count as missing, never guessed", () => {
    expect(
      readCalendarRow({
        ...ROW,
        state: "odd",
        last_error: "odd",
        events: "7",
        label: null,
        last_ok_at: "soon",
      }),
    ).toMatchObject({
      state: "new",
      lastError: null,
      events: null,
      label: "calendar.google.com",
      lastOkAt: null,
    });
    expect(readCalendarRow({ ...ROW, created_at: null })).toBeNull();
    expect(
      readBusySpan({ start_at: "2026-12-22T09:00:00Z", end_at: "2026-12-23T09:00:00Z", all_day: true })
        ?.allDay,
    ).toBe(true);
    expect(readBusySpan(null)).toBeNull();
  });

  it("read the settings' all-day choice (on by default) and since when the feed runs", () => {
    expect(readSettings({})).toMatchObject({ busyAllDay: true, feedSince: null });
    expect(readSettings(null)).toMatchObject({ busyAllDay: true, feedSince: null });
    expect(
      readSettings({ busy_all_day: false, feed: true, feed_rotated_at: "2026-12-22T09:00:00+00:00" }),
    ).toMatchObject({ busyAllDay: false, feed: true, feedSince: "2026-12-22T09:00:00.000Z" });
  });
});

describe("an own entry without the contract or the health answer (ADR 0110 §17)", () => {
  it("is refused by the route with which of the two is missing", async () => {
    for (const reason of ["dpa", "health"]) {
      vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: false, error: "agreement", reason }), { status: 409 }))));
      expect(await refusal(realClient.add({ optionId: ID, startsAt: "2027-01-05T09:00:00.000Z", name: "Lea", override: false, key: ID }))).toEqual(["agreement", reason]);
    }
  });
});

describe("a row of the export (Art. 15 and 20)", () => {
  const EXPORTED = {
    reference: "LY-K7M2QX", status: "confirmed", source: "visitor", starts_at: "2026-12-24T09:00:00+00:00", ends_at: "2026-12-24T10:00:00+00:00", minutes: 60,
    service_title: "Beratung", price_mode: "fixed", price_cents: 9000, currency: "EUR", place_kind: "studio", place_label: "Studio", visitor_name: "Lea Brandt",
    created_at: "2026-12-19T09:00:00+00:00",
  };

  it("carries the language, the zone, the history and the e-mails", () => {
    expect(
      readExportRow({
        ...EXPORTED,
        visitor_locale: "ar",
        visitor_time_zone: "Asia/Dubai",
        events: [{ at: "2026-12-19T09:00:00+00:00", actor: "visitor", action: "created", old_starts_at: null, new_starts_at: "2026-12-24T09:00:00+00:00" }, { at: null }],
        mails: [{ id: ID, kind: "confirmation", recipient: "visitor", state: "sent", delivery: "delivered", sent_at: "2026-12-19T09:00:05+00:00", created_at: "2026-12-19T09:00:00+00:00" }, null],
      }),
    ).toMatchObject({
      visitorLocale: "ar",
      visitorTimeZone: "Asia/Dubai",
      events: [{ at: "2026-12-19T09:00:00.000Z", actor: "visitor", action: "created", oldStartsAt: null, newStartsAt: "2026-12-24T09:00:00.000Z" }],
      mails: [{ id: ID, kind: "confirmation", state: "sent", delivery: "delivered", sentAt: "2026-12-19T09:00:05.000Z" }],
    });
  });

  it("is read without them from a database that does not send them yet", () => {
    expect(readExportRow(EXPORTED)).toMatchObject({ reference: "LY-K7M2QX", visitorName: "Lea Brandt", visitorLocale: null, visitorTimeZone: null, events: [], mails: [] });
  });
});

describe("the bookings of a period (Stats)", () => {
  const DAY = { day: "2026-12-22", booked: 3, requested: 1, confirmed: 2, cancelled: 1, declined: 0, no_show: 1, completed: 1, added: 4 };

  it("reads my_booking_stats for the days on screen, only the four counts the panel shows", async () => {
    answer([DAY, { ...DAY, day: "2026-12-23", booked: 0, declined: 2 }]);
    expect(await realClient.stats("2026-12-01", "2026-12-23")).toEqual([
      { day: "2026-12-22", booked: 3, confirmed: 2, cancelled: 1, declined: 0 },
      { day: "2026-12-23", booked: 0, confirmed: 2, cancelled: 1, declined: 2 },
    ]);
    expect(rpc).toHaveBeenLastCalledWith("my_booking_stats", { from_day: "2026-12-01", to_day: "2026-12-23" });
  });

  it("has no day where the database has none, and drops a row without one", async () => {
    answer([]);
    expect(await realClient.stats("2026-12-01", "2026-12-23")).toEqual([]);
    answer(null);
    expect(await realClient.stats("2026-12-01", "2026-12-23")).toEqual([]);
    for (const row of [null, "2026-12-22", { ...DAY, day: null }, { ...DAY, day: "22.12.2026" }]) expect(readDayStats(row)).toBeNull();
  });

  it("reads a missing count as 0", () => {
    expect(readDayStats({ day: "2026-12-22", booked: "3" })).toEqual({ day: "2026-12-22", booked: 0, confirmed: 0, cancelled: 0, declined: 0 });
  });

  it("words the refusal of more than a year as invalid, and a database without it as unavailable", async () => {
    refuse({ code: "P0001", message: "linkyo:range" });
    expect(await refusal(realClient.stats("2025-01-01", "2026-12-23"))).toEqual(["invalid", null]);
    refuse({ code: "PGRST202" });
    expect(await refusal(realClient.stats("2026-12-01", "2026-12-23"))).toEqual(["unavailable", null]);
  });
});

describe("the right to withdraw (ADR 0143)", () => {
  const WITHDRAWAL = {
    id: ID, receivedAt: "2027-05-07T03:00:00+00:00", name: "Yusuf Kaya", contract: "Beratung am 7. Mai", email: "yusuf@example.com", reference: "LY-K7M2QX", bookingId: null,
    serviceTitle: "Beratung", startsAt: "2027-05-07T09:00:00+00:00", sure: true, outcome: "already", right: "standard", refundBy: "2027-05-21", doneAt: null,
  };

  it("reads the declarations from my_booking_withdrawals, an unknown outcome as one that matches no booking", async () => {
    answer([WITHDRAWAL, { ...WITHDRAWAL, right: "soon", outcome: "soon", sure: false, startsAt: null }, { ...WITHDRAWAL, id: null }, { ...WITHDRAWAL, refundBy: "soon" }]);
    const [first, second, ...rest] = await realClient.withdrawals();
    expect(rpc).toHaveBeenCalledWith("my_booking_withdrawals", undefined);
    expect(first).toEqual({ ...WITHDRAWAL, receivedAt: "2027-05-07T03:00:00.000Z", startsAt: "2027-05-07T09:00:00.000Z" });
    expect(second).toMatchObject({ outcome: "unmatched", right: null, sure: false, startsAt: null });
    expect(rest).toEqual([]);
  });

  it("marks one as done, and open again, with booking_withdrawal_done", async () => {
    answer({ id: ID, doneAt: "2027-05-08T08:00:00+00:00" });
    await realClient.withdrawalDone(ID, true);
    expect(rpc).toHaveBeenLastCalledWith("booking_withdrawal_done", { withdrawal: ID, done: true });
    refuse({ code: "P0001", message: "linkyo:notFound" });
    expect(await refusal(realClient.withdrawalDone(ID, false))).toEqual(["notFound", null]);
  });

  it("has none of either on a database that does not know them, and passes every other failure on", async () => {
    const missing = { code: "PGRST202", message: "Could not find the function public.my_booking_withdrawals" };
    refuse(missing);
    expect(await realClient.withdrawals()).toEqual([]);
    refuse(missing);
    expect(await realClient.agreements()).toEqual([]);
    refuse({ code: "P0001", message: "linkyo:forbidden" });
    expect(await refusal(realClient.agreements())).toEqual(["forbidden", null]);
  });

  it("brings what was agreed with the booking it belongs to", async () => {
    const row = {
      id: ID, reference: "LY-K7M2QX", status: "confirmed", source: "visitor", starts_at: "2027-05-20T08:00:00+00:00", ends_at: "2027-05-20T09:00:00+00:00", minutes: 60, service_title: "Beratung", place_kind: "studio",
      place_label: "Studio", price_mode: "fixed", price_cents: 9000, currency: "EUR", visitor_name: "Lea Brandt", flagged: false, created_at: "2027-05-10T07:20:00+00:00",
    };
    rpc.mockImplementation((name) =>
      Promise.resolve({
        data: name === "my_booking" ? row : name === "my_booking_agreements" ? [{ id: "a1", bookingId: ID, reference: "LY-K7M2QX", startsAt: row.starts_at, agreedAt: row.created_at, withdrawal: "leisure", priceCents: 9000 }] : [],
        error: null,
      }),
    );
    expect(await realClient.detail(ID)).toMatchObject({ reference: "LY-K7M2QX", agreement: { withdrawal: "leisure", withdrawUntil: null, earlyAt: null, priceCents: 9000 } });
    expect(rpc).toHaveBeenCalledWith("my_booking_agreements", { booking: ID });
    rpc.mockImplementation((name) => Promise.resolve({ data: name === "my_booking" ? row : [], error: null }));
    expect((await realClient.detail(ID))?.agreement).toBeNull();
  });

  it("reads why paid services wait while the free ones are open, and nothing it does not know", () => {
    const paid = (value: unknown) => readState({ reasons: ["stopped", "phone", "soon"], paid: value }) ?? expect.fail("no state");
    expect(paid({ open: false, reason: "phone" })).toMatchObject({ reasons: ["stopped", "phone"], paid: { open: false, reason: "phone" } });
    expect(paid({ open: true, reason: null }).paid).toEqual({ open: true, reason: null });
    expect(paid(undefined).paid).toEqual({ open: false, reason: null });
    expect(paid({ open: false, reason: "soon" }).paid.reason).toBeNull();
  });

  it("saves the choice with each service, and refuses a price that is not fixed by its name", async () => {
    const service = { id: ID, title: "Beratung", description: "", currency: "EUR" as const, bufferBefore: 0, bufferAfter: 0, minNoticeMinutes: null, maxDaysAhead: null, approval: null, active: true, withdrawal: "leisure" as const, options: [{ id: ID, minutes: 60, placeId: ID, priceMode: "fixed" as const, priceCents: 9000 }] };
    refuse({ code: "P0001", message: "linkyo:invalid", details: "price" });
    expect(await refusal(realClient.saveServices([service], 3))).toEqual(["invalid", "price"]);
    expect(rpc).toHaveBeenLastCalledWith("booking_services_save", { services: [expect.objectContaining({ withdrawal: "leisure", options: [expect.objectContaining({ price_mode: "fixed", price_cents: 9000 })] })], expected_revision: 3 });
  });

  it("knows the refusal of a move that would change what was agreed", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ ok: false, error: "agreed" }, { status: 409 })));
    expect(await refusal(realClient.move({ booking: ID, startsAt: "2027-05-20T08:00:00.000Z", optionId: ID, key: ID, override: false }))).toEqual(["agreed", null]);
  });
});
