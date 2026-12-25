import { holidayClosed, holidaysBetween, type HolidayName } from "@/features/bookings/holidays";
import { isoWeekday, weekOf } from "@/features/bookings/week";
import { lastWithdrawDay } from "@/features/bookings/withdraw-until";
import { csvText } from "@/lib/csv";
import { addDays, dayIn, formatterIn, startOfDayIn, wallClock, type Day, type IsoWeekday } from "@/lib/time/zoned";

import type { Agreement, BookingEvent, BookingMail, BookingRow, BookingStatus, CalendarData, ExportRow, TimeOff } from "./types";
import { mailStamp } from "./ui";

/*
 * Übersicht's pure parts (ADR 0110 §14): the agenda's groups, the service filter, the week view's cells and the CSV
 * export. No React, no I/O: the same answers in every test.
 */

/** Where a booking's start falls, seen from today in the account's zone. */
export type AgendaGroup = "earlier" | "earlierThisWeek" | "today" | "tomorrow" | "thisWeek" | "later";

/** The group of a start: Heute, Morgen, Diese Woche (the rest of it), Später; Früher in dieser Woche, Früher. */
export function agendaGroupOf(day: Day, today: Day, start: IsoWeekday): AgendaGroup {
  if (day === today) return "today";
  const week = weekOf(today, start);
  const first = week[0] ?? today;
  const last = week[6] ?? today;
  if (day > today) {
    if (day === addDays(today, 1)) return "tomorrow";
    return day <= last ? "thisWeek" : "later";
  }
  return day >= first ? "earlierThisWeek" : "earlier";
}

export interface AgendaSection<T> {
  group: AgendaGroup;
  rows: T[];
}

/**
 * The rows in the order they came (soonest first for Anstehend and Anfragen, newest first for the others), cut into
 * consecutive groups by their start's local day in `zone`.
 */
export function agendaSections<T extends Pick<BookingRow, "startsAt">>(rows: readonly T[], zone: string, now: Date, start: IsoWeekday): AgendaSection<T>[] {
  const today = dayIn(zone, now);
  const sections: AgendaSection<T>[] = [];
  for (const row of rows) {
    const group = agendaGroupOf(dayIn(zone, new Date(row.startsAt)), today, start);
    const last = sections.at(-1);
    if (last?.group === group) last.rows.push(row);
    else sections.push({ group, rows: [row] });
  }
  return sections;
}

/** The services the loaded rows name, in the order first met, for the service filter. */
export function serviceTitles(rows: readonly Pick<BookingRow, "serviceTitle">[]): string[] {
  return [...new Set(rows.map((row) => row.serviceTitle).filter((title) => title !== ""))];
}

/** The rows of one service (by the title the booking keeps), or all with null. */
export function byService<T extends Pick<BookingRow, "serviceTitle">>(rows: readonly T[], title: string | null): T[] {
  return title === null ? [...rows] : rows.filter((row) => row.serviceTitle === title);
}

/** A booking that holds its time: a code still open, a request, a confirmed booking. */
export const LIVE_STATUSES: readonly BookingStatus[] = ["pending_code", "requested", "confirmed"];
/** Shown in the week view: what holds or held time (not what was cancelled, declined or lapsed). */
const DRAWN: readonly BookingStatus[] = [...LIVE_STATUSES, "completed", "no_show"];

// ── The week view (TimeGrid) ───────────────────────────────────────────────────────────────

/**
 * What a stretch of a day is, told apart in the grid by a fill step, the hatch and a word: open hours, a break between
 * two ranges, closed time, time off, a holiday that closes the day, busy time from a connected calendar.
 */
export type CellKind = "open" | "break" | "closed" | "timeOff" | "holiday" | "busy";

export interface GridCell {
  kind: CellKind;
  /** Minutes of the local day, start included, end excluded. */
  start: number;
  end: number;
  /** The time off's own label, or the holiday's name key. */
  label: string | null;
}

export interface GridBooking {
  row: BookingRow;
  /** Minutes of the local day the block covers (cut at midnight). */
  start: number;
  end: number;
}

export interface GridDay {
  day: Day;
  cells: GridCell[];
  bookings: GridBooking[];
  holiday: { name: HolidayName; partial: boolean } | null;
}

export interface WeekGrid {
  days: GridDay[];
  /** The first and last minute shown (whole hours around everything there is to see). */
  from: number;
  to: number;
}

const DAY_MINUTES = 1440;

/**
 * The minutes of a day that an exact span covers, in `zone` (null when it misses the day). The end is the start plus the
 * minutes that pass, never the end's wall clock (ADR 0110 §6): on the day the clocks go back, an hour that starts at
 * 02:15 summer time ends at 02:15 winter time, and is still drawn an hour long; at most to the day's last minute.
 */
