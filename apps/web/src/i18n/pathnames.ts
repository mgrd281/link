import { routing, type Locale } from "./routing";

/**
 * The website's pages whose address is a word (programme D3.10, ADR 0129): the folder under `app/[locale]` keeps the
 * German word, which is also the page's name everywhere in the code (`SITE_PAGES`, `PUBLIC_PATHS`, `HelpRelated`); the
 * address in the browser is a word of its language. English and Arabic share the English word, so an address stays
 * readable when it is typed or read out.
 *
 * Three things read this table, so an address is written in one place:
 * - `src/proxy.ts` hands it to next-intl's middleware (`pathnames`): `/en/features` is rewritten to the page in
 *   `app/[locale]/funktionen`, and its Link header names the addresses of all three languages;
 * - `next.config.ts` answers the words of another language with a permanent redirect (`localizedSlugRedirects`), at the
 *   edge, before the proxy (whose own redirect is a 307);
 * - links, canonical addresses and the sitemap write an address with `sitePath`.
 *
 * It is not part of `routing` on purpose: every client component that reads `routing` (the dashboard's shell among
 * them, 10 to 600 B under its ratchet) would carry the table.
 *
 * To add a page: its folder, a line here, and its words in `RESERVED_USERNAMES` (packages/blocks/src/rules.ts) with the
 * migration that adds them; `pathnames.test.ts` fails until all are there. Relative imports only: next.config.ts loads
 * this file.
 */
export const SITE_PATHNAMES = {
  "/funktionen": { de: "/funktionen", en: "/features", ar: "/features" },
  "/preise": { de: "/preise", en: "/pricing", ar: "/pricing" },
  "/hilfe": { de: "/hilfe", en: "/help", ar: "/help" },
  "/kontakt": { de: "/kontakt", en: "/contact", ar: "/contact" },
  "/ueber-uns": { de: "/ueber-uns", en: "/about", ar: "/about" },
  "/sicherheit": { de: "/sicherheit", en: "/security", ar: "/security" },
} as const satisfies Record<`/${string}`, Record<Locale, `/${string}`>>;

export type LocalizedPath = keyof typeof SITE_PATHNAMES;

const isLocalized = (path: string): path is LocalizedPath => Object.hasOwn(SITE_PATHNAMES, path);
const isLocale = (locale: string): locale is Locale => (routing.locales as readonly string[]).includes(locale);

/**
 * A path of the site as its address in a language, without the language prefix: "/hilfe#statistik" in English is
 * "/help#statistik"; query and anchor stay, and every other path stays as it is. For `Link` (which puts the language in
 * front) and for addresses written out (`/${locale}${sitePath(locale, path)}`).
 */
export function sitePath(locale: string, href: string): string {
  const end = href.search(/[?#]/);
  const path = end === -1 ? href : href.slice(0, end);
  if (!isLocalized(path) || !isLocale(locale)) return href;
  return `${SITE_PATHNAMES[path][locale]}${href.slice(path.length)}`;
}

/**
 * The other way round, for `usePathname` (the language switch): "/help" on an English page is "/hilfe". A page is
 * prerendered under its folder's name and opened under its address; both give the folder's name, so what the server
 * wrote and what the browser writes are the same.
 */
export function internalPath(locale: string, pathname: string): string {
  if (!isLocale(locale)) return pathname;
  return Object.entries(SITE_PATHNAMES).find(([, names]) => names[locale] === pathname)?.[0] ?? pathname;
}

export interface SlugRedirect {
  source: string;
  destination: string;
  permanent: true;
}

/**
 * The permanent redirects (308) for next.config.ts: a page's address with another language's word leads to its own
 * (`/en/funktionen` → `/en/features`, `/de/features` → `/de/funktionen`). Exact addresses only, so the page's link
 * preview picture (`/en/funktionen/opengraph-image`) is not touched. The query goes along (Next), the anchor too (the
 * browser keeps it).
 */
export function localizedSlugRedirects(): SlugRedirect[] {
  return Object.values(SITE_PATHNAMES).flatMap((names) => {
    const words = [...new Set(Object.values(names))];
    return words.flatMap((own) => {
      const locales = routing.locales.filter((locale) => names[locale] === own);
      return words
        .filter((word) => word !== own)
        .map((word) => ({ source: `/:locale(${locales.join("|")})${word}`, destination: `/:locale${own}`, permanent: true as const }));
    });
  });
}
