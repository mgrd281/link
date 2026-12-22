import "server-only";

import { BOOKING_LIMITS } from "@/features/bookings/limits";
import { isTimeZone, wallToInstant } from "@/lib/time/zoned";

import { windowsZone } from "./windows-zones";

/**
 * Busy times from a creator's own calendar (ADR 0110 §13, plan B7 item 2): the text of an iCalendar file (RFC 5545),
 * as safe-fetch returns it, in; the start and end of every busy instance that touches the booking window out. Pure: no
 * I/O, no clock but the one passed in, and nothing kept but start, end and whether the day is all-day (never a title,
 * UID, description, place or attendee).
 *
 * One linear pass over the lines (no streaming, no regular expression across lines), and a deadline (3 s by default):
 * the file is a stranger's, and while it is read the whole server process stands still. So every loop whose length the
 * file decides looks at the clock (`Clock`): once per event, zone and 1,000 lines, and else every 1,000 steps, where a
 * step that goes through a long list counts as many. What the file could make us keep is bounded too: one formatter per
 * zone, the clock changes of a VTIMEZONE, the busy times in the window. ical-import.test.ts holds the shapes.
 *
 * - Lines: a BOM is dropped; CRLF, LF and CR all end a line; a line starting with a space or tab continues the one
 *   before; names are read in any case; parameters are split outside double quotes. Only the properties below are
 *   unfolded and kept, so a long DESCRIPTION costs one look at its first line.
 * - Components: VEVENTs directly inside VCALENDAR; VTIMEZONEs for their rules; nothing inside a VALARM; VTODO,
 *   VJOURNAL and VFREEBUSY are ignored. No BEGIN:VCALENDAR before the first VEVENT, or none at all: `not_calendar`. A
 *   VCALENDAR that never ends was cut off on its way: `incomplete`, for the events after the cut would read as free.
 * - Times: `Z` is UTC; a TZID is resolved (IANA name, a `/vendor/…/` prefix cut; a Windows name; the VTIMEZONE's
 *   X-LIC-LOCATION; the VTIMEZONE's own STANDARD/DAYLIGHT rules; else the account's zone, counted as guessed); no TZID
 *   is floating, read in the account's zone; a DATE is all-day, from local midnight in the account's zone. A wall clock
 *   becomes an instant as lib/time/zoned.ts `wallToInstant` says: in a gap the clock moves forward, in an overlap the
 *   earlier instant.
 * - Lengths: DTEND (its exact distance from DTSTART, for every instance), else DURATION (days in wall time, the rest
 *   exact), else a day for a DATE and nothing for a time (skipped). An end at or before the start is skipped; one past
 *   the year 9999 is the end of that year, the last the database can store.
 * - Free: TRANSP:TRANSPARENT, STATUS:CANCELLED or X-MICROSOFT-CDO-BUSYSTATUS:FREE (any one of them). Tentative and
 *   out-of-office block.
 * - The account's own bookings: an event whose UID (trimmed, lower case) is one of `ownIds` is dropped with all its
 *   overrides, so the creator's Linkyo invites never block their own moves.
 * - Series: RRULE (FREQ DAILY, WEEKLY, MONTHLY, YEARLY; INTERVAL, COUNT, UNTIL, BYDAY with ordinals for MONTHLY and
 *   YEARLY, BYMONTHDAY, BYMONTH, WKST, BYSETPOS with a monthly BYDAY) expanded in the event's wall time, so an
 *   instance keeps its clock across a change of summer time; EXDATE and RDATE (DATE-TIME, DATE, PERIOD); an override
 *   with RECURRENCE-ID (the same UID) replaces its instance, RANGE=THISANDFUTURE as one instance. In an all-day series
 *   EXDATE and RECURRENCE-ID may name a day by its midnight in any zone. Any other rule part leaves only the first
 *   instance, counted in `unsupported`. A series stops past the window, at COUNT, at UNTIL, or after 10,000 periods;
 *   without COUNT it starts at the window rather than at DTSTART.
 * - Output: instances overlapping [windowFrom, windowTo), kept whole; overlapping and touching spans merged (timed and
 *   all-day apart), sorted by start, at most `maxSpans` (the earliest; `truncated`).
 */

export interface BusySpan {
  /** UTC, ISO 8601. */
  start: string;
  /** UTC, ISO 8601, exclusive. */
  end: string;
  /** From a DATE event (or one Outlook marks all-day): counted only while the account's `busy_all_day` is on. */
  allDay: boolean;
}

export interface ImportStats {
  /** VEVENTs read (directly inside VCALENDAR, closed). */
  events: number;
  /** Busy instances inside the window, before merging. */
  instances: number;
  /** VEVENTs that give no busy time because they are free, the account's own, or unreadable (no DTSTART, no length). */
  skipped: number;
  /** VEVENTs whose RRULE uses a part outside the subset: only their first instance blocks. */
  unsupported: number;
  /** VEVENTs with a TZID that nothing resolves, read in the account's zone. */
  zoneGuessed: number;
  /** More spans than `maxSpans`: the earliest were kept. */
  truncated: boolean;
}

export type CalendarParseCode = "not_calendar" | "incomplete" | "parse_timeout";

const PARSE_MESSAGES: Readonly<Record<CalendarParseCode, string>> = {
  not_calendar: "The answer is not an iCalendar file.",
  incomplete: "The calendar was cut off before its end.",
  parse_timeout: "The calendar holds too much to read in time.",
};

/** The file is no calendar, was cut off, or holds more than the deadline allows. No part of it, and no address. */
export class CalendarParseError extends Error {
  readonly code: CalendarParseCode;

  constructor(code: CalendarParseCode) {
    super(PARSE_MESSAGES[code]);
    this.name = "CalendarParseError";
    this.code = code;
  }
}

/** The parser's own budget (spec B.2: CALENDAR_PARSE_MS), on top of the fetch's 15 s. */
export const CALENDAR_PARSE_MS = 3_000;

/** booking_limit('calendar_max_spans'): the busy times kept of one calendar (limits.ts mirrors the SQL). */
export const CALENDAR_DEFAULT_MAX_SPANS: number = BOOKING_LIMITS.calendarMaxSpans;

export interface ParseOptions {
  /** The account's IANA zone: floating times and all-day dates are read in it. */
  zone: string;
  windowFrom: Date;
  windowTo: Date;
  /** The account's booking ids, lower case. */
  ownIds: ReadonlySet<string>;
  /** Default CALENDAR_DEFAULT_MAX_SPANS (5000). */
  maxSpans?: number;
  /** Epoch ms; default now() + CALENDAR_PARSE_MS. */
  deadline?: number;
  now?: () => number;
}

// ── Numbers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const SECOND = 1_000;
const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
/** More than any UTC offset: a wall clock and its instant are never further apart. */
const MARGIN = DAY;
/** Periods (days, weeks, months or years) one series may step through. */
const MAX_STEPS = 10_000;
/** Lines, or steps (`Clock.tick`), between two looks at the clock. */
const CHECK_EVERY = 1_000;
/** The last instant that reaches the database as a time: `toISOString` writes the year 10000 as "+010000". */
const LAST_INSTANT = Date.UTC(9999, 11, 31, 23, 59, 59);
/** Busy instances kept before they are merged. */
const MERGE_EVERY = 200_000;
/** Busy times apart from each other in the window: more than 1,000 a day for a year are nobody's calendar. */
const MAX_BUSY = 500_000;
/** The longest TZID read as an IANA name (the longest there is has 32 characters, before it a vendor's prefix). */
const MAX_TZID = 128;
/** Clock changes read of one VTIMEZONE: its observances, their RDATEs, and those its rules make around one year. */
const MAX_ZONE_ONSETS = 500;
/** Years whose clock changes are remembered, over all VTIMEZONEs of a file. */
const MAX_ZONE_YEARS = 500;