function spanOnDay(zone: string, day: Day, from: Date, to: Date): { start: number; end: number } | null {
  const fromDay = dayIn(zone, from);
  const toDay = dayIn(zone, new Date(to.getTime() - 1));
  if (day < fromDay || day > toDay) return null;
  const startClock = wallClock(zone, from);
  const start = day === fromDay ? startClock.hour * 60 + startClock.minute : 0;
  const begin = day === fromDay ? from.getTime() : startOfDayIn(zone, day).getTime();
  const end = day === toDay ? Math.min(DAY_MINUTES, start + Math.round((to.getTime() - begin) / 60_000)) : DAY_MINUTES;
  return end > start ? { start, end } : null;
}

/** The day's ranges: its own other hours if it has any, else its weekday's (as the slot engine reads them). */
function rangesOf(calendar: CalendarData, day: Day): { start: number; end: number }[] {
  const own = calendar.overrides.filter((entry) => entry.day === day);
  const ranges = own.length > 0 ? own : calendar.hours.filter((entry) => entry.weekday === isoWeekday(day));
  return ranges
    .map((range) => ({ start: Math.max(0, range.start), end: Math.min(DAY_MINUTES, range.end) }))
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start);
}

/** Cuts [0, 1440) into open hours, the breaks between them and closed time. */
function baseCells(ranges: readonly { start: number; end: number }[]): GridCell[] {
  const cells: GridCell[] = [];
  let at = 0;
  ranges.forEach((range, index) => {
    if (range.start > at) cells.push({ kind: index === 0 ? "closed" : "break", start: at, end: range.start, label: null });
    const start = Math.max(range.start, at);
    if (range.end > start) cells.push({ kind: "open", start, end: range.end, label: null });
    at = Math.max(at, range.end);
  });
  if (at < DAY_MINUTES) cells.push({ kind: "closed", start: at, end: DAY_MINUTES, label: null });
  return cells;
}

/** Lays `over` on top of `cells`: what it covers takes its kind (time off over hours, a holiday over the day). */
function overlay(cells: readonly GridCell[], over: GridCell): GridCell[] {
  const out: GridCell[] = [];
  for (const cell of cells) {
    if (cell.end <= over.start || cell.start >= over.end) {
      out.push(cell);
      continue;
    }
    if (cell.start < over.start) out.push({ ...cell, end: over.start });
    if (cell.end > over.end) out.push({ ...cell, start: over.end });
  }
  out.push(over);
  return out.sort((a, b) => a.start - b.start);
}

const timeOffCovers = (entry: TimeOff, zone: string, day: Day): { start: number; end: number } | null =>
  "fromDay" in entry
    ? day >= entry.fromDay && day <= entry.toDay
      ? { start: 0, end: DAY_MINUTES }
      : null
    : spanOnDay(zone, day, new Date(entry.from), new Date(entry.to));

/**
 * The week view of `days` in `zone`: each day's hours, breaks and closed time, its time off and a holiday that closes
 * it (in Germany, from the Bundesland), busy spans, and the bookings that hold or held time. The rows shown run from
 * the earliest to the latest thing worth seeing, in whole hours, at least 08:00 to 18:00.
 */
export function weekGrid(input: {
  days: readonly Day[];
  zone: string;
  holidayRegion: string | null;
  calendar: CalendarData;
  bookings: readonly BookingRow[];
  busy?: readonly { from: string; to: string }[] | undefined;
}): WeekGrid {
  const { days, zone, calendar } = input;
  const first = days[0];
  const last = days.at(-1);
  const holidays = first && last ? holidaysBetween(input.holidayRegion, first, last) : [];
  const opened = new Map(calendar.holidayOverrides.map((entry) => [entry.day, entry.open]));
  let from = 8 * 60;
  let to = 18 * 60;
  const grid = days.map((day): GridDay => {
    const ranges = rangesOf(calendar, day);
    for (const range of ranges) {
      from = Math.min(from, range.start);
      to = Math.max(to, range.end);
    }
    let cells = baseCells(ranges);
    for (const entry of calendar.timeOff) {
      const covered = timeOffCovers(entry, zone, day);
      if (covered) cells = overlay(cells, { kind: "timeOff", ...covered, label: entry.label });
    }
    for (const span of input.busy ?? []) {
      const covered = spanOnDay(zone, day, new Date(span.from), new Date(span.to));
      if (covered) cells = overlay(cells, { kind: "busy", ...covered, label: null });
    }
    const holiday = holidays.find((entry) => entry.day === day) ?? null;
    if (holiday && holidayClosed(holiday, opened.get(day))) cells = overlay(cells, { kind: "holiday", start: 0, end: DAY_MINUTES, label: holiday.name });
    const bookings = input.bookings
      .filter((row) => DRAWN.includes(row.status))
      .flatMap((row): GridBooking[] => {
        const covered = spanOnDay(zone, day, new Date(row.startsAt), new Date(row.endsAt));
        return covered ? [{ row, ...covered }] : [];
      })
      .sort((a, b) => a.start - b.start);
    for (const booking of bookings) {
      from = Math.min(from, booking.start);
      to = Math.max(to, booking.end);
    }
    return { day, cells, bookings, holiday: holiday ? { name: holiday.name, partial: holiday.partial } : null };
  });
  from = Math.floor(from / 60) * 60;
  to = Math.min(DAY_MINUTES, Math.ceil(to / 60) * 60);
  return { days: grid, from, to };
}

