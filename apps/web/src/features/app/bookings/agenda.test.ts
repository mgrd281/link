import { describe, expect, it } from "vitest";

import { agendaGroupOf, agendaSections, bookingsCsv, byService, CSV_COLUMNS, csvTime, serviceTitles, weekGrid, type CsvWords } from "./agenda";
import type { BookingRow, CalendarData, ExportRow } from "./types";

const ZONE = "Europe/Berlin";

const row = (over: Partial<BookingRow>): BookingRow => ({
  id: "b1",
  reference: "K7M2QX",
  status: "confirmed",
  source: "visitor",
  startsAt: "2026-12-21T09:00:00.000Z",
  endsAt: "2026-12-21T10:00:00.000Z",
  minutes: 60,
  serviceTitle: "Beratung",
  placeKind: "studio",
  placeLabel: "Studio",
  priceMode: "fixed",
  priceCents: 9000,
  currency: "EUR",
  visitorName: "Lea Brandt",
  visitorEmail: "lea@example.com",
  visitorPhone: null,
  flagged: false,
  expiresAt: null,
  createdAt: "2026-12-19T09:00:00.000Z",
  ...over,
});

describe("the agenda's groups (ADR 0110 §14)", () => {
  // Monday 21 December 2026; the week starts on Monday in German.
  it("names a start Heute, Morgen, Diese Woche or Später, and earlier ones Früher in dieser Woche or Früher", () => {
    expect(agendaGroupOf("2026-12-21", "2026-12-21", 1)).toBe("today");
    expect(agendaGroupOf("2026-12-22", "2026-12-21", 1)).toBe("tomorrow");
    expect(agendaGroupOf("2026-12-27", "2026-12-21", 1)).toBe("thisWeek");
    expect(agendaGroupOf("2026-12-28", "2026-12-21", 1)).toBe("later");
    // On a Wednesday, Monday is earlier this week and the Sunday before is earlier still.
    expect(agendaGroupOf("2026-12-21", "2026-12-23", 1)).toBe("earlierThisWeek");
    expect(agendaGroupOf("2026-12-20", "2026-12-23", 1)).toBe("earlier");
    // A week that starts on Sunday (en-US) keeps that Sunday in this week.
    expect(agendaGroupOf("2026-12-20", "2026-12-23", 7)).toBe("earlierThisWeek");
  });

  it("cuts the rows into consecutive groups by the local day in the account's zone", () => {
    const now = new Date("2026-12-21T08:00:00Z");
    const rows = [
      row({ id: "a", startsAt: "2026-12-21T22:30:00Z" }), // 23:30 in Berlin: still today
      row({ id: "b", startsAt: "2026-12-21T23:30:00Z" }), // 00:30 on the 22nd: tomorrow
      row({ id: "c", startsAt: "2026-12-24T10:00:00Z" }),
      row({ id: "d", startsAt: "2027-01-05T10:00:00Z" }),
    ];
    expect(agendaSections(rows, ZONE, now, 1).map((section) => [section.group, section.rows.map((entry) => entry.id)])).toEqual([
      ["today", ["a"]],
      ["tomorrow", ["b"]],
      ["thisWeek", ["c"]],
      ["later", ["d"]],
    ]);
  });

  it("filters by service and lists the services the rows name once each", () => {
    const rows = [row({ id: "a" }), row({ id: "b", serviceTitle: "Hausbesuch" }), row({ id: "c" })];
    expect(serviceTitles(rows)).toEqual(["Beratung", "Hausbesuch"]);
    expect(byService(rows, "Hausbesuch").map((entry) => entry.id)).toEqual(["b"]);
    expect(byService(rows, null)).toHaveLength(3);
  });
});