/** Counts one step, or `cost` of them, of a loop whose length the file decides; throws `parse_timeout` past the deadline. */
type Tick = (cost?: number) => void;

const mod = (value: number, by: number) => ((value % by) + by) % by;

// ── Calendar days as numbers (days since 1970-01-01; H. Hinnant's civil-date algorithms) ────────────────────────────

function dayNumber(year: number, month: number, date: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * ((month + 9) % 12) + 2) / 5) + date - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
}

interface Civil {
  y: number;
  m: number;
  d: number;
}

function civil(day: number): Civil {
  const z = day + 719_468;
  const era = Math.floor(z / 146_097);
  const dayOfEra = z - era * 146_097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) /
      365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const d = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: yearOfEra + era * 400 + (m <= 2 ? 1 : 0), m, d };
}

const leap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysInMonth = (year: number, month: number) =>
  month === 2 && leap(year) ? 29 : (MONTH_DAYS[month - 1] ?? 30);
/** 0 Sunday … 6 Saturday (1970-01-01 was a Thursday). */
const weekdayOf = (day: number) => mod(day + 4, 7);

// ── Values ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A DATE (a day number) or a DATE-TIME: its wall clock as ms since 1970 read as if UTC, and whether it was UTC. */
type Stamp = { date: true; day: number } | { date: false; wall: number; utc: boolean };

const DATE = /^(\d{4})(\d{2})(\d{2})$/;
const DATE_TIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/;

function readDay(year: string, month: string, date: string): number | null {
  const y = Number(year);
  const m = Number(month);
  const d = Number(date);
  // Years before 100 are no calendar's (and Date.UTC would read them as 19xx).
  if (y < 100 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return dayNumber(y, m, d);
}

/** `YYYYMMDD` or `YYYYMMDDTHHMM[SS][Z]`; `dateOnly` (VALUE=DATE) reads the date of either. */
function parseStamp(raw: string, dateOnly = false): Stamp | null {
  const text = raw.trim().toUpperCase();
  const date = DATE.exec(dateOnly ? text.slice(0, 8) : text);
  if (date) {
    const day = readDay(date[1] ?? "", date[2] ?? "", date[3] ?? "");
    return day === null ? null : { date: true, day };
  }
  if (dateOnly) return null;
  const time = DATE_TIME.exec(text);
  if (!time) return null;
  const day = readDay(time[1] ?? "", time[2] ?? "", time[3] ?? "");
  const hour = Number(time[4]);
  const minute = Number(time[5]);
  const second = Math.min(Number(time[6] ?? 0), 59);
  if (day === null || hour > 23 || minute > 59) return null;
  return {
    date: false,
    wall: day * DAY + hour * HOUR + minute * MINUTE + second * SECOND,
    utc: time[7] === "Z",
  };
}

const DURATION = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/** An RFC 5545 duration: whole days (weeks included), counted in wall time, and the exact rest in ms. */
function parseDuration(raw: string): { days: number; ms: number } | null {
  const text = raw.trim().toUpperCase();
  const match = DURATION.exec(text);
  if (!match || text.endsWith("T")) return null;
  const [, sign, weeks, days, hours, minutes, seconds] = match;
  if ([weeks, days, hours, minutes, seconds].every((part) => part === undefined)) return null;
  const k = sign === "-" ? -1 : 1;
  return {
    days: k * (Number(weeks ?? 0) * 7 + Number(days ?? 0)),
    ms: k * (Number(hours ?? 0) * HOUR + Number(minutes ?? 0) * MINUTE + Number(seconds ?? 0) * SECOND),
  };
}

const OFFSET = /^([+-])(\d{2})(\d{2})(\d{2})?$/;

/** TZOFFSETFROM/TZOFFSETTO ("+0100", "-0500", "+053000") in ms, at most 18 hours. */
function parseOffset(raw: string): number | null {
  const match = OFFSET.exec(raw.trim());
  if (!match) return null;
  const ms = Number(match[2]) * HOUR + Number(match[3]) * MINUTE + Number(match[4] ?? 0) * SECOND;
  if (ms > 18 * HOUR) return null;
  return match[1] === "-" ? -ms : ms;
}

// ── Recurrence rules ─────────────────────────────────────────────────────────────────────────────────────────────────

type Freq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
type Until = { kind: "date"; day: number } | { kind: "local"; wall: number } | { kind: "utc"; at: number };

interface ByDay {
  /** 0: every such weekday; else the nth (negative: from the end). */
  n: number;
  weekday: number;
}

interface Rule {
  freq: Freq;
  interval: number;
  count: number | null;
  until: Until | null;
  byDay: ByDay[] | null;
  byMonthDay: number[] | null;
  byMonth: number[] | null;
  bySetPos: number[] | null;
  wkst: number;
}

const FREQS = new Set<string>(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]);
const PARTS = new Set([
  "FREQ",
  "INTERVAL",
  "COUNT",
  "UNTIL",
  "BYDAY",
  "BYMONTHDAY",
  "BYMONTH",
  "WKST",
  "BYSETPOS",
]);
const WEEKDAYS: Readonly<Record<string, number>> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const BY_DAY = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/;
const INTEGER = /^[+-]?\d{1,7}$/;
const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function integers(text: string, min: number, max: number, signed: boolean, tick: Tick): number[] | null {
  const values = new Set<number>();
  for (const part of text.split(",")) {
    tick();
    if (!INTEGER.test(part)) return null;
    const value = Number(part);
    if (Math.abs(value) < min || Math.abs(value) > max || (!signed && value < 0)) return null;
    values.add(value);
  }
  return [...values].sort((a, b) => a - b);
}

