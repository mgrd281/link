import { expect, test } from "@playwright/test";

import { sitePath } from "../src/i18n/pathnames";

/**
 * Programme phase G.6: on the website at 1440 px, the header's logo starts where the page's first heading starts (the
 * left edge in de and en, the right edge in ar), so the page reads from one start line. Measured to the pixel (±1 for
 * rounding).
 *
 * KNOWN: the pages whose first heading stands elsewhere today, with the phase that empties the list. The test fails on
 * any other page and on a KNOWN page that lines up, so the list only shrinks.
 *
 * Desktop project only (the file name keeps it out of the mobile project, see playwright.config.ts).
 */
const PAGES = [
  "",
  "/portfolio",
  "/funktionen",
  "/templates",
  "/hilfe",
  "/kontakt",
  "/ueber-uns",
  "/changelog",
  "/sicherheit",
  "/melden",
  "/impressum",
  "/datenschutz",
  "/agb",
] as const;

/**
 * Measured 2026-12-19: every page lines up (0 px) but the three legal pages, whose prose column is centred and starts
 * 216 px inside the logo's line (the programme expected the home page here; its hero heading lines up). D3 (website)
 * empties the list.
 */
const LEGAL = ["/impressum", "/datenschutz", "/agb"];
const KNOWN: Readonly<Record<"de" | "en" | "ar", readonly string[]>> = { de: LEGAL, en: LEGAL, ar: LEGAL };

for (const locale of ["de", "en", "ar"] as const) {
  test(`G.6: the logo and the first heading share one start edge at 1440 px (${locale})`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const off: string[] = [];
    const measured: string[] = [];
    for (const path of PAGES) {
      await page.goto(`/${locale}${sitePath(locale, path)}`);
      await page.waitForLoadState("load");
      const edges = await page.evaluate((rtl) => {
        const logo = document.querySelector('header a[aria-label="Linkyo"] svg') ?? document.querySelector('header a[aria-label="Linkyo"]');
        const heading = document.querySelector("main h1, main h2");
        if (!logo || !heading) return null;
        // The heading's text, not its box: a heading that fills its column starts where its first line starts.
        const range = document.createRange();
        range.selectNodeContents(heading);
        const text = [...range.getClientRects()].filter((rect) => rect.width > 0);
        const box = text.length ? text : [heading.getBoundingClientRect()];
        const start = rtl ? Math.max(...box.map((rect) => rect.right)) : Math.min(...box.map((rect) => rect.left));
        const logoBox = logo.getBoundingClientRect();
        return { logo: rtl ? logoBox.right : logoBox.left, heading: start };
      }, locale === "ar");
      expect(edges, `${path || "/"}: a header logo and a heading in main`).not.toBeNull();
      const delta = Math.round((edges?.heading ?? 0) - (edges?.logo ?? 0));
      measured.push(`${path || "/"} ${String(delta)} px`);
      if (Math.abs(delta) > 1) off.push(path || "/");
    }
    test.info().annotations.push({ type: "logo-vs-heading", description: measured.join(", ") });
    expect(off, measured.join(", ")).toEqual(KNOWN[locale]);
  });
}
