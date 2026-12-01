import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * The first view of a creator page (ADR 0094, audit items 1, 36 and 31). A hero that opens with actions (the
 * portrait, mono and duotone heroes with the page's opening links or its contact action) caps its photo at the
 * screen less 2 × spacing-24 and sets the name, the role, the line about the work and the actions before the
 * profiles and the numbers, so the first action is in the first view of the phones most visitors come from
 * (an in-app browser leaves about 610 to 670 px). Share is always there: in the middle under the actions (never on
 * the photo), reachable by Tab and named at load. The compact bar is a named landmark. The privacy notice never
 * shows at load.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
// The page's own Shop (in <main>), not the compact bar's copy of it (ADR 0094, audit item 21).
const SHOP = 'main a[href="https://buchan.store/"]';
const CLUB = 'a[href="https://buchan.store/pages/loyalty-program"]';
const SHARE = { en: "Share page", de: "Seite teilen", ar: "شارك الصفحة" } as const;
const QUICK = { en: "Quick access", de: "Schnellzugriff", ar: "وصول سريع" } as const;
const SIZES = [
  [360, 640],
  [375, 667],
  [390, 664],
  [390, 844],
  [768, 1024],
] as const;

/** Where the hero's parts stand, read in the page. */
async function heroBoxes(page: Page) {
  return page.evaluate(
    ({ shop, club }) => {
      const rect = (element: Element | null | undefined) => (element ? element.getBoundingClientRect().toJSON() : null) as DOMRect | null;
      const header = document.querySelector("header");
      const words = header?.querySelectorAll(":scope > div")[1];
      return {
        photo: rect(header?.querySelector(":scope > div")),
        name: rect(header?.querySelector("h1")),
        role: rect(words?.querySelector(":scope > p")),
        bio: rect(words?.querySelectorAll(":scope > p")[1]),
        shop: rect(document.querySelector(shop)),
        club: rect(document.querySelector(club)),
        socials: rect(header?.querySelector("ul[data-block='socials']")),
        stats: rect(header?.querySelector("dl")),
        label: rect(document.querySelector("[data-preview-badge]")),
        height: window.innerHeight,
        width: window.innerWidth,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
      };
    },
    { shop: SHOP, club: CLUB },
  );
}

for (const locale of ["en", "de", "ar"] as const) {
  test(`${locale}: Shop ends inside the first view at 360×640, 375×667, 390×664, 390×844 and 768×1024`, async ({ page }) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.goto(`/${locale}/p/elijahbuchan`);
      await page.evaluate(() => document.fonts.ready);
      // Nothing lies over the first view at load (the privacy notice waits for the videos).
      await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
      const box = await heroBoxes(page);
      const at = `${String(width)}×${String(height)}`;
      // Shop ends in the first view; on the smallest phone in German (its subtitle on two lines under a taller photo,
      // the founder's choice) at least its first 44 px, a whole finger's target, are in it.
      // (1 px for the browser's sub-pixel layout.)
      if (locale === "de" && width === 360) expect((box.shop?.top ?? Infinity) + 44, at).toBeLessThanOrEqual(height);
      else expect(box.shop?.bottom ?? Infinity, at).toBeLessThanOrEqual(height + 1);
      // The photo: 4:5, never taller than the screen less 2 × spacing-24 (192 px).
      expect(Math.round(box.photo?.height ?? 0), at).toBe(Math.min(Math.round((box.photo?.width ?? 0) * 1.25), height - 192));
      // The order: name, role, the line about the work, Shop, the Club, then the profiles and the numbers.
      const tops = [box.name, box.role, box.bio, box.shop, box.club, box.socials, box.stats].map((rect) => Math.round(rect?.top ?? -1));
      expect(tops.every((top) => top >= 0), at).toBe(true);
      expect([...tops].sort((a, b) => a - b), at).toEqual(tops);
      expect(box.overflowX, at).toBeLessThanOrEqual(0);
    }
  });

  test(`${locale}: Share stands in the middle under the actions, not on the photo, named and reachable at load`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto(`/${locale}/p/elijahbuchan`);
    // One Share in the accessibility tree at load (the compact bar's is hidden until the hero has gone by).
    const share = page.getByRole("button", { name: SHARE[locale], exact: true });
    await expect(share).toHaveCount(1);
    await expect(share).toBeVisible();
    expect(await page.locator("header").ariaSnapshot()).toContain(`button "${SHARE[locale]}"`);
    const box = await share.boundingBox();
    const hero = await heroBoxes(page);
    expect(Math.round(box?.width ?? 0)).toBe(44);
    expect(Math.round(box?.height ?? 0)).toBe(44);
    // In the middle of the line, under the Club (and its code), above the profiles; nothing on the photo.
    expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - hero.width / 2)).toBeLessThanOrEqual(1);
    expect(box?.y ?? 0).toBeGreaterThanOrEqual(hero.club?.bottom ?? Infinity);
    expect(box?.y ?? 0).toBeGreaterThanOrEqual(hero.photo?.bottom ?? Infinity);
    expect((box?.y ?? Infinity) + (box?.height ?? 0)).toBeLessThanOrEqual(hero.socials?.top ?? 0);
    await expect(page.locator("[data-hero-share='corner']")).toHaveCount(0);
    // A solid fill (the page's own colour), a hairline, the template's square corners.
    const look = await share.evaluate((button) => {
      const style = getComputedStyle(button);
      const page = getComputedStyle(document.querySelector(".poster-scope") ?? document.body);
      return { fill: style.backgroundColor, page: page.backgroundColor, border: style.borderTopWidth, radius: style.borderTopLeftRadius, shadow: style.boxShadow };
    });
    expect(look.fill).toBe(look.page);
    expect(look.border).toBe("1px");
    expect(Number.parseFloat(look.radius)).toBeLessThan(22);
    expect(look.shadow).toBe("none");
    // Tab reaches it with the page at its top, after the hero's own links.
    for (let presses = 0; presses < 20; presses += 1) {
      await page.keyboard.press("Tab");
      if (await share.evaluate((element) => element === document.activeElement)) break;
    }
    await expect(share).toBeFocused();
    await expect(page.locator(SHOP)).not.toBeFocused();
    // The profiles' row stays a row of profiles to follow.
    await expect(page.locator("header ul[data-block='socials']").getByRole("button")).toHaveCount(0);
  });

  test(`${locale}: the compact bar is a named landmark once it shows`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/${locale}/p/elijahbuchan`);
    const bar = page.getByRole("region", { name: QUICK[locale], exact: true });
    await expect(bar).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 2400));
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: SHARE[locale], exact: true })).toBeVisible();
  });

  test(`${locale}: axe finds nothing in the first view at 390×664`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/${locale}/p/elijahbuchan`);
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);
  });
}

