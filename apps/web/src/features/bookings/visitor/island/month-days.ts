import { formatWeekday } from "@/features/bookings/format";
import { addDays, formatterIn, weekdayOf, type Day, type IsoWeekday } from "@/lib/time/zoned-core";

/** 2024-01-01 was a Monday: the seven days from it name the weekdays, Monday first (the kit Calendar's ISO order). */
const MONDAY_FIRST = Array.from({ length: 7 }, (_, index) => `2024-01-0${String(index + 1)}`);

/** The month grid's column heads, Monday first: `short` in de and en, `narrow` in ar (format.ts). */
export const weekdayHeads = (locale: string): string[] => MONDAY_FIRST.map((day) => formatWeekday(locale, day));

/** The full weekday names, Monday first, for screen readers. */
export const weekdayNames = (locale: string): string[] => MONDAY_FIRST.map((day) => formatterIn(locale, "UTC", { weekday: "long" }).format(new Date(`${day}T12:00:00Z`)));

/** The month `step` months from `month` (`YYYY-MM`). */
export function shiftMonthOf(month: string, step: number): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  const index = year * 12 + (number - 1) + step;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/**
 * The seven days of the week that holds `day`, from the week's first day `start` (as `weekOf` in features/bookings/
 * week.ts, which the island does not import: its default-week helpers carry the zone table).
 */
export function weekDays(day: Day, start: IsoWeekday): Day[] {
  const first = addDays(day, -(((weekdayOf(day) || 7) - start + 7) % 7));
  return Array.from({ length: 7 }, (_, index) => addDays(first, index));
}
