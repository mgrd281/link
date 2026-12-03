import { releaseDaysLeft, releasePhase } from "@linkyo/blocks/release";

import { releaseDateText, releaseLocale, type ReleaseShown } from "@/features/directions/poster/release";

/**
 * The Page list's mark for an upcoming release (ADR 0099): "In 3 Tagen", "Morgen", "Heute", or past 99 days the date
 * with its year, beside an hourglass. The day rule is the page's own (`@linkyo/blocks/release`, Berlin calendar days),
 * so the row and the creator page agree on the count; the words are the dashboard's (`app.release`), in its locale.
 */

/** What the row's badge needs: the phase, the day count (plural selector), the count as written, the date with its year. */
export interface ReleaseBadge {
  phase: ReleaseShown;
  days: number;
  /** `days` in the dashboard's digits: Latin in Arabic too (`ar-u-nu-latn`), as on the page. */
  count: string;
  /** The release day with its year ("1. Juni 2027"): shown on its own from 100 days out, and said for screen readers. */
  date: string;
}

/** The badge for a music block's release at `now`: null without a date, for a date that is not a real day and once it is out. */
export function releaseBadge(releaseDate: string | undefined, now: Date, locale: string): ReleaseBadge | null {
  const days = releaseDaysLeft(releaseDate, now);
  const phase = releasePhase(days);
  if (releaseDate === undefined || days === null || phase === null || phase === "out") return null;
  return { phase, days, count: new Intl.NumberFormat(releaseLocale(locale)).format(days), date: releaseDateText(releaseDate, locale, true) };
}
