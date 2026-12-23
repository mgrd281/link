import type { HelpSlug } from "./articles";

/**
 * Where an article is read (articles.ts `helpHref`), in a file of its own: the dashboard's shell needs the address of an
 * article and not the list of all of them (features/app/routes.ts; Home's first load, ADR 0110 §24). The page's word in
 * each language stands here a second time, for the same reason: i18n/pathnames.ts has the table (13 B against 300 on
 * Home); search.test.ts holds the two equal.
 */
export const helpAddress = (locale: string, slug?: HelpSlug): string => `/${locale}/${locale === "de" ? "hilfe" : "help"}${slug ? `#${slug}` : ""}`;
