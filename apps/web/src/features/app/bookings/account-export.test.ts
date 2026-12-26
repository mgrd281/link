import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AVV_NEWEST } from "@/features/legal/avv-versions";

import { accountBookings, type AccountBookings } from "./account-export";
import { createDemoClient, startEmptyDemo, type DemoSite } from "./demo-client";
import { realClient } from "./real-client";
import type { BookingsClient } from "./types";

/*
 * Buchungen in "Meine Daten exportieren" (ADR 0110 §17, Export): what the file carries, the same in the demo and with a
 * real account, only of the account itself, and never a calendar's address. Which rows the owner's functions answer is
 * proven in supabase/tests/bookings*.test.sql, the file of a real account in e2e/bookings-dashboard-real-app.spec.ts.
 */

const ID = "0f4c5a3e-1111-4222-8333-444455556666";
const OTHER = "7e1d2c3b-aaaa-4bbb-8ccc-ddddeeeeffff";
const AT = "2027-05-10T07:20:00.000Z";
const SECRET = "https://calendar.google.com/calendar/ical/mila/private-a1b2c3/basic.ics";

const held = vi.hoisted((): { client: BookingsClient | null } => ({ client: null }));
vi.mock("./client", () => ({ loadBookingsClient: () => Promise.resolve(held.client) }));

type Row = Record<string, unknown>;
interface Failure {
  code: string;
  message?: string;
}

/**
 * A stand-in for the database's API: tables with rows of several accounts, of which `eq` keeps the ones it matches, at most
 * 1000 an answer, and the functions' answers. A table or function that is not there answers as PostgREST does.
 */
const db = vi.hoisted(() => {
  const MAX_ROWS = 1000;
  const state = {
    account: null as string | null,
    tables: {} as Record<string, Record<string, unknown>[] | { code: string; message?: string }>,
    functions: {} as Record<string, unknown>,
    failing: {} as Record<string, { code: string; message?: string }>,
    asked: [] as { table: string; filters: [string, unknown][]; order: string[] }[],
    called: [] as { name: string; args: Record<string, unknown> | undefined }[],
  };
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    const order: string[] = [];
    let columns: string[] = [];
    let range: [number, number] = [0, MAX_ROWS - 1];
    const read = () => {
      const rows = state.tables[table];
      if (rows === undefined) return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${table}' in the schema cache` } };
      if (!Array.isArray(rows)) return { data: null, error: rows };
      const kept = rows.filter((row) => filters.every(([column, value]) => row[column] === value)).slice(range[0], Math.min(range[1] + 1, range[0] + MAX_ROWS));
      return { data: kept.map((row) => Object.fromEntries(columns.map((column) => [column, row[column] ?? null]))), error: null };
    };
    const query = {
      select: (list: string) => ((columns = list.split(",").map((column) => column.trim())), query),
      eq: (column: string, value: unknown) => (filters.push([column, value]), query),
      order: (column: string) => (order.push(column), query),
      range: (first: number, last: number) => ((range = [first, last]), query),
      then: (done: (answer: unknown) => unknown, failed?: (error: unknown) => unknown) => {
        state.asked.push({ table, filters, order });
        return Promise.resolve(read()).then(done, failed);
      },
    };
    return query;
  };
  const rpc = (name: string, args?: Record<string, unknown>) => {
    state.called.push({ name, args });
    if (state.failing[name]) return Promise.resolve({ data: null, error: state.failing[name] });
    if (!(name in state.functions)) return Promise.resolve({ data: null, error: { code: "PGRST202", message: `Could not find the function public.${name}` } });
    const answer = state.functions[name];
    return Promise.resolve({ data: typeof answer === "function" ? (answer as (args: unknown) => unknown)(args) : answer, error: null });
  };
  const auth = { getSession: () => Promise.resolve({ data: { session: state.account ? { user: { id: state.account }, access_token: "token" } : null } }) };
  return { state, client: { from, rpc, auth } };
});
vi.mock("@/lib/supabase/browser", () => ({ loadBrowserSupabase: () => Promise.resolve(db.client) }));

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return { get length() { return items.size; }, clear: () => items.clear(), getItem: (key) => items.get(key) ?? null, key: (index) => [...items.keys()][index] ?? null, removeItem: (key) => items.delete(key), setItem: (key, value) => items.set(key, value) };
}