describe("the week view's cells (TimeGrid)", () => {
  const calendar: CalendarData = {
    hours: [1, 2, 3, 4, 5].flatMap((weekday) => [
      { weekday, start: 9 * 60, end: 12 * 60 },
      { weekday, start: 13 * 60, end: 18 * 60 },
    ]),
    overrides: [{ day: "2026-12-23", start: 10 * 60, end: 14 * 60 }],
    timeOff: [
      { id: "t1", label: "Fortbildung", fromDay: "2026-12-22", toDay: "2026-12-22" },
      { id: "t2", label: null, from: "2026-12-21T14:00:00Z", to: "2026-12-21T15:00:00Z" },
    ],
    holidayOverrides: [{ day: "2026-12-26", open: true }],
  };
  const days = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"];
  const grid = weekGrid({
    days,
    zone: ZONE,
    holidayRegion: "DE-BE",
    calendar,
    bookings: [
      row({ id: "x", startsAt: "2026-12-21T09:00:00Z", endsAt: "2026-12-21T10:00:00Z" }),
      row({ id: "gone", status: "cancelled_owner", startsAt: "2026-12-21T11:00:00Z", endsAt: "2026-12-21T12:00:00Z" }),
    ],
    busy: [{ from: "2026-12-24T09:00:00Z", to: "2026-12-24T10:00:00Z" }],
  });
  const kinds = (day: string) => grid.days.find((entry) => entry.day === day)?.cells.map((cell) => [cell.kind, cell.start / 60, cell.end / 60, cell.label]);

  it("tells hours, the break, closed time and exact time off apart", () => {
    expect(kinds("2026-12-21")).toEqual([
      ["closed", 0, 9, null],
      ["open", 9, 12, null],
      ["break", 12, 13, null],
      ["open", 13, 15, null],
      ["timeOff", 15, 16, null],
      ["open", 16, 18, null],
      ["closed", 18, 24, null],
    ]);
  });

  it("a whole day off covers the day; a date's other hours replace its weekday's", () => {
    expect(kinds("2026-12-22")).toEqual([["timeOff", 0, 24, "Fortbildung"]]);
    expect(kinds("2026-12-23")).toEqual([
      ["closed", 0, 10, null],
      ["open", 10, 14, null],
      ["closed", 14, 24, null],
    ]);
  });

  it("a holiday closes its day unless opened; busy time shows as busy", () => {
    expect(kinds("2026-12-25")).toEqual([["holiday", 0, 24, "erster_weihnachtstag"]]);
    expect(grid.days.find((entry) => entry.day === "2026-12-26")?.holiday).toEqual({ name: "zweiter_weihnachtstag", partial: false });
    expect(kinds("2026-12-26")).toEqual([["closed", 0, 24, null]]);
    expect(kinds("2026-12-24")?.find((cell) => cell[0] === "busy")).toEqual(["busy", 10, 11, null]);
  });

  it("draws the bookings that hold time, never a cancelled one, and shows whole hours from 08:00 to 18:00 at least", () => {
    expect(grid.days[0]?.bookings.map((entry) => [entry.row.id, entry.start / 60, entry.end / 60])).toEqual([["x", 10, 11]]);
    expect([grid.from / 60, grid.to / 60]).toEqual([8, 18]);
  });
});

describe("the week view on the days the clocks change (ADR 0110 §6: the end is the start plus the minutes that pass)", () => {
  const calendar: CalendarData = { hours: [], overrides: [], timeOff: [], holidayOverrides: [] };
  const drawn = (day: string, bookings: BookingRow[]) =>
    weekGrid({ days: [day], zone: "Europe/Berlin", holidayRegion: null, calendar, bookings }).days[0]?.bookings.map((entry) => [entry.row.id, entry.start, entry.end]);

  it("draws an hour inside the repeated hour of 25 October 2026 an hour long, not dropped", () => {
    expect(
      drawn("2026-10-25", [
        // 02:15 summer time for 60 minutes: it ends at 02:15 winter time.
        row({ id: "hour", startsAt: "2026-10-25T00:15:00Z", endsAt: "2026-10-25T01:15:00Z" }),
        // 02:30 summer time for 30 minutes: it ends at 02:00 winter time.
        row({ id: "half", startsAt: "2026-10-25T00:30:00Z", endsAt: "2026-10-25T01:00:00Z" }),
        // Across the change: 01:30 summer time to 02:30 winter time, two hours.
        row({ id: "across", startsAt: "2026-10-24T23:30:00Z", endsAt: "2026-10-25T01:30:00Z" }),
      ]),
    ).toEqual([
      ["across", 90, 210],
      ["hour", 135, 195],
      ["half", 150, 180],
    ]);
  });

  it("draws an hour across the skipped hour of 29 March 2026 an hour long, and caps a span at the day's end", () => {
    expect(
      drawn("2026-03-29", [
        // 01:30 winter time to 03:30 summer time: one hour.
        row({ id: "spring", startsAt: "2026-03-29T00:30:00Z", endsAt: "2026-03-29T01:30:00Z" }),
        // 23:00 summer time into the next day.
        row({ id: "late", startsAt: "2026-03-29T21:00:00Z", endsAt: "2026-03-29T23:00:00Z" }),
      ]),
    ).toEqual([
      ["spring", 90, 150],
      ["late", 1380, 1440],
    ]);
  });
});

