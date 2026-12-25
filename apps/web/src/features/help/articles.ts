import type { SiteStateKey } from "@/features/marketing/pricing";

import { helpAddress } from "./href";

/**
 * The help articles of /hilfe, as data. Each has a stable slug: it is the article's anchor on the
 * help page (`/de/hilfe#statistik`, `/en/help#statistik`) and the name other places link to (the dashboard's help entry,
 * WP4.5), so a slug is never renamed. The words live in the messages under `help.articles.<slug>`
 * (`title`, `summary`, `body`: a list of paragraphs) in German, English and Arabic; `words`, where an article has them,
 * are what people search for and the article does not say ("Preis", "kündigen"): the search reads them, nobody sees them.
 *
 * Every article describes what the product does today. Something that is planned says so in its own
 * words ("geplant", "planned", "مخطط له"). An article about a part that only some builds have names the
 * switch it follows (`requires`), and shows only where that part is on.
 *
 * Questions the home page and /preise ask as well are named in ./questions.ts, never written a second time.
 */

export const HELP_GROUPS = ["start", "page", "bookings", "share", "account"] as const;
export type HelpGroup = (typeof HELP_GROUPS)[number];

/** A page of the website an article points on to, under its body. */
export type HelpRelated = "/funktionen" | "/preise" | "/portfolio" | "/templates" | "/sicherheit" | "/sicherheit#statistik";

export interface HelpArticle {
  slug: string;
  group: HelpGroup;
  related?: HelpRelated;
  /**
   * How the article follows the cookie-free counting (`siteState().statistics`): "explains", while
   * no page is counted it opens with its `off` paragraph and shows `summaryOff`; or the paragraph after
   * which its `counting` paragraph stands, shown only while pages are counted.
   */
  counting?: "explains" | { after: number };
  /**
   * The paragraph after which the article's `tourDates` paragraph stands, shown only while tour dates from
   * Ticketmaster run (`siteState().tourDates`, ADR 0104), so help never tells creators to connect an artist
   * while the dashboard says the connection is coming.
   */
  tourDates?: { after: number };
  /** The same for the article's `bookings` paragraph, shown only while bookings are live (`siteState().bookings`, ADR 0110). */
  bookings?: { after: number };
  /**
   * The switch the whole article follows (`siteState()[requires]`): the help page, its search and the
   * dashboard's help links list it only while that switch is on. Paragraphs keep `counting`.
   */
  requires?: SiteStateKey;
}

/** The switches an article may follow, as one place knows them (missing: off). */
export type HelpSwitches = Partial<Readonly<Record<SiteStateKey, boolean>>>;

/** Whether a build with these switches lists the article: always, or while the switch it `requires` is on. */
export const articleListed = (article: HelpArticle, switches: HelpSwitches): boolean => article.requires === undefined || switches[article.requires] === true;

