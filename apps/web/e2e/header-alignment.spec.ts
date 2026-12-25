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
  "/preise",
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
  "/avv",
] as const;

/** Empty since D3: the legal pages' prose column starts on the logo's line too. */
const KNOWN: Readonly<Record<"de" | "en" | "ar", readonly string[]>> = { de: [], en: [], ar: [] };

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
