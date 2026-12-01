import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * The canvas desktop layout (ADR 0093) on its pilot, Elijah Buchan's page: from layout.work the
 * portfolio's division of the wide canvas. The profile's words with Shop and the Members Club stand
 * beside a large photo; every section runs across the canvas under a numbered hairline, its media in
 * grids. Below layout.work the page is the column it always was. Desktop project only (the viewports
 * are set per test).
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PATH = (locale: string) => `/${locale}/p/elijahbuchan`;
// The page's own Shop (in <main>), not the compact bar's copy of it (ADR 0094, audit item 21).
const SHOP = 'main a[href="https://buchan.store/"]';
const CLUB = 'a[href="https://buchan.store/pages/loyalty-program"]';

test.skip(({ isMobile }) => isMobile, "desktop widths only");

/** Rectangles the checks need, read in the page. */
async function measure(page: Page) {
  return page.evaluate(
    ({ shop, club }) => {
      const rect = (element: Element | null) => (element ? element.getBoundingClientRect().toJSON() : null) as DOMRect | null;
      const hero = document.querySelector<HTMLElement>("[data-desk-hero]");
      const corner = document.querySelector("[data-hero-share='corner']");
      return {
        desktop: document.querySelector("[data-desktop]")?.getAttribute("data-desktop") ?? null,
        display: hero ? getComputedStyle(hero).display : null,
        hero: rect(hero),
        photo: rect(hero?.querySelector("header > div") ?? null),
        name: rect(document.querySelector("h1")),
        shop: rect(document.querySelector(shop)),
        club: rect(document.querySelector(club)),
        code: rect(document.querySelector("[data-link-code]")),
        // Share alone at the end of the actions (ADR 0094, audit item 36): the row's button, and no line before it.
        share: rect(document.querySelector("[data-hero-share='row'] button")),
        rule: rect(document.querySelector("[data-hero-share='row'] > span.h-px")),
        corner: corner ? getComputedStyle(corner).display : null,
        socials: rect(document.querySelector("[data-desk-hero] ul[data-block='socials']")),
        bar: rect(document.querySelector("[data-privacy-notice='bar']")),
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
      };
    },
    { shop: SHOP, club: CLUB },
  );
}

for (const [width, height] of [
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1920, 1080],
] as const) {
  test(`${String(width)}×${String(height)}: the words and both links beside the photo, in the first view, no privacy bar over them`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(PATH("en"));
    // The privacy bar waits for the videos (ADR 0094): nothing covers the first view.
    await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
    const box = await measure(page);
    expect(box.desktop).toBe("canvas");
    expect(box.display).toBe("grid");
    // Six of twelve columns of the canvas (1120 wide from 1168 px; narrower screens keep their gutters).
    const canvas = Math.min(1120, width - 48);
    expect(Math.abs((box.photo?.width ?? 0) - ((canvas - 11 * 24) / 2 + 5 * 24))).toBeLessThanOrEqual(1);
    expect(box.photo?.x ?? 0).toBeGreaterThan((box.name?.right ?? Infinity) - 1);
    // The photo ends above the fold.
    expect(box.photo?.bottom ?? Infinity).toBeLessThanOrEqual(height);
    for (const link of [box.shop, box.club]) {
      expect(link?.right ?? Infinity).toBeLessThan(box.photo?.x ?? 0);
      expect(link?.bottom ?? Infinity).toBeLessThanOrEqual(height);
    }
    // The Club's code (ADR 0094) stands under it, beside the photo too.
    expect(box.code?.top ?? 0).toBeGreaterThanOrEqual((box.club?.bottom ?? Infinity) - 1);
    expect(box.code?.right ?? Infinity).toBeLessThan(box.photo?.x ?? 0);
    if (height >= 900) expect(box.code?.bottom ?? Infinity).toBeLessThanOrEqual(height);
    // Share closes the actions (audit item 36): under the code, at the column's end with no hairline, 44 px, before
    // the profiles; the photo's corner holds none at any width.
    expect(box.share?.top ?? 0).toBeGreaterThanOrEqual((box.code?.bottom ?? Infinity) - 1);
    expect(Math.round(box.share?.width ?? 0)).toBe(44);
    expect(Math.round(box.share?.height ?? 0)).toBe(44);
    expect(Math.abs((box.share?.right ?? 0) - (box.shop?.right ?? Infinity))).toBeLessThanOrEqual(1);
    expect(box.rule).toBeNull();
    expect(box.socials?.top ?? 0).toBeGreaterThanOrEqual((box.share?.bottom ?? Infinity) - 1);
    expect(box.corner).toBeNull();
    expect(box.bar).toBeNull();
    // The name stands on one line.
    expect(box.name?.height ?? Infinity).toBeLessThan(110);
    expect(box.overflowX).toBeLessThanOrEqual(0);
  });
}

