import { SITE_PATHNAMES } from "../i18n/pathnames";
import { routing } from "../i18n/routing";

/**
 * Where the site's policy (./csp) is enforced, area by area. next.config.ts loads this file, so it takes relative
 * imports only; ./csp stays the policy and nothing else.
 */
export type CspArea = "website" | "signIn" | "team";

/**
 * Where the policy is enforced. Everywhere else it only reports. The way back is one word, `false`, in five steps (ADR 0138):
 * 1. Nothing else is released between the release that says `true` and the end of its look.
 * 2. Vercel's "Instant Rollback" only while that release is the newest production deployment: our plan reaches the one
 *    before it and no other. Otherwise straight to step 3.
 * 3. The area's word to `false`, and release.
 * 4. Promote that deployment in Vercel by hand: after a rollback Vercel gives a new deployment no production domain by
 *    itself until one is promoted.
 * 5. `curl -I` on `/de/login` shows the report-only header alone. A tab that is open keeps the policy it was loaded with
 *    until its next full load.
 */
export const CSP_ENFORCED: Readonly<Record<CspArea, boolean>> = { website: true, signIn: true, team: true };

/**
 * The areas' pages, without the language; "/*" takes everything below as well. The website's are its fixed pages; the ones
 * whose address is a word of its language come from `SITE_PATHNAMES`. csp-areas.test.ts compares the list with app/[locale].
 */
const PAGES: Readonly<Record<CspArea, readonly string[]>> = {
  website: [
    "", "/portfolio", "/templates", "/changelog", "/service", "/melden", "/impressum", "/datenschutz", "/agb", "/i/*",
    // A fan's confirm, thanks and unsubscribe pages (ADR 0122): a word or two and a form to our own route.
    "/fans/confirm", "/fans/sent", "/fans/unsubscribe",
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

/**
 * Every area's addresses, whatever is switched on: their one policy also allows a creator's own clip (`ownClips` in ./csp).
 * The previews of the dashboard and of the team area show it, and a document that began on any of these addresses goes on
 * to them as it is: from the log-in, and from the website's way to the dashboard or to the log-in.
 */
export const areaSources = (): string[] => enforcedSources({ website: true, signIn: true, team: true });

/** Every address of some areas as the text of a RegExp. */
const addresses = (areas: readonly CspArea[]): string =>
  `/(?:${LOCALES})(?:${areas.flatMap((area) => PAGES[area]).map((page) => page.replace("/*", "(?:/.*)?")).join("|")})`;

/** The booking flow's and the manage page's addresses, whose own stricter policy is always enforced (`BOOKING_CSP_SOURCES` in next.config.ts). */
const BOOKING = "/[^/]+(?:/p/[^/]+)?/termin|/b(?:/.*)?";

/** Where a sign-in never begins, without the language: these pages load it anew. The team area joins them while it is off. */
const NOT_SIGN_IN = ["app", "checkout", "p", "termin"];

/**
 * Where a document may have begun to be the right one for an area, as the text of a RegExp for `OwnDocument`
 * (components/own-document.tsx); null: anywhere.
 * - The team area: under the enforced policy.
 * - Sign-in: on every page with a language but `NOT_SIGN_IN`. That takes in the website and our few other pages (the
 *   withdrawal, a page that is not there) while they only report: a sign-up must not load twice for people who came from there.
 * - The checkout: neither under the enforced policy, which names no payment provider, nor on a booking page, whose policy
 *   lets nobody pay or sign in. The second holds in every build, whatever is switched on.
 */
export function fittingStart(area: "signIn" | "team" | "checkout", on: Readonly<Record<CspArea, boolean>> = CSP_ENFORCED, production = isProductionBuild()): string | null {
  const strict = production ? AREAS.filter((name) => on[name]) : [];
  if (area === "checkout") return `^(?!(?:${[BOOKING, ...(strict.length > 0 ? [addresses(strict)] : [])].join("|")})/?$)`;
  if (!strict.includes(area)) return null;
  if (area === "team") return `^${addresses(strict)}/?$`;
  return `^/(?:${LOCALES})(?!/(?:${[...NOT_SIGN_IN, ...(on.team ? [] : ["admin"])].join("|")})(?:/|$))(?:/.*)?$`;
}
