/**
 * The core of zoned.ts: wall clocks, days, offsets and pinned formatters in any IANA time zone, with the platform's own
 * zone data (`Intl`). zoned.ts re-exports it (all but `splitDay`, its own helper) with the rest (wall clock to instant,
 * ranges, the week's first day); code that runs in the browser and must stay small imports from here, so those stay
 * out of its chunk (the booking flow's island and format.ts, ADR 0110 §19: a bundler keeps a module whole).
 */

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export type Day = string;

/** ISO weekday numbers: 1 Monday … 6 Saturday, 7 Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/**
 * A bare UTC offset ("+01:00", "-0500"): newer engines take it as a `timeZone`, but it is no zone (it knows no summer
 * time), so it is refused. Every other name is the platform's to judge, legacy links included (EST5EDT, W-SU, GB-Eire,
 * which a device can report as its own zone).
 */
const OFFSET = /^\s*[+-]/;
/** One formatter a zone, whatever the case it is written in: a visitor's zone is unchecked, and a formatter stays. */
const clockFormatters = new Map<string, Intl.DateTimeFormat>();

function clockFormatter(zone: string): Intl.DateTimeFormat {
  const key = zone.toLowerCase();
  let formatter = clockFormatters.get(key);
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
    clockFormatters.set(key, formatter);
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

/** A day's year, month (1–12) and date. */
export function splitDay(day: Day): { year: number; month: number; date: number } {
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
