/**
 * Weeks for bookings (ADR 0110 §6): the first day of the week, which orders the date strip and the month grid
 * (lib/time/zoned.ts `weekStart`: Monday for de, Saturday for ar-EG, Monday for ar-AE), and the week a new account
 * starts with on its first hours screen. The presets are "Mo–Fr", "Mo–Sa" and "So–Do" (and "Eigene"), preselected from
 * the weekend of the browser language's region, else of the country of the browser's zone (zone-names.ts), else Mo–Fr;
 * times 9–17. Pure: the same on the server and in the browser.
 */
import { addDays, weekdayOf, weekStart, type Day, type IsoWeekday } from "@/lib/time/zoned";

import { zoneCountry } from "./zone-names";

export { weekStart };

export type WeekPreset = "mo-fr" | "mo-sa" | "su-th";

export const WEEK_PRESETS: Readonly<Record<WeekPreset, readonly IsoWeekday[]>> = {
  "mo-fr": [1, 2, 3, 4, 5],
  "mo-sa": [1, 2, 3, 4, 5, 6],
  "su-th": [7, 1, 2, 3, 4],
};

/** The preset's hours, 9 to 17, in minutes of the day (booking_hours rows). */
export function presetHours(preset: WeekPreset): { weekday: IsoWeekday; start: number; end: number }[] {
  return WEEK_PRESETS[preset].map((weekday) => ({ weekday, start: 540, end: 1020 }));
}

/** The ISO weekday of a calendar day: 1 Monday … 7 Sunday. */
export function isoWeekday(day: Day): IsoWeekday {
  return (weekdayOf(day) || 7) as IsoWeekday;
}

/** The seven weekdays from `start` on. */
export function orderedWeekdays(start: IsoWeekday): IsoWeekday[] {
  return Array.from({ length: 7 }, (_, index) => (((start - 1 + index) % 7) + 1) as IsoWeekday);
}

/** The seven days of the week that holds `day`, from the week's first day `start`. */
export function weekOf(day: Day, start: IsoWeekday): Day[] {
  const first = addDays(day, -((isoWeekday(day) - start + 7) % 7));
  return Array.from({ length: 7 }, (_, index) => addDays(first, index));
}

/**
 * Weekends we pin, so a platform's data never changes a creator's default (CLDR's; the Emirates moved theirs to
 * Saturday and Sunday in 2022). A region outside the table asks the platform (`Intl.Locale` week info), else Saturday
 * and Sunday.
 */
const WEEKENDS: Readonly<Record<string, readonly IsoWeekday[]>> = {
  ...Object.fromEntries(["BH", "DZ", "EG", "IL", "IQ", "JO", "KW", "LY", "OM", "PS", "QA", "SA", "SD", "SY", "YE"].map((region) => [region, [5, 6] as const])),
  IR: [5],
  AF: [4, 5],
  IN: [7],
  UG: [7],
  AE: [6, 7],
  DE: [6, 7],
  AT: [6, 7],
  CH: [6, 7],
};

interface WeekInfoLocale {
  getWeekInfo?: () => { weekend?: number[] };
  weekInfo?: { weekend?: number[] };
}

/** The weekend days of a region (ISO weekdays). */
export function weekendOf(region: string): IsoWeekday[] {
  const pinned = WEEKENDS[region.toUpperCase()];
  if (pinned) return [...pinned];
  try {
    const locale = new Intl.Locale(`und-${region}`) as unknown as WeekInfoLocale;
    const weekend = locale.getWeekInfo?.().weekend ?? locale.weekInfo?.weekend;
    if (weekend && weekend.length > 0 && weekend.every((day) => Number.isInteger(day) && day >= 1 && day <= 7)) return weekend as IsoWeekday[];
  } catch {
    // Not a region: the default below.
  }
  return [6, 7];
}

function presetFor(weekend: readonly IsoWeekday[]): WeekPreset {
  if (weekend.includes(5)) return "su-th";
  if (weekend.length === 1 && weekend[0] === 7) return "mo-sa";
  return "mo-fr";
}

/** The region a language tag names itself ("ar-SA" → "SA"); none for a bare language ("ar"). */
function regionOf(language: string | undefined): string | undefined {
  if (!language) return undefined;
  try {
    return new Intl.Locale(language).region;
  } catch {
    return undefined;
  }
}

/** The preset a new account's first hours screen preselects, from the browser's language and zone. */
export function defaultWeek({ language, zone }: { language?: string | undefined; zone?: string | undefined }): WeekPreset {
  const region = regionOf(language) ?? (zone ? zoneCountry(zone) : null) ?? undefined;
  return region ? presetFor(weekendOf(region)) : "mo-fr";
}