test("1366×657 (a browser window on a laptop): nothing in the hero is covered", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 657 });
  await page.goto(PATH("de"));
  // No privacy bar at load (ADR 0094), so nothing at all lies over the hero's links.
  await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
  const covered = await page.evaluate(() => {
    const hero = document.querySelector("[data-desk-hero]");
    return [...(hero?.querySelectorAll<HTMLElement>("a, button") ?? [])].flatMap((element) => {
      const box = element.getBoundingClientRect();
      if (box.bottom <= 0 || box.top >= window.innerHeight) return [];
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (!hit || hit === element || element.contains(hit)) return [];
      return [element.getAttribute("aria-label") ?? (element.textContent.trim() || element.tagName)];
    });
  });
  expect(covered).toEqual([]);
  const box = await measure(page);
  expect(box.photo?.bottom ?? Infinity).toBeLessThanOrEqual(657);
});

test("sections run across the canvas: four products, the lookbook's bento, the video feature and the five shorts in one row", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH("en"));
  const rows = await page.evaluate(() => {
    const tops = (selector: string) => [...document.querySelectorAll(selector)].map((element) => Math.round(element.getBoundingClientRect().top));
    const widths = (selector: string) => [...document.querySelectorAll(selector)].map((element) => Math.round(element.getBoundingClientRect().width));
    return {
      products: tops("[data-desk-body] ul > li[data-block] > a[href*='/products/']"),
      shorts: tops("[data-desk-body] [data-scroll-track] > li:has(.aspect-short)"),
      videos: widths("[data-desk-body] [data-scroll-track] > li:has(.aspect-video) > :first-child"),
    };
  });
  expect(rows.products).toHaveLength(4);
  expect(new Set(rows.products).size).toBe(1);
  expect(rows.shorts).toHaveLength(5);
  expect(new Set(rows.shorts).size).toBe(1);
  // The highlighted video in eight columns, the three others a third each.
  expect(rows.videos[0] ?? 0).toBeGreaterThan(2 * (rows.videos[1] ?? Infinity));
  // A grid that does not scroll is no scroll region, and nothing here needs paging.
  await expect(page.getByRole("region", { name: "Lookbook, scrollable row" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Videos, scrollable row" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Shorts, scrollable row" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: /scrollable row/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Scroll forward" })).toHaveCount(0);
  // The highlighted video is the full player card, the row's tiles small ones.
  const plays = await page.locator("[data-desk-body] [data-scroll-track] > li:has(.aspect-video) button > span.place-items-center[aria-hidden] > span").evaluateAll((spans) => spans.map((span) => Math.round(span.getBoundingClientRect().width)));
  expect(plays).toEqual([56, 40, 40, 40]);
  await expect(page.getByText("Loads from YouTube only when you play it.")).toHaveCount(1);
  // Titles open under a numbered hairline (ADR 0094: Shop, Lookbook, Videos, About, Contact & more).
  await expect(page.getByRole("heading", { name: "Shop", exact: true })).toContainText("01");
  await expect(page.getByRole("heading", { name: "Contact & more", exact: true })).toContainText("05");
});

test("the compact bar comes once the hero has gone by, across the window, its row in the canvas, with Shop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH("en"));
  await expect(page.locator(".poster-bar")).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 2000));
  await expect(page.locator(".poster-bar")).toBeVisible();
  expect((await measure(page)).overflowX).toBeLessThanOrEqual(0);
  // ADR 0094, audit item 21: solid and across the window (a hairline from edge to edge), its row the canvas's 1120 px;
  // Shop in its own word, named by its title; the avatar and the name one button back to the top.
  const bar = await page.locator("section.poster-bar").evaluate((element) => {
    const box = element.getBoundingClientRect();
    const avatar = element.querySelector("button > span")?.getBoundingClientRect();
    const style = getComputedStyle(element);
    return { x: box.x, width: box.width, window: document.documentElement.clientWidth, avatar: avatar?.left ?? 0, blur: style.backdropFilter, fill: style.backgroundColor };
  });
  expect(bar.x).toBe(0);
  expect(Math.round(bar.width)).toBe(bar.window);
  expect(Math.round(bar.avatar)).toBe(Math.round((bar.window - 1120) / 2));
  expect(bar.blur).toBe("none");
  expect(bar.fill).toBe("rgb(249, 245, 243)");
  const shop = page.locator("section.poster-bar").getByRole("link", { name: "Shop BUCHAN", exact: true });
  await expect(shop).toHaveText("Shop");
  await expect(page.locator("section.poster-bar").getByRole("button", { name: "Elijah Buchan, back to top", exact: true })).toBeVisible();
});