/** In reading order: getting started, the page, bookings, sharing and counting, the account and its data. */
export const HELP_ARTICLES = [
  { slug: "registrieren", group: "start" },
  { slug: "willkommen", group: "start" },
  { slug: "seitenadresse", group: "start" },
  { slug: "app", group: "start" },
  // Connecting Ticketmaster: after the paragraph on past dates (ADR 0097), only where tour dates run (ADR 0104).
  { slug: "bloecke", group: "page", related: "/funktionen", tourDates: { after: 4 } },
  { slug: "projekte", group: "page", related: "/portfolio" },
  { slug: "vorlagen", group: "page", related: "/templates" },
  { slug: "design", group: "page" },
  // Manual publishing (ADR 0098): only where the build has it.
  { slug: "veroeffentlichen", group: "page", requires: "publishing" },
  { slug: "sprachen", group: "page" },
  // Appointments (ADR 0110), in the order a creator meets them: only where bookings are live. The reminders article
  // follows the reminders' own switch (§12, "Honest reminders"): it is not there while none is sent.
  { slug: "buchungen-einrichten", group: "bookings", requires: "bookings" },
  { slug: "buchungszeiten", group: "bookings", requires: "bookings" },
  { slug: "zeitzonen", group: "bookings", requires: "bookings" },
  { slug: "termin-buchen", group: "bookings", requires: "bookings" },
  { slug: "buchungen-aendern", group: "bookings", requires: "bookings" },
  { slug: "erinnerungen", group: "bookings", requires: "bookingReminders" },
  // Bookings in the creator's own calendar and its busy times (§13).
  { slug: "kalender", group: "bookings", requires: "bookings" },
  { slug: "buchungsdaten", group: "bookings", requires: "bookings" },
  // QR scans count as their own source: said after both QR paragraphs (the downloadable code, then the one a page
  // shows on computers, ADR 0101), only while pages are counted.
  { slug: "teilen", group: "share", counting: { after: 3 } },
  { slug: "statistik", group: "share", related: "/sicherheit#statistik", counting: "explains" },
  { slug: "kosten", group: "account", related: "/preise" },
  { slug: "datenschutz-seite", group: "account", related: "/sicherheit" },
  { slug: "impressum", group: "account" },
  // What of the bookings the data export holds (ADR 0110 §17): after the paragraph on the export.
  { slug: "konto-loeschen", group: "account", bookings: { after: 0 } },
  // Editing from AI assistants over MCP (ADR 0126): only where creators can connect one (real accounts, LINKYO_MCP=on).
  // Last, so no slug before it moves; it reads in the page group.
  { slug: "ki-assistenten", group: "page", requires: "assistants" },
] as const satisfies readonly HelpArticle[];

/** The build's switches an article's paragraphs follow (PLAN I-19: one object, so a later switch adds a field). */
export interface ParagraphSwitches {
  /** Pages are counted (`siteState().statistics`): `counting` paragraphs show. */
  statistics: boolean;
  /** Tour dates from Ticketmaster run (`siteState().tourDates`): `tourDates` paragraphs show. */
  tourDates: boolean;
  /** Bookings are live (`siteState().bookings`): `bookings` paragraphs show. */
  bookings: boolean;
}

/**
 * The message keys an article shows, as this build's switches are (`switches`): its summary and its
 * paragraphs in order (`bodyCount`: the length of its `body`). A switched paragraph stands after the body
 * paragraph its article names; the counting one first where both would stand at the same place.
 */
export function articleKeys(article: HelpArticle, bodyCount: number, switches: ParagraphSwitches): { summary: string; body: string[] } {
  const base = `help.articles.${article.slug}`;
  const body = Array.from({ length: bodyCount }, (_, index) => `${base}.body.${String(index)}`);
  const { counting, tourDates, bookings } = article;
  if (counting === "explains") return switches.statistics ? { summary: `${base}.summary`, body } : { summary: `${base}.summaryOff`, body: [`${base}.off`, ...body] };
  const switched: { after: number; key: string }[] = [];
  if (counting && switches.statistics) switched.push({ after: counting.after, key: `${base}.counting` });
  if (tourDates && switches.tourDates) switched.push({ after: tourDates.after, key: `${base}.tourDates` });
  if (bookings && switches.bookings) switched.push({ after: bookings.after, key: `${base}.bookings` });
  // The later place first, so an insert never moves the place of one still to come; on the same place the
  // later-listed goes in first and so ends up second.
  for (const { after, key } of switched.reverse().sort((a, b) => b.after - a.after)) body.splice(after + 1, 0, key);
  return { summary: `${base}.summary`, body };
}

export type HelpSlug = (typeof HELP_ARTICLES)[number]["slug"];

export const HELP_SLUGS: readonly HelpSlug[] = HELP_ARTICLES.map((article) => article.slug);

export const isHelpSlug = (value: string): value is HelpSlug => (HELP_SLUGS as readonly string[]).includes(value);

/** Where an article is read: the help page in the visitor's language, opened at the article. */
export const helpHref = (locale: string, slug?: HelpSlug): string => helpAddress(locale, slug);

/** The groups that have an article to show, in reading order: a group whose articles all follow a switch goes with it. */
export const listedGroups = (articles: readonly { group: HelpGroup }[]): HelpGroup[] => HELP_GROUPS.filter((group) => articles.some((article) => article.group === group));
