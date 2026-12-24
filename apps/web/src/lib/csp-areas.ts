import { SITE_PATHNAMES } from "../i18n/pathnames";
import { routing } from "../i18n/routing";

/**
 * Where the site's policy (./csp) is enforced, area by area. next.config.ts loads this file, so it takes relative
 * imports only; ./csp stays the policy and nothing else.
 */
export type CspArea = "website" | "signIn" | "team";

/**
 * Where the policy is enforced. Everywhere else it only reports. The way back is one word: `false` sends the area's
 * pages report-only again with the next release; without a build, Vercel's "Instant Rollback".
 */
export const CSP_ENFORCED: Readonly<Record<CspArea, boolean>> = { website: false, signIn: false, team: false };

/**
 * The areas' pages, without the language; "/*" takes everything below as well. The website's are its fixed pages; the ones
 * whose address is a word of its language come from `SITE_PATHNAMES`. csp-areas.test.ts compares the list with app/[locale].
 */
const PAGES: Readonly<Record<CspArea, readonly string[]>> = {
  website: [
    "", "/portfolio", "/templates", "/changelog", "/service", "/melden", "/impressum", "/datenschutz", "/agb", "/i/*",
    ...new Set(Object.values(SITE_PATHNAMES).flatMap((names) => Object.values(names))),
  ],
  signIn: ["/login", "/signup"],
  team: ["/admin/*"],
};
const AREAS = Object.keys(PAGES) as CspArea[];
const LOCALES = routing.locales.join("|");

/**
 * Whether this is a build's server. Next's development server needs eval for its error overlay, so nothing is enforced
 * there. Read here: next.config.ts may read no variable that turbo.json does not declare (features/legal/build-env.test.ts).
 */
export const isProductionBuild = (): boolean => process.env.NODE_ENV === "production";

/** The addresses whose documents carry the enforced policy, as `source` patterns for next.config.ts. */
export function enforcedSources(on: Readonly<Record<CspArea, boolean>> = CSP_ENFORCED): string[] {
  return AREAS.filter((area) => on[area]).flatMap((area) => [
    ...PAGES[area].map((page) => `/:locale(${LOCALES})${page.replace("/*", "/:path*")}`),
    ...(area === "team" ? ["/api/admin/:path*"] : []),
  ]);
}

/** Every address of some areas as the text of a RegExp. */
const addresses = (areas: readonly CspArea[]): string =>
  `/(?:${LOCALES})(?:${areas.flatMap((area) => PAGES[area]).map((page) => page.replace("/*", "(?:/.*)?")).join("|")})/?`;

/**
 * Where a document may have begun to be the right one for an area, as the text of a RegExp for `OwnDocument`
 * (components/own-document.tsx); null: anywhere. The team area: under the enforced policy. Sign-in: the same, or on the
 * website, also while the website only reports, because a sign-up must not load twice for everybody who came from the home
 * page. The checkout: not under the enforced policy, which names no payment provider.
 */
export function fittingStart(area: "signIn" | "team" | "checkout", on: Readonly<Record<CspArea, boolean>> = CSP_ENFORCED, production = isProductionBuild()): string | null {
  const strict = AREAS.filter((name) => on[name]);
  if (!production || strict.length === 0) return null;
  if (area === "checkout") return `^(?!${addresses(strict)}$)`;
  if (!on[area]) return null;
  return `^${addresses(area === "signIn" ? [...new Set<CspArea>([...strict, "website"])] : strict)}$`;
}