/** The rule, or null when it uses anything outside the subset or is malformed (then only DTSTART blocks). */
function parseRule(text: string, tick: Tick): Rule | null {
  const parts = new Map<string, string>();
  for (const piece of text.split(";")) {
    tick();
    if (piece.trim() === "") continue;
    const at = piece.indexOf("=");
    const key = piece.slice(0, Math.max(at, 0)).trim().toUpperCase();
    if (at <= 0 || !PARTS.has(key) || parts.has(key)) return null;
    parts.set(
      key,
      piece
        .slice(at + 1)
        .trim()
        .toUpperCase(),
    );
  }
  const freq = parts.get("FREQ");
  if (freq === undefined || !FREQS.has(freq)) return null;
  const rule: Rule = {
    freq: freq as Freq,
    interval: 1,
    count: null,
    until: null,
    byDay: null,
    byMonthDay: null,
    byMonth: null,
    bySetPos: null,
    wkst: 1,
  };
  for (const [key, value] of parts) {
    switch (key) {
      case "INTERVAL":
      case "COUNT": {
        const number = /^\d{1,7}$/.test(value) ? Number(value) : 0;
        if (number < 1) return null;
        if (key === "INTERVAL") rule.interval = number;
        else rule.count = number;
        break;
      }
      case "UNTIL": {
        const stamp = parseStamp(value);
        if (!stamp) return null;
        rule.until = stamp.date
          ? { kind: "date", day: stamp.day }
          : stamp.utc
            ? { kind: "utc", at: stamp.wall }
            : { kind: "local", wall: stamp.wall };
        break;
      }
      case "BYDAY": {
        // Each named day once: every step of the series goes through this list.
        const days = new Map<string, ByDay>();
        for (const part of value.split(",")) {
          tick();
          const match = BY_DAY.exec(part);
          const n = Number(match?.[1] ?? 0);
          if (!match || Math.abs(n) > 53 || (match[1] !== undefined && n === 0)) return null;
          if (n !== 0 && (rule.freq === "DAILY" || rule.freq === "WEEKLY")) return null;
          const weekday = WEEKDAYS[match[2] ?? ""] ?? 1;
          days.set(`${String(n)}/${String(weekday)}`, { n, weekday });
        }
        rule.byDay = [...days.values()];
        break;
      }
      case "BYMONTHDAY":
        rule.byMonthDay = integers(value, 1, 31, true, tick);
        if (!rule.byMonthDay) return null;
        break;
      case "BYMONTH":
        rule.byMonth = integers(value, 1, 12, false, tick);
        if (!rule.byMonth) return null;
        break;
      case "BYSETPOS":
        rule.bySetPos = integers(value, 1, 366, true, tick);
        if (!rule.bySetPos) return null;
        break;
      case "WKST": {
        const weekday = WEEKDAYS[value];
        if (weekday === undefined) return null;
        rule.wkst = weekday;
        break;
      }
      default:
        break;
    }
  }
  // BYSETPOS only picks among a monthly BYDAY's days here.
  if (rule.bySetPos && (rule.freq !== "MONTHLY" || !rule.byDay)) return null;
  return rule;
}

/** The days in [first, last] that `byDay` names (ordinals count within that range). */
function weekdaysIn(byDay: readonly ByDay[], first: number, last: number): Set<number> {
  const days = new Set<number>();
  for (const { n, weekday } of byDay) {
    if (n === 0) {
      for (let day = first + mod(weekday - weekdayOf(first), 7); day <= last; day += 7) days.add(day);
    } else if (n > 0) {
      const day = first + mod(weekday - weekdayOf(first), 7) + (n - 1) * 7;
      if (day <= last) days.add(day);
    } else {
      const day = last - mod(weekdayOf(last) - weekday, 7) - (-n - 1) * 7;
      if (day >= first) days.add(day);
    }
  }
  return days;
}

/** A month's days under BYMONTHDAY and BYDAY (both: the days in both), else DTSTART's date if the month has it. */
function monthDays(rule: Rule, year: number, month: number, startDate: number): number[] {
  const length = daysInMonth(year, month);
  const first = dayNumber(year, month, 1);
  let days: number[] | null = null;
  if (rule.byMonthDay) {
    days = rule.byMonthDay
      .map((value) => (value > 0 ? value : length + 1 + value))
      .filter((date) => date >= 1 && date <= length)
      .map((date) => first + date - 1);
  }
  if (rule.byDay) {
    const weekdays = weekdaysIn(rule.byDay, first, first + length - 1);
    days = days ? days.filter((day) => weekdays.has(day)) : [...weekdays];
  }
  days ??= startDate <= length ? [first + startDate - 1] : [];
  return [...new Set(days)].sort((a, b) => a - b);
}

interface Period {
  /** The period's first day: every day it yields is on or after it. */
  first: number;
  /** Its days, ascending. */
  days: number[];
}

function period(rule: Rule, k: number, startDay: number, start: Civil): Period {
  switch (rule.freq) {
    case "DAILY": {
      const day = startDay + k * rule.interval;
      const { m, d } = civil(day);
      const ok =
        (!rule.byMonth || rule.byMonth.includes(m)) &&
        (!rule.byMonthDay || monthDays({ ...rule, byDay: null }, civil(day).y, m, d).includes(day)) &&
        (!rule.byDay || rule.byDay.some((by) => by.weekday === weekdayOf(day)));
      return { first: day, days: ok ? [day] : [] };
    }
    case "WEEKLY": {
      const weekStart = startDay - mod(weekdayOf(startDay) - rule.wkst, 7) + k * rule.interval * 7;
      const weekdays = rule.byDay ? rule.byDay.map((by) => by.weekday) : [weekdayOf(startDay)];
      const days = [...new Set(weekdays.map((weekday) => weekStart + mod(weekday - rule.wkst, 7)))]
        .sort((a, b) => a - b)
        .filter((day) => {
          const { y, m, d } = civil(day);
          return (
            (!rule.byMonth || rule.byMonth.includes(m)) &&
            (!rule.byMonthDay || monthDays({ ...rule, byDay: null }, y, m, d).includes(day))
          );
        });
      return { first: weekStart, days };
    }
    case "MONTHLY": {
      const index = start.y * 12 + (start.m - 1) + k * rule.interval;
      const year = Math.floor(index / 12);
      const month = index - year * 12 + 1;
      const first = dayNumber(year, month, 1);
      if (rule.byMonth && !rule.byMonth.includes(month)) return { first, days: [] };
      let days = monthDays(rule, year, month, start.d);
      if (rule.bySetPos) {
        const picked = rule.bySetPos
          .map((position) => (position > 0 ? days[position - 1] : days[days.length + position]))
          .filter((day): day is number => day !== undefined);
        days = [...new Set(picked)].sort((a, b) => a - b);
      }
      return { first, days };
    }
    case "YEARLY": {
      const year = start.y + k * rule.interval;
      const first = dayNumber(year, 1, 1);
      if (rule.byDay && !rule.byMonth && !rule.byMonthDay) {
        return {
          first,
          days: [...weekdaysIn(rule.byDay, first, dayNumber(year, 12, 31))].sort((a, b) => a - b),
        };
      }
      const months = rule.byMonth ?? (rule.byMonthDay ? ALL_MONTHS : [start.m]);
      return { first, days: months.flatMap((month) => monthDays(rule, year, month, start.d)) };
    }
  }
}

/** The first period worth looking at for a window starting on `fromDay` (one period early, to be safe). */
function firstPeriod(rule: Rule, startDay: number, start: Civil, fromDay: number): number {
  switch (rule.freq) {
    case "DAILY":
      return Math.max(0, Math.floor((fromDay - startDay) / rule.interval) - 1);
    case "WEEKLY": {
      const weekStart = startDay - mod(weekdayOf(startDay) - rule.wkst, 7);
      return Math.max(0, Math.floor((fromDay - weekStart) / (7 * rule.interval)) - 1);
    }
    case "MONTHLY": {
      const from = civil(fromDay);
      return Math.max(0, Math.floor((from.y * 12 + from.m - (start.y * 12 + start.m)) / rule.interval) - 1);
    }
    case "YEARLY":
      return Math.max(0, Math.floor((civil(fromDay).y - start.y) / rule.interval) - 1);
  }
}

