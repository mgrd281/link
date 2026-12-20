import { isUsernameFormat } from "@linkyo/blocks/rules";

import { routing, type Locale } from "@/i18n/routing";

/**
 * The key of a creator route: which page, and in which language (ADR 0110 §2). Pure: the proxy writes it, the routes
 * read it back, and nothing else is involved (no cookie, no storage, no header).
 *
 * - `<username>`: no language asked for. The booking flow (`/b/<key>`, reached as `/<username>/termin`) is then shown in
 *   the language of the creator's page.
 * - `<username>~<locale>`: the language the address names (`/<username>/termin?lang=en` → `/b/<username>~en`).
 * - `<username>~~<a>-<b>`: a visitor's ranking of the site's languages, the form ADR 0124 (page languages, on its own
 *   branch) uses for `/u`. The booking flow never makes one (one address is one language there) and refuses it.
 *
 * One parser for every creator route, as ADR 0110 §2 asks: whichever of ADR 0124 and the bookings lands first adds this
 * file, and the other reuses it. This is the part the bookings need, written to the same grammar and the same names.
 */

const LANGUAGES: readonly Locale[] = routing.locales;
const isLanguage = (value: string): value is Locale => (LANGUAGES as readonly string[]).includes(value);

/** What a request asks for: one language (its address names it), or the visitor's ranking (empty: none). */
export type LanguageAsk = { kind: "fixed"; language: Locale } | { kind: "accept"; ranking: Locale[] };

/** How many of the visitor's languages a ranking holds at most (ADR 0124: a page speaks at most three). */
export const RANKED = 2;

/** The language a value names, when it is one of the site's: `?lang=en` → "en"; anything else → null. */
export const languageOf = (value: string | null | undefined): Locale | null => (value && isLanguage(value) ? value : null);

/** The internal key of a creator address: the name, and what the request asks for (see above). */
export function creatorKey(username: string, ask: LanguageAsk): string {
  if (ask.kind === "fixed") return `${username}~${ask.language}`;
  return ask.ranking.length === 0 ? username : `${username}~~${ask.ranking.slice(0, RANKED).join("-")}`;
}

/** The route's key read back: the name and the ask, or null for anything the proxy never makes. */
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
