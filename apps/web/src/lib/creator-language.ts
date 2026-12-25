import { isDocumentSegment, isUsernameFormat } from "@linkyo/blocks/rules";

import { routing, type Locale } from "@/i18n/routing";

/**
 * Which language a creator page is shown in (ADR 0124), with no cookie and no script. Pure: the proxy, the creator
 * routes and the cache's revalidation share it.
 *
 * Public addresses:
 * - `/<locale>/<username>` (and `…/<project>`, `…/media-kit`): the page in that language, an address of its own that
 *   can be shared and indexed (`/en/mila`). Every first-level route of the site under a language is a reserved name or
 *   too short to be one (reserved.test.ts), so `/de/<route>` never means a creator.
 * - `/<username>`: the page in the visitor's language, picked from the browser's Accept-Language among the page's
 *   languages, else its main language.
 *
 * Internal routes (the proxy rewrites to them; each is cached on its own, so one visitor's choice never reaches another
 * visitor's answer):
 * - `/u/<username>`: no language asked for (no Accept-Language): the main language, as before ADR 0124.
 * - `/u/<username>~<locale>`: the language the address names.
 * - `/u/<username>~~<a>-<b>`: the visitor's first two of de, en and ar in their order of preference. Two are enough:
 *   a page speaks at most three languages and always its main one, so the third choice never changes the answer.
 *
 * The booking flow's root takes the same key (ADR 0110 §2, features/bookings/address.ts): `/b/<username>` in the page's
 * language, `/b/<username>~<locale>` for `/<username>/termin?lang=<locale>`. It never makes a ranking and refuses one:
 * a booking address is one language, chosen by the visitor or the page, never by a header.
 */

const LANGUAGES: readonly Locale[] = routing.locales;
const isLanguage = (value: string): value is Locale => (LANGUAGES as readonly string[]).includes(value);

/** What a request asks for: one language (its address names it), or the visitor's ranking (empty: none). */
export type LanguageAsk = { kind: "fixed"; language: Locale } | { kind: "accept"; ranking: Locale[] };

/** How many of the visitor's languages decide (see above). */
export const RANKED = 2;
/** Accept-Language is read up to this many characters and entries (a header can be long; the proxy runs on every visit). */
const HEADER_MAX = 512;
const ENTRIES_MAX = 24;

/**
 * The site's languages the visitor accepts, best first: by quality (`q`, 1 when absent), then by the order the browser
 * sent them; a region folds into its language (`ar-EG`, `en-GB` → `ar`, `en`), `q=0` refuses one, `*` and every other
 * language are left out. At most `max`.
 */
export function acceptedLanguages(header: string | null | undefined, max: number = RANKED): Locale[] {
  if (!header) return [];
  const best = new Map<Locale, { q: number; at: number }>();
  header
    .slice(0, HEADER_MAX)
    .split(",", ENTRIES_MAX)
    .forEach((part, at) => {
      const [tag = "", ...params] = part.trim().split(";");
      const language = tag.trim().toLowerCase().split("-")[0] ?? "";
      if (!isLanguage(language)) return;
      let q = 1;
      for (const param of params) {
        const [name, value] = param.split("=").map((piece) => piece.trim().toLowerCase());
        if (name !== "q") continue;
        q = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(value ?? "") ? Number(value) : -1;
      }
      if (q < 0) return;
      const before = best.get(language);
      if (!before) best.set(language, { q, at });
      else if (q > before.q) best.set(language, { q, at: before.at });
    });
  return [...best.entries()]
    .filter(([, { q }]) => q > 0)
    .sort(([, a], [, b]) => b.q - a.q || a.at - b.at)
    .slice(0, max)
    .map(([language]) => language);
}

/** The language a value names, when it is one of the site's: `?lang=en` → "en"; anything else → null. */
export const languageOf = (value: string | null | undefined): Locale | null => (value && isLanguage(value) ? value : null);

/** The internal key of a creator address: the name, and what the request asks for (see above). */
export function creatorKey(username: string, ask: LanguageAsk): string {
  if (ask.kind === "fixed") return `${username}~${ask.language}`;
  return ask.ranking.length === 0 ? username : `${username}~~${ask.ranking.slice(0, RANKED).join("-")}`;
}

/** The route's `[username]` value read back: the name and the ask, or null for anything the proxy never makes. */
export function readCreatorKey(param: string): { username: string; ask: LanguageAsk } | null {
  let value: string;
  try {
    value = decodeURIComponent(param);
  } catch {
    return null;
  }
  const at = value.indexOf("~");
  const username = at < 0 ? value : value.slice(0, at);
  if (!isUsernameFormat(username)) return null;
  if (at < 0) return { username, ask: { kind: "accept", ranking: [] } };
  const rest = value.slice(at + 1);
  if (rest.startsWith("~")) {
    const ranking = rest.slice(1).split("-");
    if (ranking.length === 0 || ranking.length > RANKED || !ranking.every(isLanguage) || new Set(ranking).size !== ranking.length) return null;
    return { username, ask: { kind: "accept", ranking } };
  }
  return isLanguage(rest) ? { username, ask: { kind: "fixed", language: rest } } : null;
}