const demoSite: DemoSite = { legalMissing: false, paused: false, notice: { name: "Mila Aurel", address: "Weg 1, 10115 Berlin", phone: "+49 30 1234567", email: "mila@example.com" } };
function demo({ empty = false }: { empty?: boolean } = {}): BookingsClient {
  const storage = memoryStorage();
  if (empty) startEmptyDemo("a", "de", storage);
  return createDemoClient({ account: "a", locale: "de", storage, clock: () => Date.now(), site: () => demoSite });
}

const own = (row: Row, profile = ID): Row => ({ profile_id: profile, ...row });
/** An account with one of everything, and rows of somebody else beside it, which a role of the team may read one day. */
function realAccount() {
  db.state.account = ID;
  db.state.tables = {
    booking_settings: [own({ health_answered_at: "2027-01-03T08:00:00+00:00" }), own({ health_answered_at: "2027-01-04T08:00:00+00:00" }, OTHER)],
    booking_dpa_acceptances: [
      own({ id: 1, version: "2026-12-20", accepted_at: "2027-01-02T08:00:00+00:00", name: "Mila Aurel", address: "Weg 1, 10115 Berlin" }),
      own({ id: 2, version: "2026-12-20", accepted_at: "2027-01-02T08:00:00+00:00", name: "Fremder Name", address: "Fremde Straße 9" }, OTHER),
      own({ id: 3, version: "2027-02-01", accepted_at: "2027-02-02T08:00:00+00:00", name: null, address: null }),
    ],
    booking_places: [own({ id: "p1", kind: "studio", label: "Studio", detail: "Weg 1, 10115 Berlin", travel_before: 0, travel_after: 0, approval: null, position: 0 }), own({ id: "p9", kind: "phone", label: "Fremder Ort" }, OTHER)],
    booking_services: [own({ id: "s1", title: "Beratung", description: "", currency: "EUR", buffer_before: 0, buffer_after: 15, min_notice_minutes: null, max_days_ahead: null, approval: null, active: true, withdrawal: "leisure", position: 0 })],
    booking_service_options: [own({ id: "o1", service_id: "s1", minutes: 60, place_id: "p1", price_mode: "fixed", price_cents: 9000, position: 0 })],
    booking_hours: [own({ weekday: 1, start_minute: 540, end_minute: 1020 })],
    booking_day_overrides: [own({ day: "2027-06-01", start_minute: 600, end_minute: 720 })],
    booking_time_off: [own({ id: "t1", days: "[2027-07-01,2027-07-08)", span: null, label: "Urlaub", created_at: AT }), own({ id: "t9", days: "[2027-07-01,2027-07-02)", span: null, label: "Fremder Urlaub", created_at: AT }, OTHER)],
    booking_holiday_overrides: [own({ day: "2027-10-03", open: true })],
  };
  db.state.functions = {
    my_bookings_state: {
      settings: { enabled: true, time_zone: "Europe/Berlin", approval: "auto", retention_days: 90, health_answer: "no", feed: true, feed_rotated_at: "2027-02-01T08:00:00+00:00", policy: "Bitte pünktlich.", revision: 7 },
      notifyEmail: { address: "termine@example.com", verified: true, codePending: false },
    },
    my_booking_export: [
      {
        reference: "LY-K7M2QX", status: "confirmed", source: "visitor", starts_at: "2027-05-20T08:00:00+00:00", ends_at: "2027-05-20T09:00:00+00:00", minutes: 60, service_title: "Beratung", price_mode: "fixed",
        price_cents: 9000, currency: "EUR", place_kind: "studio", place_label: "Studio", visitor_name: "Lea Brandt", visitor_email: "lea@example.com", visitor_phone: null, visitor_address: null, visitor_note: null,
        cancel_reason: null, created_at: AT, confirmed_at: AT, cancelled_at: null, visitor_locale: "de", visitor_time_zone: "Europe/Berlin",
        events: [{ at: AT, actor: "visitor", action: "created", old_starts_at: null, new_starts_at: "2027-05-20T08:00:00+00:00" }],
        mails: [{ id: "m1", kind: "reminder", recipient: "visitor", state: "failed", delivery: null, attempts: 4, last_error: "http_500", permanent: true, sequence: 0, nth: 2, due_at: AT, expires_at: AT, sent_at: null, finished_at: AT, created_at: AT }],
      },
    ],
    my_booking_agreements: [
      {
        id: "a1", bookingId: "b1", reference: "LY-K7M2QX", username: "mila", serviceTitle: "Beratung", serviceDescription: "Eine Stunde zu deinem Vorhaben.", place: "Studio", minutes: 60, priceCents: 9000, currency: "EUR", startsAt: "2027-05-20T08:00:00+00:00", withdrawal: "standard",
        trader: { name: "Mila Aurel", address: "Weg 1, 10115 Berlin", phone: "+49 30 1234567", email: "mila@example.com" }, terms: { policy: "Bitte pünktlich.", paymentNote: "Bar", cancelUntilMinutes: 1440 }, noticeVersion: "2026-06-19",
        earlyText: "Ich verlange …", earlyAt: AT, locale: "de", visitorName: "Lea Brandt", visitorEmail: "lea@example.com", agreedAt: AT, contractAt: AT, withdrawUntil: "2027-05-24T22:00:00+00:00", withdrawnAt: null,
      },
    ],
    my_booking_withdrawals: [
      { id: "w1", receivedAt: AT, name: "Lea Brandt", contract: "LY-K7M2QX", email: "lea@example.com", reference: "LY-K7M2QX", bookingId: "b1", serviceTitle: "Beratung", startsAt: "2027-05-20T08:00:00+00:00", sure: true, outcome: "cancelled", right: "standard", refundBy: "2027-05-24", doneAt: null },
    ],
    my_booking_calendars: [{ id: "c1", label: "Privat", host: "calendar.google.com", state: "ok", stale: false, last_read_at: AT, last_ok_at: AT, last_error: null, events: 2, created_at: "2027-03-01T08:00:00+00:00" }],
    // As the function: what touches the range, so a time across two ranges comes twice.
    my_booking_busy: ({ from_at, to_at }: { from_at: string; to_at: string }) =>
      [{ start_at: "2027-05-11T08:00:00+00:00", end_at: "2027-05-11T09:00:00+00:00", all_day: false }, { start_at: "2027-05-30T22:00:00+00:00", end_at: "2027-08-30T22:00:00+00:00", all_day: true }].filter((span) => span.end_at > from_at && span.start_at < to_at),
  };
}

