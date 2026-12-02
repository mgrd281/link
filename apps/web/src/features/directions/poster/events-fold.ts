/**
 * How a long list of dates folds on a creator page (ADR 0096). A list of up to twelve dates is drawn
 * whole; from thirteen the page shows the first ten and the rest wait in a native `<details>` below
 * them ("Show all 100 dates"), which opens without script (./events.tsx, ./events-island.tsx). The
 * help article names these numbers (`SITE_NUMBERS.datesShown`).
 */

/** The dates a folded list shows before its summary. */
export const DATES_SHOWN = 10;

/** The shortest list that folds: with twelve, folding would hide only two dates behind a tap. */
export const DATES_FOLD_FROM = 13;

/** How many dates a list of `count` shows before its fold, or null when it is drawn whole. */
export function foldAt(count: number): number | null {
  return count < DATES_FOLD_FROM ? null : DATES_SHOWN;
}
