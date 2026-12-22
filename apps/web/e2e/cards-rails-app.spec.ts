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

/**
 * A row of shorts from layout.prose, where it stands in the column without the phone's gutter beside it: where the
 * scrolling list's box stands against its frame (the column), and where its first and last cards stand in it at the
 * start of the scroll and at its end. Lengths in px, along the reading direction (start and end, not left and right).
 */
const shortsRow = (page: Page, block: string) =>
  page.evaluate(async (id) => {
    const list = document.querySelector(`[data-block="${id}"] ul`);
    const frame = list?.parentElement;
    if (!(list instanceof HTMLElement) || !frame) return null;
    const rtl = getComputedStyle(list).direction === "rtl";
    const edges = frame.getBoundingClientRect();
    // Distances from the frame's start edge, measured inward (the frame does not move while the list scrolls).
    const along = (box: DOMRect) => ({ start: rtl ? edges.right - box.right : box.left - edges.left, end: rtl ? edges.right - box.left : box.right - edges.left });
    const width = edges.width;
    const cards = () => [...list.children].map((item) => along(item.getBoundingClientRect()));
    list.scrollLeft = 0;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const atStart = { list: along(list.getBoundingClientRect()), first: cards()[0], scrolls: list.scrollWidth > list.clientWidth + 1 };
    list.style.scrollSnapType = "none";
    list.scrollLeft = (rtl ? -1 : 1) * list.scrollWidth;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const atEnd = { list: along(list.getBoundingClientRect()), last: cards().at(-1) };
    list.style.scrollSnapType = "";
    list.scrollLeft = 0;
    return { width, atStart, atEnd };
  }, block);

for (const { path, block, widths, what } of [
  // The poster sample's music page in a template on the column (the picture baseline's poster captures at 1440).
  { path: (locale: Locale) => `/${locale}/directions/poster?template=atelier&chrome=0`, block: "shorts", widths: [768, 1440], what: "a column page's shorts" },
  // Chili's own clips on the canvas below layout.work, where the row of three still scrolls.
  { path: (locale: Locale) => `/${locale}/p/chilimassage`, block: "clips", widths: [768, 1024], what: "a canvas page's own clips" },
]) {
  for (const locale of ["de", "ar"] as const) {
    for (const width of widths) {
      test(`${locale} at ${String(width)} px: ${what} end on the column's edge, and keep 4 px for the first and last cards' focus rings`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path(locale));
        const row = await shortsRow(page, block);
        if (!row?.atStart.first || !row.atEnd.last) throw new Error(`no row of shorts "${block}"`);
        expect(row.atStart.scrolls, "the row scrolls").toBe(true);
        // The card the row cuts ends where the column's words end: the scrolling list's end is the column's end.
        expect(Math.abs(row.atStart.list.end - row.width), `the list's end against the column's end (${String(row.atStart.list.end)} of ${String(row.width)})`).toBeLessThanOrEqual(0.5);
        // The first card stands on the column's start edge, 4 px inside the list's box: room for its focus ring.
        expect(Math.abs(row.atStart.first.start)).toBeLessThanOrEqual(0.5);
        expect(row.atStart.first.start - row.atStart.list.start).toBeGreaterThanOrEqual(3.5);
        // At the end of the scroll the last card stands 4 px inside the list's end: room for its focus ring there too.
        expect(row.atEnd.list.end - row.atEnd.last.end).toBeGreaterThanOrEqual(3.5);
        expect(row.atEnd.list.end - row.atEnd.last.end).toBeLessThanOrEqual(4.5);
      });
    }
  }
}

// From layout.work the canvas row stands whole (Chili's three own clips share the canvas in thirds), so the 4 px for
// the first and last cards' focus rings stand at both ends of the list: it reaches 4 px past the column on each side,
// and the last card keeps no margin after it, which would make the whole row scroll by 4 px (ADR 0094).
for (const locale of ["de", "ar"] as const) {
  for (const width of [1280, 1440]) {
    test(`${locale} at ${String(width)} px: a canvas page's own clips stand whole from layout.work, with 4 px for the focus rings at both ends of the list`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${locale}/p/chilimassage`);
      const row = await shortsRow(page, "clips");
      if (!row?.atStart.first || !row.atEnd.last) throw new Error('no row of shorts "clips"');
      expect(row.atStart.scrolls, "the row stands whole, it does not scroll").toBe(false);
      // The list reaches 4 px past the column at both ends: room for the first and the last card's focus ring.
      expect(Math.abs(row.atStart.list.start + 4), `the list's start against the column's start (${String(row.atStart.list.start)})`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(row.atStart.list.end - row.width - 4), `the list's end against the column's end (${String(row.atStart.list.end)} of ${String(row.width)})`).toBeLessThanOrEqual(0.5);
      // The cards stand on the column's edges: the first on its start, the last on its end, 4 px inside the list's end.
      expect(Math.abs(row.atStart.first.start)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(row.atEnd.last.end - row.width)).toBeLessThanOrEqual(0.5);
      expect(row.atEnd.list.end - row.atEnd.last.end).toBeGreaterThanOrEqual(3.5);
      expect(row.atEnd.list.end - row.atEnd.last.end).toBeLessThanOrEqual(4.5);
    });
  }
}

test("a short's view count is heard once, as words", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/de/p/nizar");
  await expect(page.getByRole("button", { name: /Erster Araber mit dem iPhone 18/ }).first()).toHaveAccessibleName("Video von YouTube abspielen: Erster Araber mit dem iPhone 18 1,8 Mio. Aufrufe");
});