/**
 * Calls `visit` with the wall clock of every instance the rule makes after `start` (DTSTART itself is the caller's),
 * ascending, that lies in [from, to]; stops at COUNT (DTSTART counted), UNTIL (`pastUntil`), past `to`, or after
 * MAX_STEPS periods. Without COUNT it starts near `from`, so an old open series costs nothing extra.
 */
function expand(
  rule: Rule,
  start: number,
  from: number,
  to: number,
  pastUntil: (wall: number) => boolean,
  visit: (wall: number) => void,
  tick: Tick,
): void {
  // A step goes through the rule's lists, once for each of up to twelve months.
  const lists = (rule.byDay?.length ?? 0) + (rule.byMonthDay?.length ?? 0) + (rule.bySetPos?.length ?? 0);
  const cost = 1 + lists * 12;
  const startDay = Math.floor(start / DAY);
  const ofDay = start - startDay * DAY;
  const startCivil = civil(startDay);
  let produced = 1;
  let k = rule.count === null ? firstPeriod(rule, startDay, startCivil, Math.floor(from / DAY)) : 0;
  for (let steps = 0; steps < MAX_STEPS; steps += 1, k += 1) {
    tick(cost);
    const { first, days } = period(rule, k, startDay, startCivil);
    if (first * DAY + ofDay > to) return;
    for (const day of days) {
      const wall = day * DAY + ofDay;
      if (wall <= start) continue;
      if (rule.count !== null) {
        produced += 1;
        if (produced > rule.count) return;
      }
      if (pastUntil(wall) || wall > to) return;
      if (wall >= from) visit(wall);
    }
  }
}

// ── Zones ────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Zone {
  /** The instant (epoch ms) of a wall clock (ms since 1970 read as if UTC). Throws a RangeError for no date. */
  toInstant(wall: number): number;
}

const UTC_ZONE: Zone = { toInstant: (wall) => wall };

/** An IANA zone through lib/time/zoned.ts `wallToInstant`, remembered per minute (a file repeats its times). */
class IanaZone implements Zone {
  private readonly instants = new Map<number, number>();

  constructor(
    readonly name: string,
    private readonly tick: Tick,
  ) {}

  toInstant(wall: number): number {
    const seconds = mod(wall, MINUTE);
    const minute = wall - seconds;
    let instant = this.instants.get(minute);
    if (instant === undefined) {
      this.tick();
      const day = Math.floor(minute / DAY);
      const { y, m, d } = civil(day);
      const ofDay = minute - day * DAY;
      instant = wallToInstant(
        this.name,
        y,
        m,
        d,
        Math.floor(ofDay / HOUR),
        Math.floor((ofDay % HOUR) / MINUTE),
      ).instant.getTime();
      this.instants.set(minute, instant);
    }
    return instant + seconds;
  }
}

interface RawObservance {
  dtstart: string | null;
  from: string | null;
  to: string | null;
  rrule: string | null;
  /** Whole property values: comma lists. */
  rdates: string[];
}

interface RawZone {
  tzid: string;
  location: string | null;
  observances: RawObservance[];
}

interface Observance {
  /** The offset before and after each onset, ms. */
  from: number;
  to: number;
  /** DTSTART: the first onset's wall clock (in the `from` offset). */
  start: number;
  rule: Rule | null;
}

interface Onset {
  at: number;
  offset: number;
}

/** The clock changes around a year, per year and zone, for all VTIMEZONEs of a file: too many, and it starts afresh. */
class ZoneYears {
  private readonly lists = new Map<RuleZone, Map<number, Onset[]>>();
  private size = 0;

  get(zone: RuleZone, year: number): Onset[] | undefined {
    return this.lists.get(zone)?.get(year);
  }

  set(zone: RuleZone, year: number, onsets: Onset[]): void {
    if (this.size >= MAX_ZONE_YEARS) {
      this.lists.clear();
      this.size = 0;
    }
    const years = this.lists.get(zone) ?? new Map<number, Onset[]>();
    this.lists.set(zone, years.set(year, onsets));
    this.size += 1;
  }
}

/** A zone from a VTIMEZONE's STANDARD/DAYLIGHT rules alone (spec B.3 #4, step 4). */
class RuleZone implements Zone {
  private readonly instants = new Map<number, number>();
  private readonly base: number;

  private constructor(
    private readonly observances: readonly Observance[],
    private readonly fixed: readonly Onset[],
    private readonly years: ZoneYears,
    private readonly tick: Tick,
  ) {
    const earliest = observances.reduce((a, b) => (b.start - b.from < a.start - a.from ? b : a));
    this.base = earliest.from;
  }

  static from(raw: RawZone, years: ZoneYears, tick: Tick): RuleZone | null {
    const observances: Observance[] = [];
    const fixed: Onset[] = [];
    /** RDATEs that may still be read. */
    let left = MAX_ZONE_ONSETS;
    for (const item of raw.observances.slice(0, MAX_ZONE_ONSETS)) {
      tick();
      const stamp = item.dtstart === null ? null : parseStamp(item.dtstart);
      const from = item.from === null ? null : parseOffset(item.from);
      const to = item.to === null ? null : parseOffset(item.to);
      if (!stamp || from === null || to === null) continue;
      const start = stamp.date ? stamp.day * DAY : stamp.wall;
      observances.push({ from, to, start, rule: item.rrule === null ? null : parseRule(item.rrule, tick) });
      fixed.push({ at: start - from, offset: to });
      for (const list of item.rdates) {
        if (left === 0) break;
        for (const value of list.split(",", left)) {
          left -= 1;
          const rdate = parseStamp(value.split("/", 1)[0] ?? "");
          if (rdate) fixed.push({ at: (rdate.date ? rdate.day * DAY : rdate.wall) - from, offset: to });
        }
      }
    }
    return observances.length === 0 ? null : new RuleZone(observances, fixed, years, tick);
  }

  /** Every onset of the years around `year`, ascending. */
  private onsets(year: number): Onset[] {
    let onsets = this.years.get(this, year);
    if (!onsets) {
      this.tick(CHECK_EVERY);
      const list = [...this.fixed];
      const most = list.length + MAX_ZONE_ONSETS;
      const from = dayNumber(year - 1, 1, 1) * DAY;
      const to = dayNumber(year + 2, 1, 1) * DAY - 1;
      for (const observance of this.observances) {
        const { rule } = observance;
        if (!rule) continue;
        const pastUntil = (wall: number) => {
          const until = rule.until;
          if (!until) return false;
          if (until.kind === "date") return Math.floor(wall / DAY) > until.day;
          return until.kind === "local" ? wall > until.wall : wall - observance.from > until.at;
        };
        expand(
          rule,
          observance.start,
          from,
          to,
          pastUntil,
          (wall) => {
            if (list.length < most) list.push({ at: wall - observance.from, offset: observance.to });
          },
          this.tick,
        );
      }
      onsets = list.sort((a, b) => a.at - b.at);
      this.years.set(this, year, onsets);
    }
    return onsets;
  }

  offsetAt(instant: number): number {
    let offset = this.base;
    for (const onset of this.onsets(civil(Math.floor(instant / DAY)).y)) {
      if (onset.at > instant) break;
      offset = onset.offset;
    }
    return offset;
  }

