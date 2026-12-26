import "server-only";

import { LANGUAGE_NAMES, pageLanguages, shownPage } from "@linkyo/blocks/translations";
import { getTranslations } from "next-intl/server";
import { cache } from "react";

import { canonicalLanguageUrl } from "@/features/custom-domains/page-address";
import type { CreatorLanguageLinks } from "@/features/directions/shared/footer-links";
import { routing, type Locale } from "@/i18n/routing";
import { creatorKey, creatorPath, readCreatorKey, shownLanguage, type LanguageAsk } from "@/lib/creator-language";
import { creatorOrigin } from "@/lib/page-url";

import { loadPublicPage, withBookingLanguage, type PublicPage } from "./public-page";

/**
 * A creator page in the language a visit asks for (ADR 0124). The route's `[username]` is the key the proxy made
 * (lib/creator-language.ts): the name, and a language or the visitor's ranking. Everything a route draws comes from
 * here: the page in that language, where its links lead, its canonical and hreflang addresses, its link card and the
 * language links in its footer. Server only, and no cookie: the address alone decides.
 */
export interface CreatorView {
  username: string;
  /** The page as shown: in `language`, its translations put in place and none left on it. */
  found: PublicPage;
  /** The page in its main language, as `public_page()` gave it (the PDFs are made of it: one document, one language). */
  source: PublicPage;
  /** The language the page is shown in. */
  language: Locale;
  /** The page's languages, its main one first (one: the page has no language addresses). */
  languages: readonly Locale[];
  /** The address names the language ("/en/mila"): the page's links stay under it. */
  fixed: boolean;
  /** The address names a language the page does not offer at an address of its own: the route leads to the plain one. */
  moved: boolean;
}

/** The view of a page read for `ask` (pure; `loadCreatorView` reads the page). */
export function creatorView(username: string, ask: LanguageAsk, source: PublicPage): CreatorView {
  const languages = pageLanguages(source.page);
  const shown = shownLanguage(languages, ask);
  const language = shown ?? source.page.profile.locale;
  return {
    username,
    found: { ...source, page: shownPage(source.page, language) },
    source,
    language,
    languages,
    fixed: ask.kind === "fixed" && shown !== null,
    moved: ask.kind === "fixed" && shown === null,
  };
}

/** One read per request and key (the layout, the metadata, the viewport and the page share it), or null: no such page. */
export const loadCreatorView = cache(async (param: string): Promise<CreatorView | null> => {
  const key = readCreatorKey(param);
  if (!key) return null;
  const source = await loadPublicPage(key.username);
  if (!source) return null;
  const view = creatorView(key.username, key.ask, source);
  // The page's own language came with its booking words; a translation gets them, and `?lang=` on its links, in its own.
  return view.language === source.page.profile.locale ? view : { ...view, found: await withBookingLanguage(view.found, view.language) };
});

/**
 * The language of the document when there is no such page: the one the address names ("/ar/nope"), else German. A
 * mistyped address of the site ("/ar/preise-neu") comes here too: it could be someone's name, and only the read tells.
 */
export function missingLanguage(param: string): Locale {
  const ask = readCreatorKey(param)?.ask;
  return ask?.kind === "fixed" ? ask.language : routing.defaultLocale;
}

/** Where the page's own links lead ("/en/mila" at a language's address, else "/mila"); its projects and kit follow. */
export const creatorBase = (view: Pick<CreatorView, "username" | "language" | "fixed">): string => creatorPath(view.username, view.fixed ? view.language : null);

/**
 * The page's canonical address and its languages for search engines: each language at its own address (hreflang), the
 * plain address as `x-default` (it picks the visitor's language). A language's address is its own canonical; the plain
 * address is its own too. A page in one language keeps its one address, as before ADR 0124. All of them on the origin
 * the page's canonical names (ADR 0125): its own domain while that is its address ("https://www.mila-musik.de/en"),
 * else linkyo.app ("https://linkyo.app/en/mila"); `suffix`: "/hafenlicht", "/media-kit".
 */
export function creatorAlternates(
  view: Pick<CreatorView, "username" | "found" | "language" | "languages" | "fixed">,
  suffix = "",
): { canonical: string; languages?: Record<string, string> } {
  const url = (language: Locale | null) => canonicalLanguageUrl(view.username, language, suffix, view.found.domain);
  const canonical = url(view.fixed ? view.language : null);
  if (view.languages.length < 2) return { canonical };
  const languages: Record<string, string> = Object.fromEntries(view.languages.map((language) => [language, url(language)]));
  return { canonical, languages: { ...languages, "x-default": url(null) } };
}

/**
 * The address the report form takes (DSA Art. 16): the page as the visitor reads it, always on linkyo.app
 * ("https://linkyo.app/en/mila/hafenlicht"), like the footer's other links to Linkyo's own site (ADR 0125, decision
 * 8): the form and the team find a page by its name there.
 */
export const reportAddress = (view: Pick<CreatorView, "username" | "language" | "fixed">, suffix = ""): string =>
  `${creatorOrigin()}${creatorPath(view.username, view.fixed ? view.language : null)}${suffix}`;

/**
 * The key of the page's link cards: the plain name in the main language (the card as before), else with the language
 * ("mila~en"), so a shared English address shows an English card. Never a visitor's ranking: one card per language.
 */
export const cardKey = (view: Pick<CreatorView, "username" | "language" | "source">): string =>
  view.language === view.source.page.profile.locale ? view.username : creatorKey(view.username, { kind: "fixed", language: view.language });

/**
 * The footer's language links (`suffix`: the part after the page's address, so a project's page leads to the same
 * project): each of the page's languages by its own name, at its own address, the one shown marked. Only for a page
 * with a second language; their name for the list is drawn on the server, in the language shown.
 */
export async function languageLinks(view: CreatorView, suffix = ""): Promise<CreatorLanguageLinks | undefined> {
  if (view.languages.length < 2) return undefined;
  const t = await getTranslations({ locale: view.language, namespace: "creator.languages" });
  return {
    label: t("label"),
    items: view.languages.map((language) => ({
      language,
      href: `${creatorPath(view.username, language)}${suffix}`,
      name: LANGUAGE_NAMES[language],
      // At the language's own address it is this page; at the plain address it is the language shown.
      ...(language === view.language ? { current: view.fixed ? ("page" as const) : ("true" as const) } : {}),
    })),
  };
}

/** The page's language as Open Graph names it (language_TERRITORY). */
export const OG_LOCALES: Readonly<Record<string, string>> = { de: "de_DE", en: "en_US", ar: "ar_AR" };

/** The other languages for Open Graph (`og:locale:alternate`). */
export const ogAlternateLocales = (view: Pick<CreatorView, "language" | "languages">): string[] =>
  view.languages.filter((language) => language !== view.language).map((language) => OG_LOCALES[language] ?? language);
