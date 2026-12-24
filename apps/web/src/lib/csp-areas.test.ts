import { readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SITE_PATHNAMES } from "../i18n/pathnames";
import { CSP_ENFORCED, enforcedSources, fittingStart, type CspArea } from "./csp-areas";

const ALL: Record<CspArea, boolean> = { website: true, signIn: true, team: true };
const NONE: Record<CspArea, boolean> = { website: false, signIn: false, team: false };
const LANGUAGES = "/:locale(de|en|ar)";

/** The pages of app/[locale] as addresses, route groups left out. */
function pages(folder = path.resolve(import.meta.dirname, "../app/[locale]"), at = ""): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return pages(path.join(folder, entry.name), entry.name.startsWith("(") ? at : `${at}/${entry.name}`);
    return entry.name === "page.tsx" ? [at] : [];
  });
}

/** Not the website's, not sign-in, not the team area: these stay report-only. */
const REPORT_ONLY = /^\/(app|checkout|p|design|directions|kuendigen|widerruf|widerrufsbelehrung|termin|\[\.\.\.rest\])(\/|$)/;

describe("enforcedSources", () => {
  it("is empty with every area off, and leaves one area out when its word is false (the way back)", () => {
    expect(enforcedSources(NONE)).toEqual([]);
    const all = enforcedSources(ALL);
    for (const area of Object.keys(ALL) as CspArea[]) {
      const without = enforcedSources({ ...ALL, [area]: false });
      const own = enforcedSources({ ...NONE, [area]: true });
      expect(own.length, area).toBeGreaterThan(0);
      expect(without, area).toEqual(all.filter((source) => !own.includes(source)));
    }
  });

  it("names the team area's pages and its API, sign-up and login", () => {
    expect(enforcedSources({ ...NONE, team: true })).toEqual([`${LANGUAGES}/admin/:path*`, "/api/admin/:path*"]);
    expect(enforcedSources({ ...NONE, signIn: true })).toEqual([`${LANGUAGES}/login`, `${LANGUAGES}/signup`]);
  });

  it("lists every page of the website, in every word its address has (a new page is a decision, not an accident)", () => {
    const sources = enforcedSources(ALL);
    const fixed = pages().filter((page) => !REPORT_ONLY.test(page));
    expect(fixed.length).toBeGreaterThan(15);
    for (const page of fixed) {
      const words = Object.values((SITE_PATHNAMES as Record<string, Record<string, string>>)[page] ?? { page });
      for (const word of words) {
        const source = `${LANGUAGES}${word.replace("[code]", ":path*")}`;
        const covered = sources.includes(source) || (word.startsWith("/admin") && sources.includes(`${LANGUAGES}/admin/:path*`));
        expect(covered, `${page} → ${source}`).toBe(true);
      }
    }
    for (const source of sources) expect(source).not.toMatch(/\/(app|checkout|p|design|directions|kuendigen|widerruf|termin)(\/|$)/);
  });
});

describe("fittingStart", () => {
  const matches = (pattern: string | null, address: string) => new RegExp(pattern ?? "$^", "i").test(address);

  it("says anywhere in development, with everything off, and for an area that is off", () => {
    expect(fittingStart("team", ALL, false)).toBeNull();
    for (const area of ["signIn", "team", "checkout"] as const) expect(fittingStart(area, NONE, true)).toBeNull();
    expect(fittingStart("team", { ...ALL, team: false }, true)).toBeNull();
    expect(fittingStart("signIn", { ...ALL, signIn: false }, true)).toBeNull();
  });

  it("lets the team area begin under the enforced policy only", () => {
    const team = fittingStart("team", ALL, true);
    for (const address of ["/de/admin", "/ar/admin/customers", "/en/login", "/de/preise", "/de", "/en/i/abc"]) expect(matches(team, address), address).toBe(true);
    for (const address of ["/de/app", "/u/mira", "/de/administrator", "/de/checkout/pro", "/mira"]) expect(matches(team, address), address).toBe(false);
  });

  it("lets sign-in begin on the website too, also while the website only reports", () => {
    const signIn = fittingStart("signIn", { ...ALL, website: false }, true);
    for (const address of ["/en/pricing", "/de", "/de/signup", "/de/admin"]) expect(matches(signIn, address), address).toBe(true);
    expect(matches(signIn, "/de/app")).toBe(false);
  });

  it("refuses the checkout exactly the enforced addresses", () => {
    const checkout = fittingStart("checkout", { ...NONE, signIn: true }, true);
    expect(matches(checkout, "/de/login")).toBe(false);
    for (const address of ["/de/app", "/de/preise", "/de/checkout/pro", "/de/admin"]) expect(matches(checkout, address), address).toBe(true);
  });

  it("ships with nothing enforced until the release that switches it on", () => {
    expect(Object.keys(CSP_ENFORCED).sort()).toEqual(["signIn", "team", "website"]);
  });
});