  /** As lib/time/zoned.ts `wallToInstant`: the offsets a day before and after; none fits is a gap, two an overlap. */
  toInstant(wall: number): number {
    let instant = this.instants.get(wall);
    if (instant === undefined) {
      this.tick();
      const before = this.offsetAt(wall - DAY);
      const after = this.offsetAt(wall + DAY);
      const found = [...new Set([before, after])]
        .map((offset) => wall - offset)
        .filter((candidate) => candidate + this.offsetAt(candidate) === wall)
        .sort((a, b) => a - b);
      instant = found[0] ?? wall - before;
      this.instants.set(wall, instant);
    }
    return instant;
  }
}

/** A TZID as it is compared and kept: trimmed, and cut just past the length of any that is read as a name. */
const zoneId = (text: string): string => text.trim().slice(0, MAX_TZID + 1);

/** Every IANA name has this shape; whatever else a file writes is not worth asking Intl about. */
const ZONE_SHAPE = /^[A-Za-z][A-Za-z0-9_+\-/]*$/;

/** The platform's spelling of a zone by its lower-case name: at most one entry per zone there is. */
const spellings = new Map<string, string>();

/**
 * The platform's own spelling of an IANA zone ("europe/BERLIN" → "Europe/Berlin"), or null. lib/time/zoned.ts keeps a
 * formatter of 28 KB for every name it is asked about, for as long as the server runs: a file's own spelling of a zone
 * never gets there, or a file of spellings would fill the memory for good.
 */
function platformZone(name: string): string | null {
  if (!ZONE_SHAPE.test(name)) return null;
  const key = name.toLowerCase();
  let zone = spellings.get(key);
  if (zone === undefined) {
    try {
      zone = new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
    } catch {
      return null;
    }
    if (!isTimeZone(zone)) return null;
    spellings.set(key, zone);
  }
  return zone;
}

/** The IANA name in a TZID: as it stands, or after a `/vendor/version/` prefix ("/mozilla.org/20070129_1/Europe/Berlin"). */
function ianaName(tzid: string): string | null {
  const name = tzid.trim();
  if (name === "" || name.length > MAX_TZID) return null;
  if (!name.startsWith("/")) return platformZone(name);
  const parts = name.split("/").filter((part) => part !== "");
  // An IANA name has at most three parts (America/Argentina/Buenos_Aires).
  for (let index = Math.max(1, parts.length - 3); index < parts.length; index += 1) {
    const zone = platformZone(parts.slice(index).join("/"));
    if (zone !== null) return zone;
  }
  return null;
}

interface Resolved {
  zone: Zone;
  guessed: boolean;
}

class Zones {
  private readonly iana = new Map<string, IanaZone>();
  private readonly resolved = new Map<string, Resolved>();
  private readonly years = new ZoneYears();
  readonly account: IanaZone;

  constructor(
    accountZone: string,
    private readonly vtimezones: ReadonlyMap<string, RawZone>,
    private readonly tick: Tick,
  ) {
    this.account = this.ianaZone(accountZone);
  }

  private ianaZone(name: string): IanaZone {
    let zone = this.iana.get(name);
    if (!zone) {
      zone = new IanaZone(name, this.tick);
      this.iana.set(name, zone);
    }
    return zone;
  }

  /** Of a `zoneId`: IANA name; Windows name; X-LIC-LOCATION; the VTIMEZONE's rules; else the account's zone (guessed). */
  resolve(tzid: string): Resolved {
    let resolved = this.resolved.get(tzid);
    if (!resolved) {
      this.tick(CHECK_EVERY);
      const definition = this.vtimezones.get(tzid);
      const name =
        ianaName(tzid) ?? windowsZone(tzid) ?? (definition?.location ? ianaName(definition.location) : null);
      const rules = name === null && definition ? RuleZone.from(definition, this.years, this.tick) : null;
      resolved =
        name !== null
          ? { zone: this.ianaZone(name), guessed: false }
          : rules
            ? { zone: rules, guessed: false }
            : { zone: this.account, guessed: true };
      this.resolved.set(tzid, resolved);
    }
    return resolved;
  }
}

// ── Reading lines ────────────────────────────────────────────────────────────────────────────────────────────────────

/** A property's value with the two parameters that count, read once: a list has one of each for all its values. */
interface Prop {
  /** TZID as a `zoneId`; "" for none. */
  tzid: string;
  /** VALUE=DATE. */
  dateOnly: boolean;
  value: string;
}

interface RawEvent {
  uid: string | null;
  dtstart: Prop | null;
  dtend: Prop | null;
  duration: string | null;
  rrules: string[];
  rdates: Prop[];
  exdates: Prop[];
  recurrenceId: Prop | null;
  free: boolean;
  allDayFlag: boolean;
  /** Set while it is read: a TZID nothing resolved; an RRULE outside the subset. */
  guessed: boolean;
  unsupported: boolean;
}

/** The only properties read: every other line is passed over without unfolding it. */
const WANTED = new Set([
  "BEGIN",
  "END",
  "UID",
  "DTSTART",
  "DTEND",
  "DURATION",
  "RRULE",
  "RDATE",
  "EXDATE",
  "RECURRENCE-ID",
  "STATUS",
  "TRANSP",
  "X-MICROSOFT-CDO-BUSYSTATUS",
  "X-MICROSOFT-CDO-ALLDAYEVENT",
  "TZID",
  "X-LIC-LOCATION",
  "TZOFFSETFROM",
  "TZOFFSETTO",
]);

const SEMICOLON = 59;
const COLON = 58;
const COMMA = 44;
const EQUALS = 61;
const QUOTE = 34;
const SPACE = 32;
const TAB = 9;

/** The name of a content line, upper case; null when this physical line does not finish it. */
function nameOf(line: string): string | null {
  for (let index = 0; index < line.length; index += 1) {
    const char = line.charCodeAt(index);
    if (char === SEMICOLON || char === COLON) return line.slice(0, index).trim().toUpperCase();
  }
  return null;
}

/** `NAME *(";" param) ":" value`, parameters split outside double quotes; null for a line that is not one. */
function parseLine(line: string): (Prop & { name: string }) | null {
  const length = line.length;
  let index = 0;
  while (index < length && line.charCodeAt(index) !== SEMICOLON && line.charCodeAt(index) !== COLON)
    index += 1;
  if (index >= length) return null;
  const name = line.slice(0, index).trim().toUpperCase();
  let tzid: string | null = null;
  let type: string | null = null;
  while (line.charCodeAt(index) === SEMICOLON) {
    index += 1;
    const keyStart = index;
    while (index < length) {
      const char = line.charCodeAt(index);
      if (char === EQUALS || char === SEMICOLON || char === COLON) break;
      index += 1;
    }
    const key = line.slice(keyStart, index).trim().toUpperCase();
    const values: string[] = [];
    if (line.charCodeAt(index) === EQUALS) {
      index += 1;
      for (;;) {
        if (line.charCodeAt(index) === QUOTE) {
          const close = line.indexOf('"', index + 1);
          if (close < 0) return null;
          values.push(line.slice(index + 1, close));
          index = close + 1;
        } else {
          const valueStart = index;
          while (index < length) {
            const char = line.charCodeAt(index);
            // Outlook writes TZID=tzone://Microsoft/… unquoted: a colon followed by "//" is part of the value.
            if (char === COLON && line.startsWith("//", index + 1)) {
              index += 3;
              continue;
            }
            if (char === SEMICOLON || char === COLON || char === COMMA) break;
            index += 1;
          }
          values.push(line.slice(valueStart, index));
        }
        if (line.charCodeAt(index) !== COMMA) break;
        index += 1;
      }
    }
    // The first of each counts.
    if (key === "TZID") tzid ??= zoneId(values.join(","));
    else if (key === "VALUE") type ??= values.join(",").trim().toUpperCase();
  }
  if (line.charCodeAt(index) !== COLON) return null;
  return { name, tzid: tzid ?? "", dateOnly: type === "DATE", value: line.slice(index + 1) };
}

