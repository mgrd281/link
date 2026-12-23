/**
 * The changelog of /changelog: what reached the live site, newest first. The dates are the days the
 * work landed on the production branch (git history, UTC; docs/DECISIONS has the decisions behind
 * them). Only what visitors and creators can use on the live site is listed: switched-off parts
 * (payments, the AI builder) have no entry until they are switched on, the cookie-free statistics
 * (switched on that day) show only in a build that counts pages (`when: "statistics"`), and tour dates
 * from Ticketmaster only in a build where they run (`when: "tourDates"`, ADR 0104).
 *
 * The words live in the messages under `sitePages.changelog.entries.<key>` (`title` and `items`, a
 * list of lines). A new entry goes on top. An entry is a dated record: its numbers are those of its day.
 */
export interface ChangelogEntry {
  /** ISO day, `YYYY-MM-DD`. */
  date: string;
  key: string;
  /** Where to read more on this site, if anywhere. */
  href?: "/portfolio" | "/templates" | "/sicherheit" | "/hilfe";
  /** Shown only while this switch is on (`siteState()`). */
  when?: "statistics" | "tourDates";
}

export const CHANGELOG = [
  { date: "2026-12-23", key: "dashboardFocus" },
  { date: "2026-12-03", key: "tourDates", href: "/hilfe", when: "tourDates" },
  { date: "2026-12-03", key: "desktopQr", href: "/hilfe" },
  { date: "2026-12-03", key: "releaseCountdown", href: "/hilfe" },
  { date: "2026-12-03", key: "pastEvents", href: "/hilfe" },
  { date: "2026-11-25", key: "statistics", href: "/sicherheit", when: "statistics" },
  { date: "2026-11-25", key: "polish" },
  { date: "2026-11-24", key: "portfolioTemplates", href: "/portfolio" },
  { date: "2026-11-24", key: "arabicAndLaptops" },
  { date: "2026-11-24", key: "portfolioSection", href: "/portfolio" },
  { date: "2026-11-23", key: "projects", href: "/portfolio" },
  { date: "2026-11-22", key: "realAccounts" },
  { date: "2026-11-21", key: "dashboard" },
] as const satisfies readonly ChangelogEntry[];

export type ChangelogKey = (typeof CHANGELOG)[number]["key"];

/** The entries this build shows: those of a switched-off part (`when`) leave out. */
export function changelogEntries(switches: { statistics: boolean; tourDates: boolean }): readonly ChangelogEntry[] {
  return CHANGELOG.filter((entry: ChangelogEntry) => entry.when === undefined || switches[entry.when]);
}

/** A day as people read it, in their language, with Western digits (the site's rule for Arabic too). */
export function formatDay(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC", numberingSystem: "latn" }).format(new Date(`${date}T12:00:00Z`));
}
