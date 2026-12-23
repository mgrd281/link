import { expect, test, type Page } from "@playwright/test";

import { sitePath } from "../src/i18n/pathnames";

import { enterDemoCode } from "./auth";
import { applyCell, axe, cellName, matrix, runningAnimations, scrollAndSettle, type Cell } from "./matrix";
import { LOCALES, ROUTES } from "./routes";

/**
 * WCAG 2.2 AA (brand §11): zero axe violations on every route, locale and color scheme, through the screen matrix
 * (e2e/matrix.ts, programme phase G.8) at the project's viewport, in two passes (SA-3, phase G.2):
 *
 * - at rest with reduced motion, on the whole page, light and dark;
 * - with motion on (`no-preference`), light: each section scrolled into the lower third of the viewport, where a
 *   reveal tied to the scroll is still under way, and checked once the page's animations have finished or are idle.
 *   The dark scheme's colours are checked at rest; with motion it found exactly what light found (2026-12-19, both
 *   schemes, desktop and mobile: 86 of 540 runs failed beyond the three pages the programme first named, every one a
 *   contrast caught mid-reveal) at twice the time.
 *
 * KNOWN: the pages that fail the motion pass today, with the phase that empties the list. They still run, and what
 * axe finds on them is attached to the test as an annotation; every other page fails on any violation. Remove an
 * entry when its phase lands; never add one without naming that phase.
 */
// Emptied by D1 (2026-12-19): the website's reveals only move (no blur, no fade), the templates' sections rise without
// fading and their loops end. Add an entry only with the phase that will empty it.
const KNOWN_ROUTES_WITH_MOTION: ReadonlyMap<string, string> = new Map<string, string>([]);

const CELLS: Cell[] = [
  ...matrix({ locales: LOCALES, schemes: ["light", "dark"], motions: ["reduce"] }),
  ...matrix({ locales: LOCALES, schemes: ["light"], motions: ["no-preference"] }),
];

/**
 * Example pages on the templates whose motion D1 ended (Aura's aurora and halo, Signal's grid and caret), in the one
 * language each exists in, beside the template samples of ROUTES.
 */
const EXAMPLES: readonly { address: string; locale: Cell["locale"] }[] = [
  { address: "/de/p/merve-aksoy", locale: "de" },
  { address: "/en/p/mira-sol", locale: "en" },
  { address: "/en/p/rina-vex", locale: "en" },
];

/** The dashboard addresses of the motion pass (a demo account, signed in once per test). */
const APP_ROUTES = ["", "/editor", "/settings"] as const;

for (const cell of CELLS) {
  const addresses = [...ROUTES.map((route) => ({ route, address: `/${cell.locale}${sitePath(cell.locale, route)}` })), ...EXAMPLES.filter((example) => example.locale === cell.locale).map(({ address }) => ({ route: address, address }))];
  for (const { route, address } of addresses) {
    if (cell.motion === "reduce") {
      test(`axe: ${address} (${cell.scheme})`, async ({ page }) => {
        await applyCell(page, cell);
        await page.goto(address);
        await page.waitForLoadState("load");
        expect(await axe(page)).toEqual([]);
        // With reduced motion nothing moves on its own once the page is there (D1; only scroll-tied effects remain).
        if (cell.scheme === "light") expect(await runningAnimations(page)).toEqual([]);
      });
    } else {
      test(`axe with motion: ${address} (${cellName(cell)})`, async ({ page }, info) => {
        test.setTimeout(120_000);
        await applyCell(page, cell);
        await page.goto(address);
        await page.waitForLoadState("load");
        const found = await scrollAndSettle(page, (section) => axe(page, section));
        const known = KNOWN_ROUTES_WITH_MOTION.get(route);
        if (known !== undefined) {
          info.annotations.push({ type: `KNOWN until ${known}`, description: found.length ? found.join("\n") : "clean in this run" });
          return;
        }
        expect(found).toEqual([]);
      });
    }
  }
}

/** Signs up in demo mode and leaves the welcome flow with "Später" (the dashboard's Home is next). */
async function demoAccount(page: Page, locale: Cell["locale"]) {
  const name = `a11y-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: { de: "Später", en: "Skip for now", ar: "لاحقًا" }[locale], exact: true }).click();
  await page.waitForURL(`**/${locale}/app`);
}

// The dashboard (black and grey, ADR 0062): axe with motion on through the same scroll-and-settle pass, and with
// reduced motion nothing running on its own, on Home, Seite and Settings in German and Arabic.
for (const locale of ["de", "ar"] as const) {
  for (const motion of ["no-preference", "reduce"] as const) {
    test(`${motion === "reduce" ? "at rest" : "axe with motion"}: /${locale}/app, /editor, /settings`, async ({ page }) => {
      test.setTimeout(180_000);
      await applyCell(page, { locale, scheme: "light", motion });
      await demoAccount(page, locale);
      for (const route of APP_ROUTES) {
        await page.goto(`/${locale}/app${route}`);
        await page.waitForLoadState("load");
        await expect(page.locator("#main h1").first()).toBeVisible();
        if (motion === "reduce") {
          expect(await axe(page), route || "/").toEqual([]);
          expect(await runningAnimations(page), route || "/").toEqual([]);
        } else {
          expect(await scrollAndSettle(page, (section) => axe(page, section)), route || "/").toEqual([]);
        }
      }
    });
  }
}

test("html lang and dir follow the locale", async ({ page }) => {
  await page.goto("/ar/design");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await page.goto("/de/design");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});