describe("the CSV export (Art. 15 and 20, EG21)", () => {
  const words: CsvWords = {
    header: Object.fromEntries(CSV_COLUMNS.map((column) => [column, column])) as CsvWords["header"],
    status: (status) => `status:${status}`,
    source: (source) => `source:${source}`,
    place: (kind) => `place:${kind}`,
    price: (mode) => `price:${mode}`,
    language: (code) => `language:${code}`,
    event: (event, time) => (event.action === "moved" ? `moved ${time(event.oldStartsAt)} > ${time(event.newStartsAt)} · ${event.actor}` : `${event.action} · ${event.actor}`),
    mail: (mail) => `${mail.kind} · ${mail.state}`,
  };
  /** What the CSV leaves to "Meine Daten exportieren". */
  const more = { attempts: 1, lastError: null, permanent: false, nth: 0, finishedAt: null };
  const exported: ExportRow = {
    reference: "K7M2QX",
    status: "confirmed",
    source: "visitor",
    startsAt: "2026-12-24T09:00:00Z",
    endsAt: "2026-12-24T10:00:00Z",
    minutes: 60,
    serviceTitle: "Beratung",
    priceMode: "fixed",
    priceCents: 9000,
    currency: "EUR",
    placeKind: "studio",
    placeLabel: "Studio",
    visitorName: '=HYPERLINK("https://example.com")',
    visitorEmail: "lea@example.com",
    visitorPhone: "+49 30 1234567",
    visitorAddress: null,
    visitorNote: "-5 € Rabatt",
    cancelReason: null,
    createdAt: "2026-12-19T09:00:00Z",
    confirmedAt: "2026-12-19T09:00:00Z",
    cancelledAt: null,
    visitorLocale: "ar",
    visitorTimeZone: "Asia/Dubai",
    events: [
      { at: "2026-12-19T09:00:00Z", actor: "visitor", action: "created", oldStartsAt: null, newStartsAt: "2026-12-23T09:00:00Z" },
      { at: "2026-12-20T09:00:00Z", actor: "owner", action: "moved", oldStartsAt: "2026-12-23T09:00:00Z", newStartsAt: "2026-12-24T09:00:00Z" },
    ],
    mails: [
      { id: "m1", kind: "confirmation", recipient: "visitor", state: "sent", delivery: "delivered", sequence: 0, createdAt: "2026-12-19T09:00:00Z", expiresAt: "2026-12-23T09:00:00Z", dueAt: "2026-12-19T09:00:00Z", sentAt: "2026-12-19T09:01:00Z", ...more },
      { id: "m2", kind: "updated", recipient: "visitor", state: "failed", delivery: null, sequence: 1, createdAt: "2026-12-20T09:00:00Z", expiresAt: "2026-12-24T09:00:00Z", dueAt: "2026-12-20T09:00:00Z", sentAt: null, ...more },
    ],
  };

  it("has every column once, in order, and times in the account's zone", () => {
    const [head, line] = bookingsCsv([exported], ZONE, words).split("\r\n");
    expect(head).toBe(CSV_COLUMNS.map((column) => `"${column}"`).join(","));
    const cells = line?.split('","') ?? [];
    expect(cells).toHaveLength(CSV_COLUMNS.length);
    expect(csvTime(ZONE, exported.startsAt)).toBe("2026-12-24 10:00");
    expect(line).toContain('"2026-12-24 10:00","2026-12-24 11:00","Europe/Berlin","60"');
    expect(line).toContain('"90.00","EUR"');
  });

  it("ends with the visitor's language and zone, the history, the e-mails and the right to withdraw, one cell each", () => {
    expect(CSV_COLUMNS).toHaveLength(28);
    const line = bookingsCsv([exported], ZONE, words).split("\r\n")[1] ?? "";
    expect(line.endsWith(
      [
        '"language:ar"',
        '"Asia/Dubai"',
        '"2026-12-19 10:00 · created · visitor; 2026-12-20 10:00 · moved 2026-12-23 10:00 > 2026-12-24 10:00 · owner"',
        // An e-mail's time is when it went out, else when it was written.
        '"2026-12-19 10:01 · confirmation · sent; 2026-12-20 10:00 · updated · failed"',
        '""',
        '""',
      ].join(","),
    )).toBe(true);
  });

  it("leaves the six empty where nothing is known", () => {
    const line = bookingsCsv([{ ...exported, visitorLocale: null, visitorTimeZone: null, events: [], mails: [] }], ZONE, words).split("\r\n")[1] ?? "";
    expect(line.endsWith('"","","","","",""')).toBe(true);
    expect(line.split('","')).toHaveLength(CSV_COLUMNS.length);
  });

  it("names the last day of the right to withdraw and when a withdrawal arrived, by the booking's own agreement", () => {
    const agreements = [
      { reference: "OTHER1", withdrawUntil: "2027-01-10T23:00:00.000Z", withdrawnAt: "2026-12-30T09:00:00.000Z" },
      // The first moment after the period: midnight in Berlin after 4 January.
      { reference: exported.reference, withdrawUntil: "2027-01-04T23:00:00.000Z", withdrawnAt: "2026-12-21T17:30:00.000Z" },
    ];
    const lines = bookingsCsv([exported, { ...exported, reference: "FREE01" }], ZONE, words, agreements).split("\r\n");
    expect(lines[0]?.endsWith('"withdrawUntil","withdrawnAt"')).toBe(true);
    expect(lines[1]?.endsWith('"2027-01-04","2026-12-21 18:30"')).toBe(true);
    expect(lines[2]?.endsWith('"",""')).toBe(true);
  });

  it("writes a cell that starts with = (or + - @) as text", () => {
    const line = bookingsCsv([exported], ZONE, words).split("\r\n")[1] ?? "";
    expect(line).toContain(`"'=HYPERLINK(""https://example.com"")"`);
    expect(line).toContain(`"'+49 30 1234567"`);
    expect(line).toContain(`"'-5 € Rabatt"`);
  });
});
