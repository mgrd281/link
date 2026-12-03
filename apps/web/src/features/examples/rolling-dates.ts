import type { Block, Page } from "@linkyo/blocks";
import { eventDayEnd, firstOpenDay } from "@linkyo/blocks/events";

/**
 * Fictional show dates roll forward (ADR 0097): an example or prototype never runs out of shows and never shows a past
 * date, without a redeploy. Past events leave every page by themselves (`@linkyo/blocks/events`), so a fictional page
 * whose dates stood still would lose its events section as the calendar moves on.
 *
 * Each events block of a fictional page moves by the fewest whole units that bring its earliest show to a day that has
 * not ended, every show of the block by the same amount:
 * - **weeks** for the gallery examples, the journalist and the Laufbahn applicants (`previewPage` when the preview is a
 *   `sample`): a multiple of 7 days keeps every weekday ("Speedrun Tuesday" stays a Tuesday), never clamps and keeps
 *   the stored order;
 * - **months** for the `/directions` sample and its long-lists prototype (`loadSamplePage`, `?page=long-lists`): every
 *   show keeps its month relative to the others, so the month tabs stay as authored.
 *
 * Pure and deterministic for a given `now`: a route computes one `now` and passes it to the loader and the renderer, so
 * both agree. Real people's pages (prepared pages, concept pages) never roll: their dates are facts. Titles and show
 * names must stay true on any date ("sample words" in rolling-dates.test.ts): no year, relative time, holiday or season.
 * UTC arithmetic only, so no result depends on the server's or the browser's time zone.
 */

export type RollUnit = "week" | "month";

const DAY_MS = 86_400_000;

/** The UTC midnight (ms) of a real YYYY-MM-DD day (the events rule's own check), or null for anything else. */
function dayStart(day: string): number | null {
  return eventDayEnd(day) === null ? null : Date.parse(`${day}T00:00:00Z`);
}

/** A UTC calendar date as YYYY-MM-DD (setUTCFullYear, so a year below 100 is not read as 19xx). */
function isoDay(year: number, month: number, day: number): string {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date.toISOString().slice(0, 10);
}

/** Adds whole days to a YYYY-MM-DD day (UTC arithmetic). Anything that is not a real day is returned as it is. */
export function addDays(day: string, days: number): string {
  const start = dayStart(day);
  if (start === null) return day;
  const date = new Date(start + days * DAY_MS);
  return isoDay(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/**
 * Adds whole months to a YYYY-MM-DD day, keeping its day of the month where the month has it and taking the month's
 * last day where it does not (31 Jan + 1 → 28 Feb, or 29 Feb in a leap year). Anything that is not a real day is
 * returned as it is.
 */
export function addMonths(day: string, months: number): string {
  const start = dayStart(day);
  if (start === null) return day;
  const date = new Date(start);
  const total = date.getUTCFullYear() * 12 + date.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  // Day 0 of the next month is the last day of this one.
  const last = Number(isoDay(year, month + 1, 0).slice(8, 10));
  return isoDay(year, month, Math.min(date.getUTCDate(), last));
}

/**
 * The fewest whole units (7 days or one month) that move the earliest of `days` to a day that has not ended at `now`
 * (0 when none ended). Days that are not real YYYY-MM-DD days are ignored. Weeks: ceil((firstOpenDay(now) − earliest)
 * / 7 days).
 */
export function unitsToRoll(days: readonly string[], now: Date, unit: RollUnit): number {
  const open = firstOpenDay(now);
  let earliest: string | null = null;
  for (const day of days) {
    // YYYY-MM-DD days compare as strings.
    if (dayStart(day) !== null && (earliest === null || day < earliest)) earliest = day;
  }
  // Every day from firstOpenDay(now) on has not ended, every day before it has.
  if (earliest === null || earliest >= open) return 0;
  if (unit === "week") {
    const gap = (Date.parse(`${open}T00:00:00Z`) - Date.parse(`${earliest}T00:00:00Z`)) / DAY_MS;
    return Math.ceil(gap / 7);
  }
  // The months between the two; one more when the earliest's day of the month is still before today's.
  const [fromYear, fromMonth] = earliest.split("-").map(Number) as [number, number];
  const [toYear, toMonth] = open.split("-").map(Number) as [number, number];
  let months = (toYear - fromYear) * 12 + (toMonth - fromMonth);
  while (addMonths(earliest, months) < open) months += 1;
  return months;
}

/**
 * A fictional page whose events blocks each move by their own `unitsToRoll`, every show of a block by the same amount
 * (order, time, status, name and picture kept); every other block untouched. Returns the very same page object, and
 * the same block objects, when nothing moves.
 */
export function rollShows(page: Page, now: Date, unit: RollUnit): Page {
  const blocks = page.blocks.map((block): Block => {
    if (block.type !== "events") return block;
    const units = unitsToRoll(block.items.map((item) => item.date), now, unit);
    if (units === 0) return block;
    const shift = (day: string) => (unit === "week" ? addDays(day, 7 * units) : addMonths(day, units));
    return { ...block, items: block.items.map((item) => ({ ...item, date: shift(item.date) })) };
  });
  return blocks.some((block, index) => block !== page.blocks[index]) ? { ...page, blocks } : page;
}
