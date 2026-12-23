import type { HelpSlug } from "./articles";

/**
 * Where an article is read (articles.ts `helpHref`), in a file of its own: the dashboard's shell needs the address of an
 * article and not the list of all of them (features/app/routes.ts; Home's first load, ADR 0110 §24).
 */
export const helpAddress = (locale: string, slug?: HelpSlug): string => `/${locale}/hilfe${slug ? `#${slug}` : ""}`;
