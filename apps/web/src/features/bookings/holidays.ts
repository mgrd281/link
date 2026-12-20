/**
 * The public holidays of each German state, computed for any year from fixed dates and the Easter computus (ADR 0110
 * §6): never stored, so next year's appear by themselves. The same rules as the SQL function public.booking_holidays
 * (supabase/migrations/20261220100000_bookings.sql), which closes the slots; this side draws the calendar and Zeiten's
 * list. `__fixtures__/holidays.json` (2026–2035, all 16 states) is this file's output, and pgTAP compares SQL's with
 * it (scripts/bookings-fixtures.mjs), so a change lands on both sides in one commit.
 *
 * `partial` marks holidays kept only in parts of a state (Fronleichnam in parts of Saxony and Thuringia, Mariä
 * Himmelfahrt in Bavaria's Catholic-majority municipalities, Augsburg's Hohes Friedensfest): open unless the creator
 * closes them. Statewide ones are closed unless opened (`booking_holiday_overrides.open`). Names are keys the interface
 * translates. Other regions have none in wave 1 (Austria and Switzerland later; time off covers them).
 */
import { addDays, type Day } from "@/lib/time/zoned";

export const HOLIDAY_REGIONS = [
  "DE-BW",
  "DE-BY",
  "DE-BE",
  "DE-BB",
  "DE-HB",
  "DE-HH",
  "DE-HE",
  "DE-MV",
  "DE-NI",
  "DE-NW",
  "DE-RP",
  "DE-SL",
  "DE-SN",
  "DE-ST",
  "DE-SH",
  "DE-TH",
] as const;

export type HolidayRegion = (typeof HOLIDAY_REGIONS)[number];

export type HolidayName =
  | "neujahr"
  | "heilige_drei_koenige"
  | "frauentag"
  | "karfreitag"
  | "ostersonntag"
  | "ostermontag"
  | "tag_der_arbeit"
  | "tag_der_befreiung"
  | "christi_himmelfahrt"
  | "pfingstsonntag"
  | "pfingstmontag"
  | "fronleichnam"
  | "augsburger_friedensfest"
  | "mariae_himmelfahrt"
  | "weltkindertag"
  | "tag_der_deutschen_einheit"
  | "reformationstag"
  | "allerheiligen"
  | "buss_und_bettag"
  | "erster_weihnachtstag"
  | "zweiter_weihnachtstag";

export interface Holiday {
  day: Day;
  name: HolidayName;
  partial: boolean;
}

export function isHolidayRegion(region: string | null | undefined): region is HolidayRegion {
  return (HOLIDAY_REGIONS as readonly string[]).includes(region ?? "");
}

