/**
 * Calendar days without a clock or a zone, for the kit's `Calendar` (ADR 0127, D2.2). A day is `YYYY-MM-DD` and a
 * month `YYYY-MM`, as the booking flow's addresses carry them (`?day=2027-03-28`); which day "today" is, and in which
 * zone, is the caller's business (apps/web `lib/time/zoned.ts`). Everything here is proleptic Gregorian and runs on
 * UTC dates, so no daylight-saving change can move a day.
 */

/** A day of the calendar, `YYYY-MM-DD`. */
export type CalendarDay = string;
/** A month of the calendar, `YYYY-MM`. */
export type CalendarMonth = string;
/** An ISO weekday: 1 is Monday, 7 is Sunday (`Intl.Locale` week info and apps/web `weekStart()` speak it). */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

/** The UTC date at midnight of a day. Throws on anything that is not a real `YYYY-MM-DD`. */
function utc(day: CalendarDay): Date {
  const match = DAY.exec(day);
  if (!match) throw new RangeError(`Not a calendar day: ${day}`);
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  // Date.UTC treats 0–99 as 1900–1999; set the full year again.
  date.setUTCFullYear(y);
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) throw new RangeError(`Not a calendar day: ${day}`);
  return date;
}

const dayOf = (date: Date): CalendarDay => `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

/** Whether `day` is a real `YYYY-MM-DD` (no 30 February). */
export function isCalendarDay(day: string): boolean {
  try {
    utc(day);
    return true;
  } catch {
    return false;
  }
}

/** The day `days` after `day` (negative: before). */
export function shiftDay(day: CalendarDay, days: number): CalendarDay {
  return dayOf(new Date(utc(day).getTime() + days * MS_PER_DAY));
}

/** The ISO weekday of a day (1 Monday … 7 Sunday). */
export function isoWeekday(day: CalendarDay): Weekday {
  return (((utc(day).getUTCDay() + 6) % 7) + 1) as Weekday;
}

/** The month a day lies in. */
export const monthOfDay = (day: CalendarDay): CalendarMonth => day.slice(0, 7);

function monthParts(month: CalendarMonth): [number, number] {
  const match = MONTH.exec(month);
  const year = Number(match?.[1]);
  const index = Number(match?.[2]);
  if (!match || index < 1 || index > 12) throw new RangeError(`Not a calendar month: ${month}`);
  return [year, index];
}

/** The number of days in a month (28 to 31). */
export function daysInMonth(month: CalendarMonth): number {
  const [year, index] = monthParts(month);
  return [31, year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][index - 1] ?? 30;
}

/** The month `months` after `month` (negative: before). */
export function shiftMonth(month: CalendarMonth, months: number): CalendarMonth {
  const [year, index] = monthParts(month);
  const total = year * 12 + (index - 1) + months;
  return `${pad(Math.floor(total / 12), 4)}-${pad((((total % 12) + 12) % 12) + 1)}`;
}

/** The same day of the month `months` later, or that month's last day when it is shorter (31 January → 28 February). */
export function shiftDayByMonths(day: CalendarDay, months: number): CalendarDay {
  const month = shiftMonth(monthOfDay(day), months);
  const date = Math.min(Number(day.slice(8, 10)), daysInMonth(month));
  return `${month}-${pad(date)}`;
}

/** The seven ISO weekdays in the order a week is drawn when it starts on `weekStart` (Saturday: Sa Su Mo … Fr). */
export function weekdayOrder(weekStart: Weekday): Weekday[] {
  return Array.from({ length: 7 }, (_, offset) => ((((weekStart - 1 + offset) % 7) + 1) as Weekday));
}

/** The first day of the week that holds `day`. */
export function startOfWeek(day: CalendarDay, weekStart: Weekday): CalendarDay {
  return shiftDay(day, -((isoWeekday(day) - weekStart + 7) % 7));
}

/**
 * A month as the rows of a table: each row one week from `weekStart`, each cell a day of the month or `null` before
 * the first and after the last (another month's days are not drawn: a date grid shows one month).
 */
export function monthWeeks(month: CalendarMonth, weekStart: Weekday): (CalendarDay | null)[][] {
  const first = `${month}-01`;
  const lead = (isoWeekday(first) - weekStart + 7) % 7;
  const length = daysInMonth(month);
  const cells: (CalendarDay | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length }, (_, index) => `${month}-${pad(index + 1)}`)];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
}

/** The keys of the date grid (WAI-ARIA APG, "Date Picker Dialog"). */
export const CALENDAR_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"] as const;
export type CalendarKey = (typeof CALENDAR_KEYS)[number];
export const isCalendarKey = (key: string): key is CalendarKey => (CALENDAR_KEYS as readonly string[]).includes(key);

export interface CalendarMoveOptions {
  /** Right to left (Arabic): the arrow that points to the start of the line goes forward in time. */
  rtl: boolean;
  weekStart: Weekday;
  /** With Shift, PageUp and PageDown move a year. */
  shiftKey?: boolean | undefined;
}

/**
 * The keyboard model of the date grid: the day a key moves the focus to (APG date grid).
 *
 * - The left and right arrows move one day along the line, so they swap in Arabic: there ← is the next day.
 * - Up and down move one week; Home and End go to the first and last day of the focused week's row (whichever side
 *   of the screen that is), held to the day's month: a row that starts or ends in blank cells ends at the 1st or the
 *   month's last day, so Home and End never turn the month.
 * - PageUp and PageDown move a month (the same date, or the month's last day), with Shift a year.
 */
export function calendarMove(day: CalendarDay, key: CalendarKey, { rtl, weekStart, shiftKey = false }: CalendarMoveOptions): CalendarDay {
  switch (key) {
    case "ArrowRight":
      return shiftDay(day, rtl ? -1 : 1);
    case "ArrowLeft":
      return shiftDay(day, rtl ? 1 : -1);
    case "ArrowDown":
      return shiftDay(day, 7);
    case "ArrowUp":
      return shiftDay(day, -7);
    case "Home": {
      const first = `${monthOfDay(day)}-01`;
      const start = startOfWeek(day, weekStart);
      return start < first ? first : start;
    }
    case "End": {
      const last = `${monthOfDay(day)}-${pad(daysInMonth(monthOfDay(day)))}`;
      const end = shiftDay(startOfWeek(day, weekStart), 6);
      return end > last ? last : end;
    }
    case "PageUp":
      return shiftDayByMonths(day, shiftKey ? -12 : -1);
    case "PageDown":
      return shiftDayByMonths(day, shiftKey ? 12 : 1);
  }
}

/** `day` held inside `[min, max]` (either end may be open). Days compare as strings. */
export function clampDay(day: CalendarDay, min?: CalendarDay, max?: CalendarDay): CalendarDay {
  if (min !== undefined && day < min) return min;
  if (max !== undefined && day > max) return max;
  return day;
}