class Clock {
  private ticks = 0;

  constructor(
    private readonly now: () => number,
    private readonly deadline: number,
  ) {}

  check(): void {
    if (this.now() > this.deadline) throw new CalendarParseError("parse_timeout");
  }

  /** The clock is read every CHECK_EVERY steps. */
  readonly tick: Tick = (cost = 1) => {
    this.ticks += cost;
    if (this.ticks < CHECK_EVERY) return;
    this.ticks = 0;
    this.check();
  };
}

/** The file's VEVENTs (directly inside VCALENDAR, closed) and VTIMEZONEs, in one pass. */
function readFile(text: string, clock: Clock): { events: RawEvent[]; zones: Map<string, RawZone> } {
  const events: RawEvent[] = [];
  const zones = new Map<string, RawZone>();
  const stack: string[] = [];
  /** An object, not a `let`: it is set inside `handle`, where TypeScript does not follow it. */
  const seen = { calendar: false };
  let event: RawEvent | null = null;
  let eventDepth = 0;
  let zone: RawZone | null = null;
  let zoneDepth = 0;
  let observance: RawObservance | null = null;
  let observanceDepth = 0;

  const handle = (line: string) => {
    const property = parseLine(line);
    if (!property) return;
    const { name, value } = property;
    if (name === "BEGIN") {
      const kind = value.trim().toUpperCase();
      if (kind === "VCALENDAR") seen.calendar = true;
      else if (kind === "VEVENT" && !seen.calendar) throw new CalendarParseError("not_calendar");
      stack.push(kind);
      const depth = stack.length;
      const inCalendar = depth === 2 && stack[0] === "VCALENDAR";
      if (kind === "VEVENT" && inCalendar) {
        event = {
          uid: null,
          dtstart: null,
          dtend: null,
          duration: null,
          rrules: [],
          rdates: [],
          exdates: [],
          recurrenceId: null,
          free: false,
          allDayFlag: false,
          guessed: false,
          unsupported: false,
        };
        eventDepth = depth;
      } else if (kind === "VTIMEZONE" && inCalendar) {
        zone = { tzid: "", location: null, observances: [] };
        zoneDepth = depth;
      } else if ((kind === "STANDARD" || kind === "DAYLIGHT") && zone && depth === zoneDepth + 1) {
        observance = { dtstart: null, from: null, to: null, rrule: null, rdates: [] };
        observanceDepth = depth;
      }
      return;
    }
    if (name === "END") {
      const kind = value.trim().toUpperCase();
      const at = stack.lastIndexOf(kind);
      if (at < 0) {
        clock.tick(stack.length);
        return;
      }
      // Close everything down to the named component; only a component closed by its own END is kept.
      while (stack.length > at) {
        const depth = stack.length;
        const own = stack.pop() === kind && depth === at + 1;
        if (event && depth === eventDepth) {
          if (own) events.push(event);
          event = null;
        } else if (observance && depth === observanceDepth) {
          if (own && zone) zone.observances.push(observance);
          observance = null;
        } else if (zone && depth === zoneDepth) {
          if (own && zone.tzid !== "" && !zones.has(zone.tzid)) zones.set(zone.tzid, zone);
          zone = null;
        }
      }
      return;
    }
    const depth = stack.length;
    if (event && depth === eventDepth) {
      readEventProperty(event, name, property);
    } else if (observance && depth === observanceDepth) {
      if (name === "DTSTART") observance.dtstart ??= value;
      else if (name === "TZOFFSETFROM") observance.from ??= value;
      else if (name === "TZOFFSETTO") observance.to ??= value;
      else if (name === "RRULE") observance.rrule ??= value;
      else if (name === "RDATE") observance.rdates.push(value);
    } else if (zone && depth === zoneDepth) {
      if (name === "TZID" && zone.tzid === "") zone.tzid = zoneId(value);
      else if (name === "X-LIC-LOCATION") zone.location ??= zoneId(value);
    }
  };

  // Line by line, not split at once: a file of 8 million line ends would be 8 million strings.
  const lineEnd = /\r\n?|\n/g;
  let pending: string | null = null;
  let next: number | null = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (let index = 0; next !== null; index += 1) {
    if (index % CHECK_EVERY === 0) clock.check();
    lineEnd.lastIndex = next;
    const end = lineEnd.exec(text);
    const line: string = text.slice(next, end?.index);
    next = end ? lineEnd.lastIndex : null;
    const first = line.charCodeAt(0);
    if (first === SPACE || first === TAB) {
      if (pending !== null) pending += line.slice(1);
      continue;
    }
    if (pending !== null) handle(pending);
    pending = null;
    if (line === "") continue;
    const name = nameOf(line);
    if (name === null || WANTED.has(name)) pending = line;
  }
  if (pending !== null) handle(pending);
  if (!seen.calendar) throw new CalendarParseError("not_calendar");
  // A server that stopped halfway: what is missing would be offered as free.
  if (stack.includes("VCALENDAR")) throw new CalendarParseError("incomplete");
  return { events, zones };
}

function readEventProperty(event: RawEvent, name: string, property: Prop): void {
  const { value } = property;
  const word = value.trim().toUpperCase();
  switch (name) {
    case "UID":
      event.uid ??= value.trim();
      break;
    case "DTSTART":
      event.dtstart ??= property;
      break;
    case "DTEND":
      event.dtend ??= property;
      break;
    case "DURATION":
      event.duration ??= value;
      break;
    case "RRULE":
      event.rrules.push(value);
      break;
    case "RDATE":
      event.rdates.push(property);
      break;
    case "EXDATE":
      event.exdates.push(property);
      break;
    case "RECURRENCE-ID":
      event.recurrenceId ??= property;
      break;
    case "STATUS":
      if (word === "CANCELLED") event.free = true;
      break;
    case "TRANSP":
      if (word === "TRANSPARENT") event.free = true;
      break;
    case "X-MICROSOFT-CDO-BUSYSTATUS":
      if (word === "FREE") event.free = true;
      break;
    case "X-MICROSOFT-CDO-ALLDAYEVENT":
      if (word === "TRUE") event.allDayFlag = true;
      break;
    default:
      break;
  }
}

// ── Events to instances ──────────────────────────────────────────────────────────────────────────────────────────────

/** Where an event's wall clocks live: its DTSTART's zone, or the account's for a DATE (`date`). */
interface Frame {
  zone: Zone;
  date: boolean;
}

/** A time read from a property: its wall clock and the zone it is read in (a DATE: local midnight, account zone). */
interface Time {
  wall: number;
  zone: Zone;
  date: boolean;
}

type Length = { kind: "exact"; ms: number } | { kind: "nominal"; days: number; ms: number };

