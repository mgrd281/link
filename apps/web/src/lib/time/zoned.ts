/**
 * Calendar days and wall clocks in any IANA time zone, with the platform's own zone data (`Intl`, no date library), so
 * the booking engine (ADR 0110 §6), the e-mails and the page service's Berlin dates (features/payments/delivery.ts)
 * share one set of rules. Pure and the same on the server and in the browser.
 *
 * - A day is `YYYY-MM-DD` in a zone; an instant is a `Date`.
 * - A wall clock that does not exist (the hour skipped when summer time starts) or exists twice (the hour repeated when
 *   it ends) is named, never guessed silently: `wallToInstant` says `gap` or `overlap`.
 * - Formatters are pinned: Gregorian calendar and Latin digits in every language, 24 hours in German and Arabic, and
 *   English by its region (12 hours in the US, 24 in Britain).
 */

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export type Day = string;

export interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** "exact": the wall clock happens once; "gap": it never happens (moved forward by the gap); "overlap": it happens twice. */
export type WallStatus = "exact" | "gap" | "overlap";

export interface ZonedInstant {
  /** The answer: the instant itself; in a gap the wall clock moved forward by the gap's length; in an overlap the earlier one. */
  instant: Date;
  status: WallStatus;
  /** In an overlap the first of the two instants; otherwise `instant`. */
  earlier: Date;
  /** In an overlap the second of the two instants; otherwise `instant`. */
  later: Date;
}

/**
 * A bare UTC offset ("+01:00", "-0500"): newer engines take it as a `timeZone`, but it is no zone (it knows no summer
 * time), so it is refused. Every other name is the platform's to judge, legacy links included (EST5EDT, W-SU, GB-Eire,
 * which a device can report as its own zone).
 */
const OFFSET = /^\s*[+-]/;
const clockFormatters = new Map<string, Intl.DateTimeFormat>();

function clockFormatter(zone: string): Intl.DateTimeFormat {
  let formatter = clockFormatters.get(zone);
  if (!formatter) {
    if (zone.trim() === "" || OFFSET.test(zone)) throw new RangeError(`Not an IANA time zone: ${zone}`);
    // Intl throws a RangeError for a name it does not know: that is the answer.
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    clockFormatters.set(zone, formatter);
  }
  return formatter;
}

/** Whether `zone` names an IANA time zone this platform knows ("Europe/Berlin", "UTC"); offsets like "+01:00" are not zones. */
export function isTimeZone(zone: string): boolean {
  try {
    clockFormatter(zone);
    return true;
  } catch {
    return false;
  }
}

/** The wall clock in `zone` at an instant. */
export function wallClock(zone: string, at: Date): WallClock {
  const parts = clockFormatter(zone).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

const pad = (value: number, length = 2) => String(value).padStart(length, "0");
const isoDay = (year: number, month: number, day: number): Day => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

function splitDay(day: Day): { year: number; month: number; date: number } {
  const [year = Number.NaN, month = Number.NaN, date = Number.NaN] = day.split("-").map(Number);
  return { year, month, date };
}

/** The calendar day in `zone` of an instant. */
export function dayIn(zone: string, at: Date): Day {
  const clock = wallClock(zone, at);
  return isoDay(clock.year, clock.month, clock.day);
}

/** Minutes `zone` is ahead of UTC at an instant (Berlin: 60 in winter, 120 in summer; Kolkata 330; São Paulo −180). */
export function offsetMinutes(zone: string, at: Date): number {
  const clock = wallClock(zone, at);
  const wall = Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second);
  return Math.round((wall - Math.floor(at.getTime() / 1000) * 1000) / MINUTE_MS);
}

/**
 * The instant a wall clock in `zone` shows `hour:minute` on a day (month 1–12). Two passes, one per candidate offset:
 * the zone's offset a day before and a day after that wall clock (every zone changes its offset at most once within
 * two days). Each candidate that maps back to the same wall clock is an answer: none is a gap, two are an overlap.
 * Throws a RangeError for a date or time that is not one (29 February 2027, 24:00).
 */
