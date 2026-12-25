import { readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SITE_PATHNAMES } from "../i18n/pathnames";
import { areaSources, CSP_ENFORCED, enforcedSources, fittingStart, type CspArea } from "./csp-areas";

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
        const source = `${LANGUAGES}${word.replace(/\[\w+\]$/, ":path*")}`;
        const covered = sources.includes(source) || (word.startsWith("/admin") && sources.includes(`${LANGUAGES}/admin/:path*`));
        expect(covered, `${page} → ${source}`).toBe(true);
      }
    }
    for (const source of sources) expect(source).not.toMatch(/\/(app|checkout|p|design|directions|kuendigen|widerruf|termin)(\/|$)/);
  });
});

describe("areaSources", () => {
  it("are every area's addresses, whatever is switched on", () => {
    expect(areaSources()).toEqual(enforcedSources(ALL));
    for (const page of ["", "/preise", "/avv", "/avv/:path*", "/login", "/admin/:path*"]) expect(areaSources(), page).toContain(`${LANGUAGES}${page}`);
  });
});

/** Every state of the three words. */
const STATES = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) => ({ website: (bits & 1) > 0, signIn: (bits & 2) > 0, team: (bits & 4) > 0 }));
/** The booking flow's and the manage page's addresses: a stricter policy, always enforced. */
const BOOKING = ["/de/termin", "/ar/termin/", "/en/p/ronja-feldkamp/termin", "/mila/termin", "/Mila/Termin", "/b/mila", "/b/mila~en", "/b/mila/termine"];

describe("fittingStart", () => {
  const matches = (pattern: string | null, address: string) => pattern === null || new RegExp(pattern, "i").test(address);

  it("says anywhere for sign-in and the team area in development, with everything off, and while the area itself is off", () => {
    for (const area of ["signIn", "team"] as const) {
      expect(fittingStart(area, ALL, false)).toBeNull();
      expect(fittingStart(area, NONE, true)).toBeNull();
      expect(fittingStart(area, { ...ALL, [area]: false }, true)).toBeNull();
    }
  });

  it("lets the team area begin under the enforced policy only", () => {
    const team = fittingStart("team", ALL, true);
    for (const address of ["/de/admin", "/ar/admin/customers", "/en/login", "/de/preise", "/de", "/en/i/abc"]) expect(matches(team, address), address).toBe(true);
    for (const address of ["/de/app", "/u/mira", "/de/administrator", "/de/checkout/pro", "/mira", ...BOOKING]) expect(matches(team, address), address).toBe(false);
  });

  it("lets sign-in begin on every page of ours but the dashboard, the checkout, the example pages and the booking pages", () => {
    // Every page there is, decided: a new folder of app/[locale] stands on one of the two lists.
    const elsewhere = /^\/(app|checkout|p|termin)(\/|$)/;
    const all = pages().map((page) => page.replace("[...rest]", "nothing-here").replace(/\[\w+\]/g, "x1"));
    expect(all).toEqual(expect.arrayContaining(["", "/widerruf", "/widerrufsbelehrung", "/design", "/kuendigen", "/nothing-here", "/admin/customers"]));
    for (const state of STATES.filter(({ signIn }) => signIn)) {
      const signIn = fittingStart("signIn", state, true);
      for (const page of all) {
        // The team area only while its own policy is enforced.
        const fits = page.startsWith("/admin") ? state.team : !elsewhere.test(page);
        for (const locale of ["de", "ar"]) expect(matches(signIn, `/${locale}${page}`), `${JSON.stringify(state)} /${locale}${page}`).toBe(fits);
      }
      for (const address of ["/en/pricing", "/ar/", "/de/apple", "/de/preise/"]) expect(matches(signIn, address), address).toBe(true);
      for (const address of [...BOOKING, "/", "/mila", "/u/mira", "/dex", "/DE/App"]) expect(matches(signIn, address), address).toBe(false);
    }
  });

  it("refuses the checkout the enforced addresses, and every address with the booking routes' policy in every state", () => {
    const checkout = fittingStart("checkout", { ...NONE, signIn: true }, true);
    for (const address of ["/de/login", "/en/signup/"]) expect(matches(checkout, address), address).toBe(false);
    for (const state of STATES) {
      for (const production of [true, false]) {
        const fits = fittingStart("checkout", state, production);
        for (const address of BOOKING) expect(matches(fits, address), `${JSON.stringify(state)} ${address}`).toBe(false);
        for (const address of ["/de/app", "/de/checkout/pro", "/de/app/settings/plan", "/mila", "/de/p/ronja-feldkamp", "/de/terminal", "/bernd"]) expect(matches(fits, address), address).toBe(true);
        for (const [address, area] of [["/de/admin", "team"], ["/de/preise", "website"], ["/de/login", "signIn"]] as const) expect(matches(fits, address), address).toBe(!(production && state[area]));
      }
    }
  });

  it("ships with nothing enforced until the release that switches it on", () => {
    expect(Object.keys(CSP_ENFORCED).sort()).toEqual(["signIn", "team", "website"]);
  });
});
