import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * The split desktop layout (ADR 0093) on its pilot, Elijah Buchan's page: from layout.work the profile
 * stands pinned beside the sections, with Shop and the Members Club always in view; below it the page
 * is the column it always was. Desktop project only (the viewports are set per test).
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PATH = (locale: string) => `/${locale}/p/elijahbuchan`;
const SHOP = 'a[href="https://buchan.store/"]';
const CLUB = 'a[href="https://buchan.store/pages/loyalty-program"]';

test.skip(({ isMobile }) => isMobile, "desktop widths only");

/** Rectangles the checks need, read in the page. */
async function measure(page: Page) {
  return page.evaluate(
    ({ shop, club }) => {
      const rect = (element: Element | null) => (element ? element.getBoundingClientRect().toJSON() : null) as DOMRect | null;
      const profile = document.querySelector<HTMLElement>("[data-split-profile]");
      const bar = document.querySelector("[data-privacy-notice='bar']");
      return {
        desktop: document.querySelector("[data-desktop]")?.getAttribute("data-desktop") ?? null,
        position: profile ? getComputedStyle(profile).position : null,
        profile: rect(profile),
        header: rect(profile?.querySelector("header") ?? null),
        photo: rect(profile?.querySelector("header > div") ?? null),
        content: rect(document.querySelector("[data-split-content]")),
        shop: rect(document.querySelector(shop)),
        club: rect(document.querySelector(club)),
        bar: rect(bar),
        fits: profile ? profile.scrollHeight <= profile.clientHeight + 1 : false,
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
  test(`${String(width)}×${String(height)}: profile pinned beside the sections, Shop and Club in view above the privacy bar`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(PATH("en"));
    await expect(page.locator("[data-privacy-notice='bar']")).toBeVisible();
    const box = await measure(page);
    expect(box.desktop).toBe("split");
    expect(box.position).toBe("sticky");
    expect(Math.abs((box.header?.width ?? 0) - 400)).toBeLessThanOrEqual(1);
    expect(box.profile?.x ?? 0).toBeLessThan(box.content?.x ?? 0);
    expect(box.fits).toBe(true);
    expect(box.overflowX).toBeLessThanOrEqual(0);
    expect(box.photo?.height ?? 0).toBeGreaterThanOrEqual(190);
    for (const link of [box.shop, box.club]) {
      expect(link?.top ?? -1).toBeGreaterThanOrEqual(0);
      expect(link?.bottom ?? Infinity).toBeLessThanOrEqual(box.bar?.top ?? height);
    }
  });
}

test("Shop stays in view while the sections scroll, and the page never scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH("en"));
  await page.evaluate(() => window.scrollTo(0, 2500));
  await expect.poll(async () => (await measure(page)).shop?.top ?? -1).toBeGreaterThan(0);
  const box = await measure(page);
  expect(box.shop?.bottom ?? Infinity).toBeLessThanOrEqual(900);
  expect(box.overflowX).toBeLessThanOrEqual(0);
});

test("Arabic: mirrored, the profile on the right", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH("ar"));
  const box = await measure(page);
  expect(box.desktop).toBe("split");
  expect(box.profile?.x ?? 0).toBeGreaterThan(box.content?.x ?? 0);
  expect(box.fits).toBe(true);
});

test("below layout.work the page is the column it always was", async ({ page }) => {
  await page.setViewportSize({ width: 1119, height: 900 });
  await page.goto(PATH("en"));
  const box = await measure(page);
  expect(box.position).toBe("static");
  expect(Math.round(box.profile?.width ?? 0)).toBe(560);
  // The portrait's ambient glow is still behind the column there.
  await expect(page.locator("[data-desktop] > div[aria-hidden]").first()).toBeVisible();
});

test("lookbook and videos are grids, the shorts page with buttons", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH("en"));
  // A grid that does not scroll is no scroll region once the page has measured it.
  await expect(page.getByRole("region", { name: "Lookbook, scrollable row" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Videos, scrollable row" })).toHaveCount(0);
  const back = page.getByRole("button", { name: "Scroll back" }).last();
  const on = page.getByRole("button", { name: "Scroll forward" }).last();
  await expect(on).toBeVisible();
  await expect(back).toHaveAttribute("aria-disabled", "true");
  const track = page.locator("[data-rail-group] [data-rail-track]").last();
  await on.scrollIntoViewIfNeeded();
  await on.click();
  await expect.poll(() => track.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  // The compact bar is not needed beside a pinned profile.
  await expect(page.locator(".poster-bar")).toBeHidden();
});

test("Tab reaches the profile's links before the sections", async ({ page }) => {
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
});

for (const locale of ["en", "de", "ar"] as const) {
  test(`axe finds nothing on the split page (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(PATH(locale));
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);
  });
}