/** Every path of a value ("bookings[].mails[].id"), so two files can be compared by their shape. */
function paths(value: unknown, at = ""): string[] {
  if (Array.isArray(value)) return [...new Set([`${at}[]`, ...value.flatMap((entry) => paths(entry, `${at}[]`))])];
  if (typeof value !== "object" || value === null) return [at];
  return Object.entries(value).flatMap(([key, entry]) => paths(entry, at ? `${at}.${key}` : key));
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse(AT) });
  held.client = null;
  Object.assign(db.state, { account: null, tables: {}, functions: {}, failing: {}, asked: [], called: [] });
});
afterEach(() => vi.useRealTimers());

const exportWith = (client: BookingsClient): Promise<AccountBookings> => {
  held.client = client;
  return accountBookings("de");
};

describe("the bookings of a real account's export", () => {
  it("carries what the account stored and agreed to, its bookings, its blocked times and its calendars", async () => {
    realAccount();
    const file = await exportWith(realClient);
    expect(file.settings).toMatchObject({ enabled: true, retentionDays: 90, policy: "Bitte pünktlich.", healthAnswer: "no", healthAnsweredAt: "2027-01-03T08:00:00.000Z", feed: true, feedSince: "2027-02-01T08:00:00.000Z", notifyEmail: { address: "termine@example.com", verified: true } });
    expect(file.settings).not.toHaveProperty("revision");
    expect(file.acceptances).toEqual([
      { version: "2026-12-20", acceptedAt: "2027-01-02T08:00:00.000Z", name: "Mila Aurel", address: "Weg 1, 10115 Berlin" },
      { version: "2027-02-01", acceptedAt: "2027-02-02T08:00:00.000Z", name: null, address: null },
    ]);
    expect(file.places.map((place) => place.label)).toEqual(["Studio"]);
    expect(file.services).toMatchObject([{ title: "Beratung", bufferAfter: 15, options: [{ minutes: 60, placeId: "p1", priceCents: 9000 }] }]);
    expect(file.hours).toEqual([{ weekday: 1, start: 540, end: 1020 }]);
    expect(file.otherHours).toEqual([{ day: "2027-06-01", start: 600, end: 720 }]);
    expect(file.timeOff).toEqual([{ id: "t1", label: "Urlaub", fromDay: "2027-07-01", toDay: "2027-07-07" }]);
    expect(file.holidays).toEqual([{ day: "2027-10-03", open: true }]);
    expect(file.bookings).toHaveLength(1);
    expect(file.bookings[0]).toMatchObject({ reference: "LY-K7M2QX", visitorName: "Lea Brandt", visitorTimeZone: "Europe/Berlin", events: [{ action: "created" }] });
    expect(file.services[0]?.withdrawal).toBe("leisure");
    expect(file.bookingAgreements).toMatchObject([{ reference: "LY-K7M2QX", priceCents: 9000, trader: { phone: "+49 30 1234567" }, earlyText: "Ich verlange …", withdrawUntil: "2027-05-24T22:00:00.000Z" }]);
    expect(file.bookingWithdrawals).toMatchObject([{ name: "Lea Brandt", contract: "LY-K7M2QX", outcome: "cancelled", refundBy: "2027-05-24", doneAt: null }]);
    // Every field of the e-mail's row, more than the dashboard shows.
    expect(file.bookings[0]?.mails).toEqual([
      { id: "m1", kind: "reminder", recipient: "visitor", state: "failed", delivery: null, sequence: 0, createdAt: AT, expiresAt: AT, dueAt: AT, sentAt: null, attempts: 4, lastError: "http_500", permanent: true, nth: 2, finishedAt: AT },
    ]);
  });

  it("asks every table only for the account's own rows, though Row Level Security may let a team role read others'", async () => {
    realAccount();
    const text = JSON.stringify(await exportWith(realClient));
    expect(db.state.asked.length).toBeGreaterThanOrEqual(9);
    for (const { table, filters } of db.state.asked) expect(filters, table).toEqual([["profile_id", ID]]);
    expect(text).not.toMatch(/Fremde/);
  });

  it("says that a calendar is connected, by its label and dates, and gives the busy times read from it once each", async () => {
    realAccount();
    const file = await exportWith(realClient);
    expect(file.calendars).toEqual([{ label: "Privat", createdAt: "2027-03-01T08:00:00.000Z", lastReadAt: AT, lastOkAt: AT }]);
    expect(file.busyTimes).toEqual([
      { start: "2027-05-11T08:00:00.000Z", end: "2027-05-11T09:00:00.000Z", allDay: false },
      { start: "2027-05-30T22:00:00.000Z", end: "2027-08-30T22:00:00.000Z", allDay: true },
    ]);
    const asked = db.state.called.filter((call) => call.name === "my_booking_busy").map((call) => call.args as { from_at: string; to_at: string });
    const DAY = 86_400_000;
    // From before the oldest copy the purge leaves to after the last day that can be booked, 31 days at most each time.
    expect(Date.parse(asked[0]?.from_at ?? "")).toBeLessThanOrEqual(Date.parse(AT) - 3 * DAY);
    expect(Date.parse(asked.at(-1)?.to_at ?? "")).toBeGreaterThanOrEqual(Date.parse(AT) + (365 + 1 + 8) * DAY);
    for (const [index, call] of asked.entries()) {
      expect(Date.parse(call.to_at) - Date.parse(call.from_at)).toBeLessThanOrEqual(31 * DAY);
      if (index > 0) expect(call.from_at).toBe(asked[index - 1]?.to_at);
    }
  });

  it("asks for no busy times without a calendar", async () => {
    realAccount();
    db.state.functions.my_booking_calendars = [];
    expect(await exportWith(realClient)).toMatchObject({ calendars: [], busyTimes: [] });
    expect(db.state.called.some((call) => call.name === "my_booking_busy")).toBe(false);
  });

  it("reads a range again in halves when its answer was cut off at the 1000 rows one answer has", async () => {
    realAccount();
    // A meeting every ten minutes for ten days.
    const spans = Array.from({ length: 1440 }, (_, index) => ({ start_at: new Date(Date.parse(AT) + index * 600_000).toISOString(), end_at: new Date(Date.parse(AT) + index * 600_000 + 300_000).toISOString(), all_day: false }));
    db.state.functions.my_booking_busy = ({ from_at, to_at }: { from_at: string; to_at: string }) => spans.filter((span) => span.end_at > from_at && span.start_at < to_at).slice(0, 1000);
    expect((await exportWith(realClient)).busyTimes).toHaveLength(1440);
  });

  it("reads a list longer than one answer to its end, in an order without ties", async () => {
    realAccount();
    db.state.tables.booking_time_off = Array.from({ length: 2345 }, (_, index) => own({ id: `t${String(index)}`, days: "[2027-07-01,2027-07-02)", span: null, label: null, created_at: AT }));
    const file = await exportWith(realClient);
    expect(new Set(file.timeOff.map((entry) => entry.id)).size).toBe(2345);
    expect(db.state.asked.filter((ask) => ask.table === "booking_time_off").map((ask) => ask.order)).toEqual(Array(3).fill(["created_at", "id"]));
  });

  it("has no settings for an account that never opened Buchungen, not the defaults", async () => {
    db.state.account = ID;
    db.state.tables = Object.fromEntries(["booking_settings", "booking_dpa_acceptances", "booking_places", "booking_services", "booking_service_options", "booking_hours", "booking_day_overrides", "booking_time_off", "booking_holiday_overrides"].map((table) => [table, []]));
    db.state.functions = { my_bookings_state: { settings: null, notifyEmail: { address: null, verified: false } }, my_booking_export: [], my_booking_calendars: [] };
    expect(await exportWith(realClient)).toEqual({ settings: null, acceptances: [], places: [], services: [], hours: [], otherHours: [], timeOff: [], holidays: [], calendars: [], busyTimes: [], bookings: [], bookingAgreements: [], bookingWithdrawals: [] });
  });

  it("goes through on a database without the newest table, and on one without any of bookings", async () => {
    realAccount();
    delete db.state.tables.booking_dpa_acceptances;
    delete db.state.functions.my_booking_calendars;
    delete db.state.functions.my_booking_agreements;
    delete db.state.functions.my_booking_withdrawals;
    const older = await exportWith(realClient);
    expect(older).toMatchObject({ acceptances: [], calendars: [], bookingAgreements: [], bookingWithdrawals: [], settings: { healthAnsweredAt: "2027-01-03T08:00:00.000Z" } });
    expect(older.bookings).toHaveLength(1);
    db.state.tables = {};
    db.state.functions = {};
    expect(await exportWith(realClient)).toMatchObject({ settings: null, acceptances: [], services: [], timeOff: [], calendars: [], bookings: [] });
  });

  it("still gives a suspended account, whose dashboard was open, what it can read", async () => {
    realAccount();
    const refused: Failure = { code: "P0001", message: "linkyo:forbidden" };
    db.state.failing = { my_bookings_state: refused, my_booking_export: refused, my_booking_calendars: refused, my_booking_agreements: refused, my_booking_withdrawals: refused };
    expect(await exportWith(realClient)).toMatchObject({ settings: null, services: [{ title: "Beratung" }], acceptances: [{ name: "Mila Aurel" }, {}], bookings: [], calendars: [] });
  });

  it("fails as a whole when something cannot be read: no file looks complete that is not", async () => {
    const lost: Failure = { code: "", message: "TypeError: Failed to fetch" };
    realAccount();
    db.state.failing.my_booking_export = lost;
    await expect(exportWith(realClient)).rejects.toThrow("bookings: failed");
    db.state.failing = {};
    db.state.tables.booking_dpa_acceptances = lost;
    await expect(exportWith(realClient)).rejects.toThrow("bookings: failed");
  });
});