interface Keys {
  instants: Set<number>;
  days: Set<number>;
}

interface Instance {
  start: number;
  end: number;
}

const emptyKeys = (): Keys => ({ instants: new Set(), days: new Set() });

class Importer {
  private timed: Instance[] = [];
  private allDay: Instance[] = [];
  /** How many of both are kept before the next merge. */
  private mergeAt = MERGE_EVERY;
  private readonly from: number;
  private readonly to: number;

  constructor(
    private readonly zones: Zones,
    private readonly stats: ImportStats,
    private readonly clock: Clock,
    window: { from: number; to: number },
  ) {
    this.from = window.from;
    this.to = window.to;
  }

  /** A DATE-TIME or DATE property value; a floating time is read in `floating`. */
  private time(raw: string, prop: Prop, floating: Zone, event: RawEvent): Time | null {
    const stamp = parseStamp(raw, prop.dateOnly);
    if (!stamp) return null;
    if (stamp.date) return { wall: stamp.day * DAY, zone: this.zones.account, date: true };
    if (stamp.utc) return { wall: stamp.wall, zone: UTC_ZONE, date: false };
    if (prop.tzid === "") return { wall: stamp.wall, zone: floating, date: false };
    const resolved = this.zones.resolve(prop.tzid);
    if (resolved.guessed) event.guessed = true;
    return { wall: stamp.wall, zone: resolved.zone, date: false };
  }

  private start(event: RawEvent): Time | null {
    return event.dtstart ? this.time(event.dtstart.value, event.dtstart, this.zones.account, event) : null;
  }

  /** DTEND as an exact distance (dates: whole days), else DURATION, else `fallback`, else a day (DATE) or nothing. */
  private length(event: RawEvent, start: Time, startInstant: number, fallback: Length | null): Length {
    if (event.dtend) {
      const end = this.time(
        event.dtend.value,
        event.dtend,
        start.date ? this.zones.account : start.zone,
        event,
      );
      if (end) {
        if (start.date && end.date)
          return { kind: "nominal", days: Math.round((end.wall - start.wall) / DAY), ms: 0 };
        return { kind: "exact", ms: end.zone.toInstant(end.wall) - startInstant };
      }
    }
    const duration = event.duration === null ? null : parseDuration(event.duration);
    if (duration) return { kind: "nominal", days: duration.days, ms: duration.ms };
    if (fallback) return fallback;
    return start.date ? { kind: "nominal", days: 1, ms: 0 } : { kind: "exact", ms: 0 };
  }

  private static end(length: Length, frame: Frame, wall: number, startInstant: number): number {
    return length.kind === "exact"
      ? startInstant + length.ms
      : frame.zone.toInstant(Math.min(wall + length.days * DAY, LAST_INSTANT + MARGIN)) + length.ms;
  }

  /** How far an instance can reach past its start, wall clocks and summer time included. */
  private static reach(length: Length): number {
    return length.kind === "exact" ? length.ms : length.days * DAY + length.ms + 3 * HOUR;
  }

  /** The start stays whole; an end the database could not store would lose it the whole calendar. */
  private keep(start: number, end: number, allDay: boolean, into: Instance[][]): void {
    if (start < this.to && end > this.from)
      (allDay ? into[1] : into[0])?.push({ start, end: Math.min(end, LAST_INSTANT) });
  }

  /**
   * One event's instances. They are merged whenever many have piled up: a file of open series makes millions, which are
   * the same few busy times again and again.
   */
  private commit(found: Instance[][]): void {
    const [timed = [], allDay = []] = found;
    // Loops, not push(...found): a call takes no more than some 100,000 arguments.
    for (const instance of timed) this.timed.push(instance);
    for (const instance of allDay) this.allDay.push(instance);
    this.stats.instances += timed.length + allDay.length;
    if (this.timed.length + this.allDay.length < this.mergeAt) return;
    const busy = this.busy();
    this.timed = busy.timed;
    this.allDay = busy.allDay;
    const kept = busy.timed.length + busy.allDay.length;
    if (kept > MAX_BUSY) throw new CalendarParseError("parse_timeout");
    this.mergeAt = kept + MERGE_EVERY;
  }

  /** The busy times so far, merged and sorted, timed and all-day apart. */
  busy(): { timed: Instance[]; allDay: Instance[] } {
    return { timed: merge(this.timed, this.clock.tick), allDay: merge(this.allDay, this.clock.tick) };
  }

  /**
   * The keys of a property list (EXDATE, RECURRENCE-ID): instants, and days for DATE values. For an all-day series a
   * time at midnight names its date as well: files write it in UTC or in the mailbox's zone, whose midnight is not ours.
   */
  private keys(props: readonly Prop[], frame: Frame, event: RawEvent, into: Keys): void {
    for (const prop of props) {
      for (const value of prop.value.split(",")) {
        this.clock.tick();
        const time = this.time(value, prop, frame.zone, event);
        if (!time) continue;
        if (time.date || (frame.date && mod(time.wall, DAY) === 0))
          into.days.add(Math.floor(time.wall / DAY));
        if (!time.date) {
          try {
            into.instants.add(time.zone.toInstant(time.wall));
          } catch (error) {
            // A time no zone can place removes nothing.
            if (!(error instanceof RangeError)) throw error;
          }
        }
      }
    }
  }

  /**
   * A series' master, or an event without recurrence: its instances in the window, less `overridden` (the instances
   * its overrides replace). Returns its length for those overrides, or null when it has none.
   */
  master(event: RawEvent, overridden: Keys): Length | null {
    const start = this.start(event);
    if (!start) {
      this.stats.skipped += 1;
      return null;
    }
    const frame: Frame = { zone: start.zone, date: start.date };
    const recurring = event.rrules.length > 0 || event.rdates.length > 0;
    // Wholly after the window, or (judged generously by its wall clocks) wholly before it: nothing to convert.
    if (!recurring && !event.free && (start.wall - MARGIN >= this.to || this.endsBefore(event, start)))
      return null;
    const startInstant = start.zone.toInstant(start.wall);
    const length = this.length(event, start, startInstant, null);
    const allDay = start.date || event.allDayFlag;
    if (Importer.end(length, frame, start.wall, startInstant) <= startInstant) {
      this.stats.skipped += 1;
      return null;
    }
    if (event.free) {
      this.stats.skipped += 1;
      return length;
    }
    const excluded = emptyKeys();
    this.keys(event.exdates, frame, event, excluded);
    const found: Instance[][] = [[], []];
    const seen = new Set<number>();
    const add = (wall: number, zone: Zone, end: number | null) => {
      this.clock.tick();
      const instant = zone.toInstant(wall);
      const day = Math.floor(wall / DAY);
      if (
        seen.has(instant) ||
        excluded.instants.has(instant) ||
        excluded.days.has(day) ||
        overridden.instants.has(instant) ||
        overridden.days.has(day)
      )
        return;
      seen.add(instant);
      this.keep(
        instant,
        end ?? Importer.end(length, { zone, date: frame.date }, wall, instant),
        allDay,
        found,
      );
    };
    add(start.wall, frame.zone, null);
    for (const text of event.rrules) {
      const rule = parseRule(text, this.clock.tick);
      if (!rule) {
        event.unsupported = true;
        continue;
      }
      const from = this.from - Importer.reach(length) - MARGIN;
      const to = this.to + MARGIN;
      expand(
        rule,
        start.wall,
        from,
        to,
        this.pastUntil(rule, frame),
        (wall) => add(wall, frame.zone, null),
        this.clock.tick,
      );
    }
    for (const prop of event.rdates) {
      for (const value of prop.value.split(",")) {
        this.clock.tick();
        const [first = "", second] = value.split("/", 2);
        const time = this.time(first, prop, frame.zone, event);
        if (!time) continue;
        let end: number | null = null;
        if (second !== undefined) {
          const until = parseStamp(second);
          const duration = until ? null : parseDuration(second);
          if (until && !until.date) end = until.utc ? until.wall : time.zone.toInstant(until.wall);
          else if (duration) end = Importer.end({ kind: "nominal", ...duration }, time, time.wall, 0);
          else continue;
        }
        add(time.wall, time.zone, end);
      }
    }
    this.commit(found);
    return length;
  }