test("Arabic: mirrored, the photo on the left", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH("ar"));
  const box = await measure(page);
  expect(box.desktop).toBe("canvas");
  expect(box.photo?.right ?? Infinity).toBeLessThan(box.name?.x ?? 0);
  expect(box.shop?.x ?? 0).toBeGreaterThan(box.photo?.right ?? Infinity);
});

test("below layout.work the page is the column, its photo capped, no glow, Share under the actions", async ({ page }) => {
  await page.setViewportSize({ width: 1119, height: 900 });
  await page.goto(PATH("en"));
  const box = await measure(page);
  expect(box.display).toBe("block");
  expect(Math.round(box.photo?.width ?? 0)).toBe(560);
  // 4:5 (700 px): a hero that opens with actions is never taller than the screen less 2 × spacing-24 (708 px here,
  // ADR 0094, audit item 1), so at this size it is the whole 4:5 photo.
  expect(Math.round(box.photo?.height ?? 0)).toBe(Math.min(700, 900 - 192));
  // Shop starts in the first view, a whole finger's target (44 px) of it at least.
  expect((box.shop?.top ?? Infinity) + 44).toBeLessThanOrEqual(900);
  // No ambient glow on a canvas page at any width (audit item 31).
  await expect(page.locator("[data-desktop] > div[aria-hidden]")).toHaveCount(0);
  await expect(page.locator("img.blur-ambient")).toHaveCount(0);
  // Share closes the actions, in the middle under them; nothing sits on the photo (audit item 36, the founder's choice).
  expect(box.corner).toBeNull();
  const share = page.getByRole("button", { name: "Share page" });
  await expect(share).toHaveCount(1);
  const row = await share.boundingBox();
  expect(row?.y ?? 0).toBeGreaterThanOrEqual((box.code?.bottom ?? Infinity) - 1);
  expect(row?.y ?? 0).toBeGreaterThanOrEqual(box.photo?.bottom ?? Infinity);
  expect(Math.abs((row?.x ?? 0) + (row?.width ?? 0) / 2 - ((box.shop?.x ?? 0) + (box.shop?.width ?? 0) / 2))).toBeLessThanOrEqual(1);
});

test("on a phone every video is the shelf's small card and the rows scroll, as in the column", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PATH("en"));
  const plays = await page.locator("[data-desk-body] [data-scroll-track] > li:has(.aspect-video) button > span.place-items-center[aria-hidden] > span").evaluateAll((spans) => spans.map((span) => Math.round(span.getBoundingClientRect().width)));
  expect(plays).toEqual([40, 40, 40, 40]);
  await expect(page.getByText("Loads from YouTube only when you play it.")).toBeHidden();
  await expect(page.getByRole("region", { name: "Videos, scrollable row" })).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Shorts, scrollable row" })).toHaveCount(1);
});

test("Tab reaches Shop, the Club and its code, Share and the socials before the sections", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH("en"));
  const shop = page.locator(SHOP);
  for (let presses = 0; presses < 12; presses += 1) {
    await page.keyboard.press("Tab");
    if (await shop.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(shop).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(CLUB)).toBeFocused();
  // The button that copies the Club's code comes right after the Club (ADR 0094).
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Copy code WELCOME10", exact: true })).toBeFocused();
  // Then Share, at the end of the actions (audit item 36), then the profiles to follow (audit item 1).
  await page.keyboard.press("Tab");
  await expect(page.locator("[data-hero-share='row'] button")).toBeFocused();
  for (const name of ["Instagram", "TikTok", "YouTube"]) {
    await page.keyboard.press("Tab");
    await expect(page.locator("[data-desk-hero]").getByRole("link", { name, exact: true })).toBeFocused();
  }
  // Then the first section, from its title's row: Shop's way to every product (ADR 0094, audit item 25).
  await page.keyboard.press("Tab");
  await expect(page.locator("[data-desk-body] a").first()).toBeFocused();
  await expect(page.locator("[data-desk-body] a").first()).toHaveAttribute("data-section-action", "head");
});

for (const [locale, width, height] of [
  ["en", 1440, 900],
  ["de", 1440, 900],
  ["ar", 1440, 900],
  ["en", 1280, 720],
] as const) {
  test(`axe finds nothing on the canvas page (${locale}, ${String(width)}×${String(height)})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(PATH(locale));
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);
  });
}
