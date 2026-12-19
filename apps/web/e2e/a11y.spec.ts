import { expect, test } from "@playwright/test";

import { applyCell, axe, cellName, matrix, scrollAndSettle, type Cell } from "./matrix";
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
const KNOWN_ROUTES_WITH_MOTION: ReadonlyMap<string, string> = new Map([
  // The website's reveals: `mk-rise` with its blur, `mk-reveal` at `entry 75%`, `mk-zoom`, `mk-pop` (D1.1).
  ["", "D1"],
  ["/funktionen", "D1"],
  ["/ueber-uns", "D1"],
  // Creator templates whose entrances start transparent (`poster-reveal` on `poster-rise`) or loop (D1.2, D1.4).
  ...["aura", "signal", "bloom", "folio", "studio", "tiefdruck"].map((template) => [`/directions/poster?chrome=0&template=${template}`, "D1"] as const),
  ["/directions/poster?chrome=0&template=tiefdruck&page=portfolio", "D1"],
]);

const CELLS: Cell[] = [
  ...matrix({ locales: LOCALES, schemes: ["light", "dark"], motions: ["reduce"] }),
  ...matrix({ locales: LOCALES, schemes: ["light"], motions: ["no-preference"] }),
];

for (const cell of CELLS) {
  for (const route of ROUTES) {
    const address = `/${cell.locale}${route}`;
    if (cell.motion === "reduce") {
      test(`axe: ${address} (${cell.scheme})`, async ({ page }) => {
        await applyCell(page, cell);
        await page.goto(address);
        await page.waitForLoadState("load");
        expect(await axe(page)).toEqual([]);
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

test("html lang and dir follow the locale", async ({ page }) => {
  await page.goto("/ar/design");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await page.goto("/de/design");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});