  /** An override (RECURRENCE-ID) or a lone instance: its own times, else its series' length. */
  single(event: RawEvent, fallback: Length | null): void {
    const start = this.start(event);
    if (!start || event.free) {
      this.stats.skipped += 1;
      return;
    }
    if (start.wall - MARGIN >= this.to) return;
    const frame: Frame = { zone: start.zone, date: start.date };
    const startInstant = start.zone.toInstant(start.wall);
    const length = this.length(event, start, startInstant, fallback);
    const end = Importer.end(length, frame, start.wall, startInstant);
    if (end <= startInstant) {
      this.stats.skipped += 1;
      return;
    }
    const found: Instance[][] = [[], []];
    this.keep(startInstant, end, start.date || event.allDayFlag, found);
    this.commit(found);
  }

  /** Whether a lone event surely ends before the window, judged from wall clocks with room for any offset. */
  private endsBefore(event: RawEvent, start: Time): boolean {
    let endWall = start.wall + DAY;
    const end = event.dtend ? parseStamp(event.dtend.value, event.dtend.dateOnly) : null;
    const duration = event.duration === null ? null : parseDuration(event.duration);
    if (end) endWall = end.date ? end.day * DAY : end.wall;
    else if (duration) endWall = start.wall + duration.days * DAY + duration.ms;
    return Math.max(endWall, start.wall) + 2 * MARGIN <= this.from;
  }

  private pastUntil(rule: Rule, frame: Frame): (wall: number) => boolean {
    const until = rule.until;
    if (!until) return () => false;
    if (until.kind === "date") return (wall) => Math.floor(wall / DAY) > until.day;
    if (until.kind === "local") return (wall) => wall > until.wall;
    return (wall) =>
      wall < until.at - MARGIN
        ? false
        : wall > until.at + MARGIN
          ? true
          : frame.zone.toInstant(wall) > until.at;
  }

  /** One UID's VEVENTs: the series (masters), then the overrides, which replace the instances they name. */
  group(masters: readonly RawEvent[], overrides: readonly RawEvent[]): void {
    const anchor = masters[0] ? this.start(masters[0]) : null;
    const frame: Frame = anchor
      ? { zone: anchor.zone, date: anchor.date }
      : { zone: this.zones.account, date: false };
    const overridden = emptyKeys();
    for (const override of overrides)
      if (override.recurrenceId) this.keys([override.recurrenceId], frame, override, overridden);
    let fallback: Length | null = null;
    for (const master of masters)
      fallback = this.guard(master, () => this.master(master, overridden)) ?? fallback;
    for (const override of overrides) this.guard(override, () => this.single(override, fallback));
  }

  /** Runs one event's work, the clock looked at first; a date no zone can place (a RangeError) skips that event alone. */
  guard<T>(event: RawEvent, work: () => T): T | null {
    this.clock.check();
    try {
      return work();
    } catch (error) {
      if (error instanceof RangeError) {
        this.stats.skipped += 1;
        event.guessed = false;
        return null;
      }
      throw error;
    }
  }
}

/** Overlapping or touching instances become one; sorted by start. Sorting is the longest loop of all: it ticks as well. */
function merge(instances: Instance[], tick: Tick): Instance[] {
  const sorted = [...instances].sort((a, b) => {
    tick();
    return a.start - b.start || a.end - b.end;
  });
  const merged: Instance[] = [];
  for (const instance of sorted) {
    const last = merged[merged.length - 1];
    if (last && instance.start <= last.end) last.end = Math.max(last.end, instance.end);
    else merged.push({ ...instance });
  }
  return merged;
}

/**
 * The busy spans of an iCalendar file inside [windowFrom, windowTo) (ADR 0110 §13; spec B.3). Throws
 * CalendarParseError `not_calendar` or `parse_timeout`, and a RangeError for an account zone that is not one.
 */
export function parseBusy(text: string, options: ParseOptions): { spans: BusySpan[]; stats: ImportStats } {
  const now = options.now ?? Date.now;
  const clock = new Clock(now, options.deadline ?? now() + CALENDAR_PARSE_MS);
  if (!isTimeZone(options.zone))
    throw new RangeError("parseBusy: the account's zone is not an IANA time zone");
  const from = options.windowFrom.getTime();
  const to = options.windowTo.getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) throw new RangeError("parseBusy: the window is not two dates");
  const maxSpans = Math.max(0, Math.floor(options.maxSpans ?? CALENDAR_DEFAULT_MAX_SPANS));

  const { events, zones } = readFile(text, clock);
  clock.check();

  const stats: ImportStats = {
    events: events.length,
    instances: 0,
    skipped: 0,
    unsupported: 0,
    zoneGuessed: 0,
    truncated: false,
  };
  const importer = new Importer(new Zones(options.zone, zones, clock.tick), stats, clock, { from, to });

  const groups = new Map<string, { masters: RawEvent[]; overrides: RawEvent[] }>();
  for (const event of events) {
    const uid = event.uid?.trim() ?? "";
    if (uid !== "" && options.ownIds.has(uid.toLowerCase())) {
      stats.skipped += 1;
      continue;
    }
    if (uid === "") {
      if (event.recurrenceId) importer.guard(event, () => importer.single(event, null));
      else importer.guard(event, () => importer.master(event, emptyKeys()));
      continue;
    }
    let group = groups.get(uid);
    if (!group) {
      group = { masters: [], overrides: [] };
      groups.set(uid, group);
    }
    (event.recurrenceId ? group.overrides : group.masters).push(event);
  }
  for (const { masters, overrides } of groups.values()) importer.group(masters, overrides);
  clock.check();

  for (const event of events) {
    if (event.guessed) stats.zoneGuessed += 1;
    if (event.unsupported) stats.unsupported += 1;
  }

  const { timed, allDay } = importer.busy();
  const spans = [
    ...timed.map((instance) => ({ ...instance, allDay: false })),
    ...allDay.map((instance) => ({ ...instance, allDay: true })),
  ].sort((a, b) => a.start - b.start || Number(a.allDay) - Number(b.allDay) || a.end - b.end);
  stats.truncated = spans.length > maxSpans;
  return {
    spans: spans.slice(0, maxSpans).map((span) => ({
      start: new Date(span.start).toISOString(),
      end: new Date(span.end).toISOString(),
      allDay: span.allDay,
    })),
    stats,
  };
}
