import { expect, test, type Page } from "@playwright/test";

/**
 * The rain card and the rows to swipe (ADR 0094, audit items 8, 9 and 12). Elijah Buchan's rain card leads Shop as a
 * square and ends in the way to the jacket it sells, "Shop the Black Rain Jacket · €139", its price read from the
 * product at the card's address, which no tile repeats; from layout.work it stands on half the canvas, on the
 * products' own lines. Every row to swipe keeps 12 px between its cards and shows the next one at 360, 390 and 430 px.
 * A short's view count is heard once, as words. Phone and desktop, in de, en and ar.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const PATH = (locale: Locale) => `/${locale}/p/elijahbuchan`;
const RAIN = 'main a[href="https://buchan.store/products/cheetah-rain-jacket-water-reactive"]';
// The line ends in the price; the arrow after it is an icon after a word space (no text), hence `\s?`.
const LINE: Record<Locale, RegExp> = {
  en: /Shop the Black Rain Jacket · €139\s?$/,
  de: /Schwarze Regenjacke shoppen · 139\s€\s?$/,
  ar: /تسوّق سترة المطر السوداء · \u200F?139\s€\s?$/,
};

/** Every row to swipe on the page: its gap, and how much of its first cut card shows (0 to 1). */
const rows = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main ul, main ol")].flatMap((list) => {
      const first = list.firstElementChild;
      if (first?.tagName !== "LI" || !getComputedStyle(first).scrollSnapAlign.includes("start")) return [];
      let scroller: Element | null = list;
      while (scroller && !["auto", "scroll"].includes(getComputedStyle(scroller).overflowX)) scroller = scroller.parentElement;
      if (!scroller || scroller.scrollWidth <= scroller.clientWidth + 1) return [];
      const view = scroller.getBoundingClientRect();
      const start = Math.max(view.left, 0);
      const end = Math.min(view.right, document.documentElement.clientWidth);
      const boxes = [...list.children].map((item) => item.getBoundingClientRect());
      const rtl = getComputedStyle(list).direction === "rtl";
      // The next column (a two-row rail's second card stands under its first).
      const next = boxes.find((box) => Math.abs(box.left - (boxes[0]?.left ?? 0)) > 1);
      const lead = boxes[0];
      if (!lead || !next) return [];
      const gap = rtl ? lead.left - next.right : next.left - lead.right;
      const cut = boxes.find((box) => (rtl ? box.left < start - 0.5 : box.right > end + 0.5));
      const shown = cut ? (rtl ? cut.right - start : end - cut.left) / cut.width : 1;
      return [{ short: list.querySelector(".aspect-short") !== null, gap: Math.round(gap), shown }];
    }),
  );

for (const locale of LOCALES) {
  test(`${locale}: the rain card leads Shop, square, and ends in the black jacket's price; no tile repeats it`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PATH(locale));
    const shop = page.locator("[data-desk-body] section").first();
    const card = page.locator(RAIN);
    await expect(card).toHaveCount(1);
    // The first link a phone shows (the section's action for the canvas stands hidden in its title's row, ADR 0094).
    expect(await shop.locator("a:visible").first().getAttribute("href")).toBe("https://buchan.store/products/cheetah-rain-jacket-water-reactive");
    // Square: about four fifths of the 4:5 picture, the jacket and its print whole.
    const picture = await card.locator(":scope > span").first().boundingBox();
    expect(Math.abs((picture?.width ?? 0) - (picture?.height ?? Infinity))).toBeLessThanOrEqual(1);
    // The way to the jacket, set as a link is on a creator page (the link colour, bold), its price the product's;
    // the link's name ends with it.
    const line = card.locator('[data-block="product-rain-jacket-black"]');
    await expect(line).toHaveText(LINE[locale]);
    const style = await line.evaluate((element) => {
      const own = getComputedStyle(element);
      // The page's link colour, as the browser resolves it.
      const probe = document.createElement("span");
      probe.style.color = "var(--creator-accent-text)";
      element.append(probe);
      const link = getComputedStyle(probe).color;
      probe.remove();
      return { color: own.color, weight: own.fontWeight, link };
    });
    expect(style.color).toBe(style.link);
    expect(Number(style.weight)).toBeGreaterThanOrEqual(600);
    await expect(card).toHaveAccessibleName(LINE[locale]);
    // Four tiles under it, none of them to the card's jacket.
    const tiles = await shop.locator("ul > li[data-block] a").evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute("href")));
    expect(tiles).toHaveLength(4);
    expect(tiles).not.toContain("https://buchan.store/products/cheetah-rain-jacket-water-reactive");
  });

  test(`${locale} at 1440: the rain card stands on half the canvas, on the products' lines`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PATH(locale));
    const boxes = await page.evaluate((selector) => {
      const card = document.querySelector(selector);
      const picture = card?.firstElementChild?.getBoundingClientRect();
      const tiles = [...document.querySelectorAll("[data-desk-body] ul > li[data-block] > a[href*='/products/']")].slice(0, 2).map((tile) => tile.getBoundingClientRect());
      return { picture: picture ? { left: picture.left, right: picture.right, width: picture.width, height: picture.height } : null, tiles: tiles.map((tile) => ({ left: tile.left, right: tile.right })) };
    }, RAIN);
    expect(boxes.tiles).toHaveLength(2);
    const left = Math.min(...boxes.tiles.map((tile) => tile.left));
    const right = Math.max(...boxes.tiles.map((tile) => tile.right));
    expect(Math.abs((boxes.picture?.left ?? 0) - left)).toBeLessThanOrEqual(1);
    expect(Math.abs((boxes.picture?.right ?? 0) - right)).toBeLessThanOrEqual(1);
    expect(Math.abs((boxes.picture?.width ?? 0) - (boxes.picture?.height ?? Infinity))).toBeLessThanOrEqual(1);
  });

  for (const width of [360, 390, 430]) {
    test(`${locale} at ${String(width)} px: every row keeps 12 px between its cards and shows the next one`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(PATH(locale));
      const found = await rows(page);
      // BUCHAN's own clips under the rain card (ADR 0094, the founder's choice on 1 Dec 2026), the lookbook, the
      // shorts and the long videos.
      expect(found).toHaveLength(4);
      for (const row of found) {
        expect(row.gap).toBe(12);
        // The next card shows, a short about half of it (it was 0 % from 390 px), never whole.
        expect(row.shown).toBeGreaterThan(row.short ? 0.4 : 0.15);
        expect(row.shown).toBeLessThan(0.9);
      }
    });
  }
}

test("a short's view count is heard once, as words", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/de/p/nizar");
  await expect(page.getByRole("button", { name: /Erster Araber mit dem iPhone 18/ }).first()).toHaveAccessibleName("Video von YouTube abspielen: Erster Araber mit dem iPhone 18 1,8 Mio. Aufrufe");
});