const pad = (value: number) => String(value).padStart(2, "0");
const date = (year: number, month: number, day: number): Day => `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;

/** Easter Sunday of a Gregorian year (the anonymous computus of Meeus, Jones and Butcher), as SQL's booking_easter. */
export function easterSunday(year: number): Day {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return date(year, month, day);
}

interface Rule {
  name: HolidayName;
  /** The date in a year. */
  on: (year: number, easter: Day) => Day | null;
  partial?: boolean;
  /** Null: every state. */
  regions?: readonly HolidayRegion[];
  /** The first year it is kept. */
  since?: number;
}

const fixed = (month: number, day: number) => (year: number) => date(year, month, day);
const fromEaster = (days: number) => (_year: number, easter: Day) => addDays(easter, days);

/** Buß- und Bettag: the Wednesday before 23 November. */
function repentanceDay(year: number): Day {
  const isoWeekday = new Date(Date.UTC(year, 10, 22)).getUTCDay() || 7;
  return addDays(date(year, 11, 22), -((isoWeekday - 3 + 7) % 7));
}

/** The rules, in the order of booking_holidays' candidates. */
const RULES: readonly Rule[] = [
  { name: "neujahr", on: fixed(1, 1) },
  { name: "heilige_drei_koenige", on: fixed(1, 6), regions: ["DE-BW", "DE-BY", "DE-ST"] },
  { name: "frauentag", on: fixed(3, 8), regions: ["DE-BE"], since: 2019 },
  { name: "frauentag", on: fixed(3, 8), regions: ["DE-MV"], since: 2023 },
  { name: "karfreitag", on: fromEaster(-2) },
  { name: "ostersonntag", on: fromEaster(0), regions: ["DE-BB"] },
  { name: "ostermontag", on: fromEaster(1) },
  { name: "tag_der_arbeit", on: fixed(5, 1) },
  { name: "tag_der_befreiung", on: (year) => (year === 2020 || year === 2025 ? date(year, 5, 8) : null), regions: ["DE-BE"] },
  { name: "christi_himmelfahrt", on: fromEaster(39) },
  { name: "pfingstsonntag", on: fromEaster(49), regions: ["DE-BB"] },
  { name: "pfingstmontag", on: fromEaster(50) },
  { name: "fronleichnam", on: fromEaster(60), regions: ["DE-BW", "DE-BY", "DE-HE", "DE-NW", "DE-RP", "DE-SL"] },
  { name: "fronleichnam", on: fromEaster(60), partial: true, regions: ["DE-SN", "DE-TH"] },
  { name: "augsburger_friedensfest", on: fixed(8, 8), partial: true, regions: ["DE-BY"] },
  { name: "mariae_himmelfahrt", on: fixed(8, 15), regions: ["DE-SL"] },
  { name: "mariae_himmelfahrt", on: fixed(8, 15), partial: true, regions: ["DE-BY"] },
  { name: "weltkindertag", on: fixed(9, 20), regions: ["DE-TH"], since: 2019 },
  { name: "tag_der_deutschen_einheit", on: fixed(10, 3), since: 1990 },
  { name: "reformationstag", on: fixed(10, 31), regions: ["DE-BB", "DE-MV", "DE-SN", "DE-ST", "DE-TH"] },
  { name: "reformationstag", on: fixed(10, 31), regions: ["DE-HB", "DE-HH", "DE-NI", "DE-SH"], since: 2018 },
  // The 500th anniversary: once, in the states that do not keep it every year.
  { name: "reformationstag", on: (year) => (year === 2017 ? date(year, 10, 31) : null), regions: ["DE-BW", "DE-BY", "DE-BE", "DE-HE", "DE-NW", "DE-RP", "DE-SL"] },
  { name: "allerheiligen", on: fixed(11, 1), regions: ["DE-BW", "DE-BY", "DE-NW", "DE-RP", "DE-SL"] },
  { name: "buss_und_bettag", on: repentanceDay, regions: ["DE-SN"] },
  { name: "erster_weihnachtstag", on: fixed(12, 25) },
  { name: "zweiter_weihnachtstag", on: fixed(12, 26) },
];

/** A state's holidays from `fromDay` to `toDay` (both included), by day and then name; none for any other region. */
export function holidaysBetween(region: string | null | undefined, fromDay: Day, toDay: Day): Holiday[] {
  if (!isHolidayRegion(region) || toDay < fromDay) return [];
  const found: Holiday[] = [];
  for (let year = Number(fromDay.slice(0, 4)); year <= Number(toDay.slice(0, 4)); year++) {
    const easter = easterSunday(year);
    for (const rule of RULES) {
      if (rule.regions && !rule.regions.includes(region)) continue;
      if (rule.since !== undefined && year < rule.since) continue;
      const day = rule.on(year, easter);
      if (day !== null && day >= fromDay && day <= toDay) found.push({ day, name: rule.name, partial: rule.partial ?? false });
    }
  }
  // Code-unit order, as SQL's `order by day, name collate "C"` in the pgTAP comparison.
  return found.sort((a, b) => (a.day === b.day ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.day < b.day ? -1 : 1));
}

/**
 * Whether a holiday closes the day: a statewide one unless the creator opened it (`open === true`), a partial one only
 * once the creator closed it (`open === false`); `open` is the date's `booking_holiday_overrides.open`, if any.
 */
export function holidayClosed(holiday: Pick<Holiday, "partial">, open: boolean | undefined): boolean {
  return holiday.partial ? open === false : open !== true;
}