describe("the bookings of a demo account's export", () => {
  it("has the shape of a real one", async () => {
    realAccount();
    const real = await exportWith(realClient);
    const client = demo();
    await client.readCalendar((await client.addCalendar(SECRET, "Privat")).id);
    await client.saveOverride("2027-06-01", [{ start: 600, end: 720 }], (await client.state()).settings.revision);
    await client.saveHolidayOverride("2027-10-03", true, (await client.state()).settings.revision);
    const sample = await exportWith(client);
    expect([...new Set(paths(sample))].sort()).toEqual([...new Set(paths(real))].sort());
    expect(sample.bookings).toHaveLength(8);
    expect(sample.acceptances).toEqual([{ version: AVV_NEWEST, acceptedAt: AT, name: "Mila Aurel", address: "Weg 1, 10115 Berlin" }]);
  });

  it("never holds a calendar's address or its host", async () => {
    const client = demo();
    await client.addCalendar(SECRET, "Privat");
    await client.rotateFeed();
    const file = await exportWith(client);
    expect(file.calendars).toEqual([{ label: "Privat", createdAt: AT, lastReadAt: null, lastOkAt: null }]);
    expect(JSON.stringify(file)).not.toMatch(/private-a1b2c3|calendar\.google|mark|token/i);
  });

  it("is empty for an account that has set up nothing yet but the switch", async () => {
    expect(await exportWith(demo({ empty: true }))).toMatchObject({ settings: { enabled: false, healthAnsweredAt: null }, acceptances: [], services: [], bookings: [], calendars: [], busyTimes: [] });
  });
});
