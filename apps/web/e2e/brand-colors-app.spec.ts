import { expect, test } from "@playwright/test";

/**
 * Elijah Buchan's page wears his shop's two colours (ADR 0094, audit item 67): the brown (swatch
 * `umber`) is the accent and the neutral, so Shop is brown with a white label on a near-white page; the
 * lime (swatch `chartreuse`) is the page's spot, set as two variables for the one element that may show
 * it (a fill under a brown label, never text). Phone and desktop, in de, en and ar.
 */

// The page's own Shop (in <main>), not the compact bar's copy of it (ADR 0094, audit item 21).
const SHOP = 'main a[href="https://buchan.store/"]';

for (const locale of ["de", "en", "ar"] as const) {
  test(`${locale}: Shop is BUCHAN's brown with a white label, the page near white, the lime ready as the spot`, async ({ page }) => {
    await page.goto(`/${locale}/p/elijahbuchan`);
    const colours = await page.evaluate((shop) => {
      const root = document.querySelector<HTMLElement>(".poster-scope");
      const link = document.querySelector<HTMLElement>(shop);
      if (!root || !link) return null;
      const vars = getComputedStyle(root);
      return {
        page: vars.backgroundColor,
        spot: vars.getPropertyValue("--creator-spot").trim(),
        spotFg: vars.getPropertyValue("--creator-spot-fg").trim(),
        shop: getComputedStyle(link).backgroundColor,
        label: getComputedStyle(link).color,
      };
    }, SHOP);
    expect(colours).toEqual({
      page: "rgb(249, 245, 243)",
      spot: "#D9F523",
      spotFg: "#473A33",
      shop: "rgb(71, 58, 51)",
      label: "rgb(255, 255, 255)",
    });
  });
}