/**
 * The language a page is shown in, of `languages` (the page's, its main one first: `pageLanguages`): the one the
 * address names, or null when the page does not offer it at its own address (one language only, or not this one: the
 * route then leads to the plain address); for the plain address the visitor's first that the page has, else the main.
 */
export function shownLanguage(languages: readonly Locale[], ask: LanguageAsk): Locale | null {
  const main = languages[0] ?? routing.defaultLocale;
  if (ask.kind === "fixed") return languages.length > 1 && languages.includes(ask.language) ? ask.language : null;
  return ask.ranking.find((language) => languages.includes(language)) ?? main;
}

/** A creator path ("/u/mila", "/u/mila/hafenlicht") with the key's suffix after the name ("/u/mila~en/hafenlicht"). */
export function withCreatorKey(internal: string, ask: LanguageAsk): string {
  const match = /^\/u\/([^/]+)(\/.*)?$/.exec(internal);
  if (!match?.[1]) return internal;
  return `/u/${creatorKey(match[1], ask)}${match[2] ?? ""}`;
}

/**
 * The `Vary` of a plain creator address: the visitor's Accept-Language, after the request headers Next.js itself varies
 * an App Router page by. Next 16 sets its own `Vary` on every page it renders (`res.setHeader`, app-page-runtime), so
 * under `next start` the proxy's value never reaches the visitor; on Vercel the proxy's headers are merged into the
 * answer at the edge, and then nothing of Next's own may go missing. Checked live at go-live (SUPABASE_SETUP.md).
 */
export const CREATOR_VARY = "RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch, Accept-Language";

/**
 * Where the proxy sends a creator address it has turned into an internal path (`creatorRewrite`), and whether the
 * answer depends on the visitor's Accept-Language (then it says so: `Vary`, for every cache between us and them):
 * - `/en/mila…` (`language` "en") → `/u/mila~en…`, the same answer for everyone;
 * - `/mila…` → `/u/mila~~<ranking>…`, or `/u/mila…` without one. It varies: the proxy cannot know whether the page
 *   has a second language, so every plain address says so (a single-language page answers the same anyway).
 * The application's PDFs (`/mila/cv`) are one document in the page's main language: unchanged, and no language
 * address of their own (null: not a creator address).
 */
export function creatorTarget(internal: string, language: Locale | null, acceptLanguage: string | null): { path: string; vary: boolean } | null {
  const second = internal.split("/")[3];
  if (second !== undefined && isDocumentSegment(second)) return language ? null : { path: internal, vary: false };
  if (language) return { path: withCreatorKey(internal, { kind: "fixed", language }), vary: false };
  return { path: withCreatorKey(internal, { kind: "accept", ranking: acceptedLanguages(acceptLanguage) }), vary: true };
}

/**
 * "/en/mila", "/en/mila/hafenlicht" or "/en/mila/media-kit": the language and the creator path without it ("/mila…"),
 * or null. Whether the rest is someone's page is the caller's question (`creatorRewrite`): a reserved name, a site
 * route or a file of the language's own folder (its link preview card) never is.
 */
export function localizedCreatorPath(pathname: string): { language: Locale; path: string } | null {
  const match = /^\/([a-z]{2})(\/[^/]+(?:\/[^/]+)?\/?)$/.exec(pathname);
  if (!match?.[1] || !match[2] || !isLanguage(match[1])) return null;
  const name = match[2].split("/")[1]?.toLowerCase() ?? "";
  return LOCALE_FILE.test(name) ? null : { language: match[1], path: match[2] };
}

/**
 * Files Next serves under a language's folder (app/[locale]/opengraph-image.tsx, at "/en/opengraph-image" or with a
 * hash after it): never a creator's name there.
 */
const LOCALE_FILE = /^(?:(?:opengraph|twitter)-image|(?:apple-)?icon)(?:-[a-z0-9]+)?$/;

/**
 * A page's public address in a language: `/<locale>/<username>` (the language's own address), or `/<username>` for
 * the plain one (null). Projects and the media kit follow under either.
 */
export const creatorPath = (username: string, language: Locale | null): string => (language ? `/${language}/${username}` : `/${username}`);

/**
 * Every internal key of a name (cached pages to drop when the page changes for visitors): the plain one, each fixed
 * language, and every ranking of one or two languages.
 */
export function creatorKeys(username: string): string[] {
  const rankings: Locale[][] = LANGUAGES.flatMap((first) => [[first], ...LANGUAGES.filter((second) => second !== first).map((second) => [first, second])]);
  return [
    username,
    ...LANGUAGES.map((language) => creatorKey(username, { kind: "fixed", language })),
    ...rankings.map((ranking) => creatorKey(username, { kind: "accept", ranking })),
  ];
}
