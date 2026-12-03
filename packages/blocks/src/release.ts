import { berlinDay } from "./rules";

/**
 * A release's day count (ADR 0099): how many whole calendar days lie between today in Berlin and a music block's
 * `releaseDate`, and what its page says about that ("noch 3 Tage", "Out tomorrow", "Out today", "Out now"). One rule
 * for every renderer, the dashboard and SQL (`public.release_turns_between` mirrors it), so they agree on the day.
 *
 * "Today" is the date in Europe/Berlin, as everywhere in Linkyo: the page is drawn on the server, which does not know
 * the visitor's zone. Both days are compared as UTC midnights, so no result depends on the time zone of the server or
 * the browser, nor on a daylight saving switch between them.
 *
 * Nothing here imports Zod or React, so creator pages and the dashboard can use it (`@linkyo/blocks/release`) without
 * the schemas in their JavaScript. It is published as that subpath only, never from the package's index.
 */

/** A day as the schema stores it: YYYY-MM-DD with a four-digit year and two-digit month and day. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const DAY_MS = 86_400_000;

/**
 * Up to this many days before a release, its page counts the days ("noch 3 Tage"); further out it shows only the date
 * with its year. Mirrored in SQL by public.release_turns_between (apps/web/src/features/creator/release-turn-sql.test.ts
 * reads the migration).
 */
export const RELEASE_COUNT_MAX_DAYS = 99;

/** What a music block says about its release: out (or undated), out today, out tomorrow, counted, or only dated. */
export type ReleasePhase = "out" | "today" | "tomorrow" | "soon" | "later";

/**
 * Whole calendar days from today in Berlin to `releaseDate` (YYYY-MM-DD): 0 on release day, negative after it. Null for
 * no date or anything that is not a real day ("2027-02-30", "2027-2-5").
 */
export function releaseDaysLeft(releaseDate: string | undefined, now: Date = new Date()): number | null {
  if (releaseDate === undefined || !DAY.test(releaseDate)) return null;
  const release = Date.parse(`${releaseDate}T00:00:00Z`);
  // A day the calendar does not have (the 30 February) either fails to parse or rolls over into the next month.
  if (Number.isNaN(release) || new Date(release).toISOString().slice(0, 10) !== releaseDate) return null;
  return Math.round((release - Date.parse(`${berlinDay(now)}T00:00:00Z`)) / DAY_MS);
}

/** The phase for `releaseDaysLeft`'s answer; null for null. */
export function releasePhase(days: number | null): ReleasePhase | null {
  if (days === null) return null;
  if (days < 0) return "out";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return days <= RELEASE_COUNT_MAX_DAYS ? "soon" : "later";
}

/** Tomorrow or later: the release is not out yet. */
export const isUpcoming = (phase: ReleasePhase | null): boolean => phase === "tomorrow" || phase === "soon" || phase === "later";