test("every page whose hero opens with links gets the rule: an example's first link in the first view at 390×664", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/de/p/lukas-weber");
  const first = page.locator("header [data-hero-links] a").first();
  await expect(first).toBeVisible();
  const box = await first.boundingBox();
  // His name takes two lines (audit item 15), so under the taller photo (2 × spacing-24) the link starts in the first
  // view and at least a whole finger's target (44 px) of it is there.
  expect((box?.y ?? Infinity) + 44).toBeLessThanOrEqual(664);
  await expect(page.getByRole("button", { name: SHARE.de, exact: true })).toHaveCount(1);
});

test("a hero without opening links keeps its order and its full photo (the sample page)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/en/directions/poster?chrome=0&template=nocturne");
  await expect(page.locator("[data-hero-links]")).toHaveCount(0);
  const box = await heroBoxes(page);
  // 4:5 at the screen's width, whatever its height; the hero before <main>, as always.
  expect(Math.round(box.photo?.height ?? 0)).toBe(Math.round(390 * 1.25));
  expect(await page.evaluate(() => document.querySelector("main")?.contains(document.querySelector("header")))).toBe(false);
  await expect(page.getByRole("button", { name: SHARE.en, exact: true })).toHaveCount(1);
});

test("tablets: the column's glow asks for the smallest picture, and a canvas page has none", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/en/directions/poster?chrome=0&template=nocturne");
  await expect(page.locator("img.blur-ambient")).toHaveAttribute("sizes", "96px");
  // The photo's top corners: the template's card radius, not 28 px.
  const radius = await page.locator("header > div").first().evaluate((photo) => Number.parseFloat(getComputedStyle(photo).borderTopLeftRadius));
  expect(radius).toBeLessThan(28);
  await page.goto("/en/p/elijahbuchan");
  await expect(page.locator("img.blur-ambient")).toHaveCount(0);
});

test("tablets: the opening links are as wide as the column, as every link below them is", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  for (const locale of ["en", "ar"] as const) {
    await page.goto(`/${locale}/p/elijahbuchan`);
    const widths = await page.evaluate(() => ({
      shop: document.querySelector('header [data-hero-links] a[href="https://buchan.store/"]')?.getBoundingClientRect().width ?? 0,
      column: document.querySelector("main")?.clientWidth ?? -1,
    }));
    // The column: 560 px (max-w-creator); the words box drops its gutter from layout.prose, as the sections below do.
    expect(Math.round(widths.column)).toBe(560);
    expect(Math.round(widths.shop), locale).toBe(Math.round(widths.column));
  }
});

test("a hero still at the top is not leaving: its photo is sharp and whole at load, though the page keeps a band for its bars", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const locale of ["en", "ar"] as const) {
    await page.goto(`/${locale}/directions/poster?chrome=0&template=nocturne`);
    // The band the page keeps clear for the compact bar (ADR 0094, item 35) …
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingBlockStart)).not.toBe("auto");
    // … is not the hero's timeline: at the top of the page the photo has not begun to fade, soften or move.
    const look = await page.locator(".poster-hero-fade").first().evaluate((element) => {
      const style = getComputedStyle(element);
      return { filter: style.filter, opacity: style.opacity, translate: style.translate };
    });
    expect(look.filter, locale).toMatch(/^(none|blur\(0px\))$/);
    expect(look.opacity, locale).toBe("1");
    expect(look.translate, locale).toMatch(/^(none|0px( 0(px|%))?)$/);
  }
});