// ── CSV (Art. 15 and 20) ──────────────────────────────────────────────────────────────────

export interface CsvWords {
  header: Record<CsvColumn, string>;
  status: (status: BookingStatus) => string;
  source: (source: "visitor" | "owner") => string;
  place: (kind: ExportRow["placeKind"]) => string;
  price: (mode: ExportRow["priceMode"]) => string;
  /** The language the person booked in ("Deutsch"), by its code. */
  language: (code: string) => string;
  /** "Gebucht · von der buchenden Person", "Verschoben: … → … · von dir": what happened and who did it, its times by `time`. */
  event: (event: BookingEvent, time: (at: string | null) => string) => string;
  /** "Bestätigung · Zugestellt": an e-mail and what became of it. */
  mail: (mail: BookingMail) => string;
}

export const CSV_COLUMNS = [
  "reference",
  "status",
  "source",
  "start",
  "end",
  "timeZone",
  "minutes",
  "service",
  "place",
  "placeKind",
  "priceMode",
  "price",
  "currency",
  "name",
  "email",
  "phone",
  "address",
  "note",
  "cancelReason",
  "created",
  "confirmed",
  "cancelled",
  "language",
  "visitorTimeZone",
  "history",
  "mails",
  "withdrawUntil",
  "withdrawnAt",
] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];

/** "2026-12-24 10:00": a wall clock in the account's zone, as spreadsheets read a date and time. */
export function csvTime(zone: string, at: string | null): string {
  if (at === null) return "";
  const parts = formatterIn("en-CA", zone, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

/** The price as a plain number ("90.00"), never a formula; empty without one. */
const amount = (cents: number | null) => (cents === null ? null : (cents / 100).toFixed(2));

/**
 * The account's bookings as CSV (ADR 0110 §14, Art. 15 and 20 GDPR): one row per booking, the columns of `CSV_COLUMNS`
 * named in the dashboard's language, times in the account's zone; the history and the e-mails are one cell each, their
 * entries joined with "; ". Every cell is formula-safe (lib/csv.ts), so a name typed as "=HYPERLINK(…)" is written as
 * text. The last day of the right to withdraw and the moment of a withdrawal come from the bookings' agreements.
 */
export function bookingsCsv(rows: readonly ExportRow[], zone: string, words: CsvWords, agreements: readonly Pick<Agreement, "reference" | "withdrawUntil" | "withdrawnAt">[] = []): string {
  const agreed = new Map(agreements.map((agreement) => [agreement.reference, agreement]));
  const head = CSV_COLUMNS.map((column) => words.header[column]);
  const time = (at: string | null) => csvTime(zone, at);
  const body = rows.map((row) => {
    const agreement = agreed.get(row.reference);
    return [
      row.reference,
      words.status(row.status),
      words.source(row.source),
      csvTime(zone, row.startsAt),
      csvTime(zone, row.endsAt),
      zone,
      row.minutes,
      row.serviceTitle,
      row.placeLabel,
      words.place(row.placeKind),
      words.price(row.priceMode),
      amount(row.priceCents),
      row.currency,
      row.visitorName,
      row.visitorEmail,
      row.visitorPhone,
      row.visitorAddress,
      row.visitorNote,
      row.cancelReason,
      csvTime(zone, row.createdAt),
      csvTime(zone, row.confirmedAt),
      csvTime(zone, row.cancelledAt),
      row.visitorLocale === null ? null : words.language(row.visitorLocale),
      row.visitorTimeZone,
      row.events.map((event) => `${time(event.at)} · ${words.event(event, time)}`).join("; "),
      row.mails.map((mail) => `${time(mailStamp(mail).at)} · ${words.mail(mail)}`).join("; "),
      agreement?.withdrawUntil ? lastWithdrawDay(agreement.withdrawUntil) : null,
      time(agreement?.withdrawnAt ?? null),
    ];
  });
  return csvText([head, ...body]);
}