export function wallToInstant(zone: string, year: number, month: number, day: number, hour: number, minute = 0): ZonedInstant {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(wall);
  const valid =
    [year, month, day, hour, minute].every(Number.isInteger) &&
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day &&
    hour >= 0 &&
    hour < 24 &&
    minute >= 0 &&
    minute < 60;
  if (!valid) throw new RangeError(`Not a wall clock: ${String(year)}-${String(month)}-${String(day)} ${String(hour)}:${String(minute)}`);
  const before = offsetMinutes(zone, new Date(wall - DAY_MS));
  const after = offsetMinutes(zone, new Date(wall + DAY_MS));
  const found = [...new Set([before, after])]
    .map((offset) => wall - offset * MINUTE_MS)
    .filter((candidate) => candidate + offsetMinutes(zone, new Date(candidate)) * MINUTE_MS === wall)
    .sort((a, b) => a - b);
  const first = found[0];
  const last = found[found.length - 1];
  if (first === undefined || last === undefined) {
    // In the gap: read the wall clock with the offset before it, which lands as far past the gap as the time was in it.
    const instant = new Date(wall - before * MINUTE_MS);
    return { instant, status: "gap", earlier: instant, later: instant };
  }
  return { instant: new Date(first), status: first === last ? "exact" : "overlap", earlier: new Date(first), later: new Date(last) };
}

/** When a day begins in `zone`: midnight, or the first minute after a gap at midnight (Cairo, 30 April 2027: 01:00). */
export function startOfDayIn(zone: string, day: Day): Date {
  const { year, month, date } = splitDay(day);
  return wallToInstant(zone, year, month, date, 0, 0).instant;
}

/** A calendar day plus `days` (negative goes back). */
export function addDays(day: Day, days: number): Day {
  const { year, month, date } = splitDay(day);
  return new Date(Date.UTC(year, month - 1, date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The day of the week, 0 Sunday … 6 Saturday (as `Date.getUTCDay`). */
export function weekdayOf(day: Day): number {
  const { year, month, date } = splitDay(day);
  return new Date(Date.UTC(year, month - 1, date)).getUTCDay();
}

/**
 * A locale with its pins: Gregorian calendar, Latin digits, and 24 hours for German and Arabic; English keeps its
 * region's hour cycle. The visitor's own extensions (`-u-ca-islamic`, `-u-nu-arab`, `-u-hc-h12`) never win.
 */
export function pinnedLocale(locale: string): string {
  try {
    const base = new Intl.Locale(locale);
    const options: Intl.LocaleOptions = { calendar: "gregory", numberingSystem: "latn" };
    if (base.language !== "en") options.hourCycle = "h23";
    return new Intl.Locale(base.baseName, options).toString();
  } catch {
    return pinnedLocale("de");
  }
}

const displayFormatters = new Map<string, Intl.DateTimeFormat>();

/** A pinned formatter for `locale` in `zone` (cached). */
export function formatterIn(locale: string, zone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  clockFormatter(zone);
  const key = `${locale}|${zone}|${JSON.stringify(options)}`;
  let formatter = displayFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(pinnedLocale(locale), { ...options, timeZone: zone });
    displayFormatters.set(key, formatter);
  }
  return formatter;
}

const RANGE: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" };

/** "Fr., 31. Dez., 10:00–11:30" — an appointment from `start` to `end` as the clock in `zone` shows it. */
export function formatRangeIn(locale: string, zone: string, start: Date, end: Date, options: Intl.DateTimeFormatOptions = RANGE): string {
  return formatterIn(locale, zone, options).formatRange(start, end);
}

/** ISO weekday numbers: 1 Monday … 6 Saturday, 7 Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * Regions whose first day of the week we pin, so the Calendar does not move with a platform's data and the server
 * and every browser draw the same week (a client component renders it on both: a different answer is a hydration
 * mismatch). Every language Linkyo serves lands here through its likeliest region (de → DE, en → US, ar → EG), and so
 * do the regions its visitors most often name: Germany, Austria and Switzerland start on Monday, the US on Sunday,
 * Britain and Ireland on Monday, Egypt on Saturday, Saudi Arabia on Sunday, the Emirates on Monday (their week moved
 * in 2022). Only a region outside the table asks the platform (`Intl.Locale` week info), else Monday.
 */
const WEEK_START: Readonly<Record<string, IsoWeekday>> = { DE: 1, AT: 1, CH: 1, US: 7, GB: 1, IE: 1, EG: 6, SA: 7, AE: 1 };

interface WeekInfoLocale {
  getWeekInfo?: () => { firstDay: number };
  weekInfo?: { firstDay: number };
}

/** The first day of the week in `locale` (its region, else the language's likeliest region); Monday when unknown. */
export function weekStart(locale: string): IsoWeekday {
  try {
    const tag = new Intl.Locale(locale);
    const region = tag.maximize().region ?? "";
    const pinned = WEEK_START[region];
    if (pinned) return pinned;
    const info = tag as unknown as WeekInfoLocale;
    const firstDay = info.getWeekInfo?.().firstDay ?? info.weekInfo?.firstDay;
    return firstDay !== undefined && firstDay >= 1 && firstDay <= 7 ? (firstDay as IsoWeekday) : 1;
  } catch {
    return 1;
  }
}
