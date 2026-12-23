import AxeBuilder from "@axe-core/playwright";
import { TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { expect, test, type Page } from "@playwright/test";

/**
 * The first view on a laptop (programme D4 item 1). Where a column page's hero has something to tap (the opening links
 * or the contact button), its picture gives way on a wide, low screen (landscape, from 1024 px), so the first button
 * starts within the first 700 px: a 1366×768 laptop shows about 768 px of page at most, a browser with a bookmarks bar
 * less. The portfolio sample has the contact button in every design; the examples have links.
 *
 * A design over the line lowers its own value in poster/hero.tsx by one spacing step, never this number.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const FIRST = "[data-hero-links] a, [data-hero-actions] a";
/** The designs with one column on every screen. The others have a division of their own from layout.work. */
const COLUMN = ["nocturne", "daylight", "marquee", "pulse", "atelier", "mono", "studio", "aura", "signal", "bloom"] as const satisfies readonly (typeof TEMPLATE_IDS)[number][];
const WIDE = TEMPLATE_IDS.filter((id) => !(COLUMN as readonly string[]).includes(id));
const LAPTOPS = [
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
] as const;
const MOST = 700;

/** The first button's top edge in the page, once the pictures that push it have their size. */
async function firstButton(page: Page): Promise<number> {
  await page.evaluate(() => document.fonts.ready);
  const button = page.locator(FIRST).first();
  await expect(button).toBeVisible();
  return (await button.boundingBox())?.y ?? Infinity;
}

for (const viewport of LAPTOPS) {
  const at = `${String(viewport.width)}×${String(viewport.height)}`;
  for (const locale of ["de", "ar"] as const) {
    test(`${locale}, ${at}: the first button of every column design starts within ${String(MOST)} px`, async ({ page }) => {
      test.slow();
      await page.setViewportSize(viewport);
      const tops: Record<string, number> = {};
      for (const template of COLUMN) {
        await page.goto(`/${locale}/directions/poster?page=portfolio&chrome=0&template=${template}`);
        tops[template] = Math.round(await firstButton(page));
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), template).toBeLessThanOrEqual(0);
      }
      test.info().annotations.push({ type: "first button", description: JSON.stringify(tops) });
      expect(Object.entries(tops).filter(([, top]) => top > MOST)).toEqual([]);
    });
  }

  test(`${at}: the seven wide designs, written down only`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(viewport);
    const tops: Record<string, number> = {};
    for (const template of WIDE) {
      await page.goto(`/de/directions/poster?page=portfolio&chrome=0&template=${template}`);
      const button = page.locator(FIRST).first();
      if ((await button.count()) > 0) tops[template] = Math.round(await firstButton(page));
    }
    test.info().annotations.push({ type: "first button", description: JSON.stringify(tops) });
    expect(WIDE).toHaveLength(TEMPLATE_IDS.length - COLUMN.length);
  });

  test(`${at}: example and concept pages open with their first link in the first view`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(viewport);
    const tops: Record<string, number> = {};
    // The last five have the longest way down: a short fade (a face that fills its photo), and in Arabic a name on two lines.
    for (const path of ["de/p/lou-ferreira", "de/p/lukas-weber", "de/p/noah-sarkis", "de/p/elif-demir", "ar/p/lina-beauty", "ar/p/salma-rahhal", "de/p/donald-trump", "de/p/friedrich-merz", "ar/p/friedrich-merz"]) {
      await page.goto(`/${path}`);
      tops[path] = Math.round(await firstButton(page));
    }
    test.info().annotations.push({ type: "first button", description: JSON.stringify(tops) });
    expect(Object.entries(tops).filter(([, top]) => top > MOST)).toEqual([]);
  });
}

test("the picture gives way on wide, low screens only: a tablet in portrait and a phone on its side keep theirs", async ({ page }) => {
  const photo = () => page.locator("header > div").first().boundingBox();
  const sizes = [
    // 4:5 at the column's 560 px, capped at the screen less 192 px.
    { width: 1024, height: 1366, tall: 700 },
    { width: 1023, height: 768, tall: 576 },
    { width: 1024, height: 768, tall: 448 },
    { width: 1920, height: 1080, tall: 448 },
    // Lower than 640 px the cap every screen has is the lower one.
    { width: 1280, height: 600, tall: 408 },
  ];
  for (const { width, height, tall } of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto("/de/directions/poster?page=portfolio&chrome=0&template=nocturne");
    expect(Math.round((await photo())?.height ?? 0), `${String(width)}×${String(height)}`).toBe(tall);
  }
});

test("Studio: long words make the hero taller, and never run under the Share button", async ({ page }) => {
  for (const viewport of LAPTOPS) {
    await page.setViewportSize(viewport);
    for (const locale of ["de", "ar"] as const) {
      await page.goto(`/${locale}/directions/poster?page=portfolio-long&chrome=0&template=studio`);
      await page.evaluate(() => document.fonts.ready);
      const boxes = await page.evaluate(() => {
        const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().toJSON() as DOMRect | undefined;
        return { hero: rect("header > div"), name: rect("header h1"), share: rect("[data-hero-share] button") };
      });
      const at = `${locale}, ${String(viewport.width)}×${String(viewport.height)}`;
      expect(boxes.name?.top ?? -1, at).toBeGreaterThanOrEqual(boxes.hero?.top ?? Infinity);
      expect(boxes.name?.bottom ?? Infinity, at).toBeLessThanOrEqual(boxes.hero?.bottom ?? -1);
      expect(boxes.name?.top ?? -1, at).toBeGreaterThanOrEqual(boxes.share?.bottom ?? Infinity);
    }
  }
});

test("Marquee: the logo is whole inside its lower box", async ({ page }) => {
  // No sample or example has a logo and something to tap (the portfolio sample shows its photo), so the music sample's
  // logo hero gets the two classes poster/hero.tsx adds there (hero-first-view.test.ts holds that it does).
  for (const viewport of LAPTOPS) {
    await page.setViewportSize(viewport);
    await page.goto("/de/directions/poster?chrome=0&template=marquee");
    const measure = () =>
      page.evaluate(() => {
        const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().toJSON() as DOMRect | undefined;
        return { box: rect("header > div"), logo: rect("header h1") };
      });
    expect(Math.round((await measure()).box?.height ?? 0)).toBe(560);
    await page.evaluate(() => {
      document.querySelector("header > div")?.classList.add("@prose:lg:landscape:max-h-[calc(3*var(--spacing-24))]");
      document.querySelector("header h1")?.classList.add("@prose:lg:landscape:w-1/3");
    });
    const { box, logo } = await measure();
    if (!box || !logo) throw new Error("no logo hero");
    expect(Math.round(box.height)).toBe(288);
    expect(Math.round(logo.width)).toBe(Math.round(box.width / 3));
    expect(logo.top).toBeGreaterThanOrEqual(box.top);
    expect(logo.bottom).toBeLessThanOrEqual(box.bottom);
  }
});

for (const [name, path] of [
  ["Nocturne in German", "/de/directions/poster?page=portfolio&chrome=0&template=nocturne"],
  ["Studio in Arabic", "/ar/directions/poster?page=portfolio&chrome=0&template=studio"],
] as const) {
  test(`axe finds nothing on a laptop: ${name}`, async ({ page }) => {
    await page.setViewportSize(LAPTOPS[0]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(path);
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);
  });
}
