import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { enterDemoCode } from "./auth";

/**
 * The compact bar of a creator page (ADR 0094, audit item 21), on Elijah Buchan's page: away at load, there once the
 * hero has gone by (an IntersectionObserver, not the scroll: never caught half there, the same in every browser);
 * solid in the page's own colour with a hairline, no blur; the avatar and the name one button back to the top; then
 * Shop (the profile's `barAction`) in its own short words, named by its title, in BUCHAN's brown; then Share. Never two
 * Shop buttons on screen at once. From layout.work the bar runs across the window, its row in the canvas. de, en, ar.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PATH = (locale: string) => `/${locale}/p/elijahbuchan`;
const QUICK = { en: "Quick access", de: "Schnellzugriff", ar: "وصول سريع" } as const;
const SHOWN = { en: "Shop", de: "Shop", ar: "تسوّق" } as const;
const NAMED = { en: "Shop BUCHAN", de: "Zum BUCHAN-Shop", ar: "تسوّق من BUCHAN" } as const;
const TOP = { en: "Elijah Buchan, back to top", de: "Elijah Buchan, nach oben", ar: "Elijah Buchan، إلى الأعلى" } as const;
const PAGE_SHOP = 'main a[href="https://buchan.store/"]';

/** The bar's state as a visitor meets it: shown, how opaque, where, and whether its Shop is on screen. */
async function barState(page: Page) {
  return page.evaluate((pageShop) => {
    const bar = document.querySelector<HTMLElement>("section.poster-bar");
    if (!bar) return null;
    const style = getComputedStyle(bar);
    const box = bar.getBoundingClientRect();
    const action = bar.querySelector<HTMLElement>("[data-bar-action]");
    const own = document.querySelector<HTMLElement>(pageShop)?.getBoundingClientRect();
    const shown = style.visibility === "visible";
    return {
      shown,
      opacity: Number(style.opacity),
      top: box.top,
      height: box.height,
      // The page's own Shop where a visitor sees it: below the bar's foot and above the window's.
      pageShop: own !== undefined && own.bottom > box.height && own.top < window.innerHeight,
      barShop: shown && action !== null && getComputedStyle(action).display !== "none",
    };
  }, PAGE_SHOP);
}

for (const locale of ["en", "de", "ar"] as const) {
  test(`${locale}: away at load, there once the hero has gone, solid, with Shop in its own words and Back to top`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PATH(locale));
    const bar = page.getByRole("region", { name: QUICK[locale], exact: true });
    await expect(bar).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 2400));
    await expect(bar).toBeVisible();
    // Solid: the page's own fill, opaque, no blur; a hairline at its foot; flush with the window's top.
    const look = await page.locator("section.poster-bar").evaluate((element) => {
      const style = getComputedStyle(element);
      const root = getComputedStyle(document.querySelector(".poster-scope") ?? document.body);
      return { fill: style.backgroundColor, page: root.backgroundColor, blur: style.backdropFilter, line: style.borderBottomWidth, top: element.getBoundingClientRect().top, shadow: style.boxShadow };
    });
    expect(look.fill).toBe(look.page);
    expect(look.fill).not.toMatch(/rgba?\(.*,\s*0(\.\d+)?\)$/);
    expect(look.blur).toBe("none");
    expect(look.line).toBe("1px");
    expect(look.shadow).toBe("none");
    await expect.poll(async () => (await barState(page))?.top).toBe(0);
    // Shop: its own short words, named by its title (which holds them, WCAG 2.5.3), BUCHAN's brown under a white label.
    const shop = bar.getByRole("link", { name: NAMED[locale], exact: true });
    await expect(shop).toBeVisible();
    await expect(shop).toHaveText(SHOWN[locale]);
    await expect(shop).toHaveAttribute("href", "https://buchan.store/");
    await expect(shop).toHaveAttribute("data-block", "shop");
    const fill = await shop.evaluate((element) => ({ fill: getComputedStyle(element).backgroundColor, label: getComputedStyle(element).color, height: element.getBoundingClientRect().height }));
    expect(fill).toEqual({ fill: "rgb(71, 58, 51)", label: "rgb(255, 255, 255)", height: 32 });
    // The avatar and the name, one button back to the top; Share at the end.
    await expect(bar.getByRole("button", { name: TOP[locale], exact: true })).toBeVisible();
    await expect(bar.getByRole("button", { name: { en: "Share page", de: "Seite teilen", ar: "شارك الصفحة" }[locale], exact: true })).toBeVisible();
    const results = await new AxeBuilder({ page }).include("section.poster-bar").withTags(WCAG).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);
  });

  test(`${locale}: Back to top returns to the top and puts focus on the page's name`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PATH(locale));
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const top = page.getByRole("button", { name: TOP[locale], exact: true });
    await expect(top).toBeVisible();
    await top.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator("main h1")).toBeFocused();
    await expect(page.getByRole("region", { name: QUICK[locale], exact: true })).toHaveCount(0);
  });

  test(`${locale}: never caught half there, and never two Shop buttons on screen at once`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PATH(locale));
    const end = await page.evaluate(() => {
      const sentinel = document.querySelector("[data-poster-sentinel]");
      return Math.round((sentinel?.getBoundingClientRect().top ?? 0) + window.scrollY);
    });
    // Around the moment it comes (the hero's end at the bar's foot), and on through the page, in steps.
    const stops = [...Array.from({ length: 13 }, (_, index) => end - 180 + index * 30), end + 400, end + 1200, end + 2000];
    for (const y of stops) {
      await page.evaluate((to) => window.scrollTo(0, to), y);
      // At rest a short, fixed time later: there or away, never part way.
      await page.waitForTimeout(400);
      const state = await barState(page);
      expect(state, String(y)).not.toBeNull();
      if (!state) continue;
      expect([0, 1], `opacity at ${String(y)}`).toContain(state.opacity);
      expect(state.shown, `shown and opaque agree at ${String(y)}`).toBe(state.opacity === 1);
      expect(state.pageShop && state.barShop, `two Shop buttons at ${String(y)}`).toBe(false);
    }
    // A jump from the top to the end (the End key, an anchor) shows it too; back at the top it goes.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => (await barState(page))?.opacity).toBe(1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(async () => (await barState(page))?.shown).toBe(false);
  });

  test(`${locale}: with reduced motion it appears without moving`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PATH(locale));
    const motion = await page.locator("section.poster-bar").evaluate((element) => {
      const style = getComputedStyle(element);
      return { translate: style.translate, transition: style.transitionDuration };
    });
    expect(motion.translate).toBe("none");
    expect(motion.transition.split(",").every((part) => Number.parseFloat(part) === 0)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 2400));
    await expect(page.getByRole("region", { name: QUICK[locale], exact: true })).toBeVisible();
    expect((await barState(page))?.top).toBe(0);
  });

  test(`${locale}: narrower than 360 px, Shop's icon in the bar, still named by its title`, async ({ page }) => {
    await page.setViewportSize({ width: 340, height: 700 });
    await page.goto(PATH(locale));
    await page.evaluate(() => window.scrollTo(0, 2400));
    const shop = page.locator("section.poster-bar [data-bar-action]");
    await expect(shop).toBeVisible();
    await expect(shop).toHaveAccessibleName(NAMED[locale]);
    await expect(shop.locator("svg")).toBeVisible();
    expect(await shop.locator("span").evaluate((element) => element.clientWidth)).toBeLessThanOrEqual(1);
    const box = await shop.boundingBox();
    expect(Math.round(box?.width ?? 0)).toBeGreaterThanOrEqual(44);
    // Nothing runs out of the bar.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test.describe("from layout.work", () => {
  test.skip(({ isMobile }) => isMobile, "desktop widths only");

  for (const locale of ["en", "ar"] as const) {
    test(`${locale}: across the window, a hairline from edge to edge, its row in the canvas (mirrored in Arabic)`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(PATH(locale));
      await page.evaluate(() => window.scrollTo(0, 2000));
      await expect(page.getByRole("region", { name: QUICK[locale], exact: true })).toBeVisible();
      const box = await page.evaluate(() => {
        const bar = document.querySelector<HTMLElement>("section.poster-bar");
        const rect = (element: Element | null | undefined) => element?.getBoundingClientRect().toJSON() as DOMRect | undefined;
        const buttons = bar?.querySelectorAll("button");
        return { bar: rect(bar), avatar: rect(bar?.querySelector("button > span")), share: rect(buttons?.[buttons.length - 1]), width: document.documentElement.clientWidth };
      });
      expect(Math.round(box.bar?.x ?? -1)).toBe(0);
      expect(Math.round(box.bar?.width ?? 0)).toBe(box.width);
      // The canvas: 1120 px in the middle of the window, the avatar at its start and Share at its end.
      const edge = (box.width - 1120) / 2;
      if (locale === "ar") {
        expect(Math.round(box.avatar?.right ?? 0)).toBe(Math.round(box.width - edge));
        expect(Math.round(box.share?.left ?? 0)).toBe(Math.round(edge));
      } else {
        expect(Math.round(box.avatar?.left ?? 0)).toBe(Math.round(edge));
        expect(Math.round(box.share?.right ?? 0)).toBe(Math.round(box.width - edge));
      }
      await expect(page.getByRole("region", { name: QUICK[locale], exact: true }).getByRole("link", { name: NAMED[locale], exact: true })).toHaveText(SHOWN[locale]);
    });
  }
});

test.describe("in the dashboard's preview", () => {
  test.skip(({ isMobile }) => isMobile, "the live preview sits beside the dashboard on wide screens");

  let counter = 0;
  /** A demo account past the welcome flow (everything lives in this browser's storage). */
  async function signedIn(page: Page) {
    const name = `bar-${Date.now().toString(36)}${(counter++).toString(36)}`;
    await page.goto(`/en/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/welcome");
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.waitForURL("**/en/app");
  }

  /** Scrolls the preview's frame from one place to another in wheel-sized steps, a frame apart, as a visitor does. */
  async function glide(frame: Locator, from: number, to: number) {
    await frame.evaluate(async (element, [start, stop]) => {
      const step = start < stop ? 40 : -40;
      for (let y = start; step > 0 ? y < stop : y > stop; y += step) {
        element.scrollTop = y;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      }
      element.scrollTop = stop;
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, [from, to] as const);
  }

  test("it goes by the frame, not the window: there once the hero has gone by, away again back at the top, also after a redraw", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page);
    // The preview's screen: the first region in the aside (the page's own rails come inside it).
    const frame = page.locator("[data-preview-aside] [role=region]").first();
    const bar = frame.locator("section.poster-bar");
    await expect(bar).toHaveCount(1);
    // A new page is short: room under it, so the frame scrolls well past the hero.
    await frame.evaluate((element) => {
      const scope = element.querySelector<HTMLElement>(".poster-scope");
      if (scope) scope.style.minHeight = "4000px";
    });
    await expect(bar).not.toHaveAttribute("data-bar-shown");
    const end = await frame.evaluate((element) => {
      const sentinel = element.querySelector("[data-poster-sentinel]");
      return Math.round((sentinel?.getBoundingClientRect().top ?? 0) - element.getBoundingClientRect().top + element.scrollTop);
    });
    await glide(frame, 0, end + 240);
    await expect(bar).toHaveAttribute("data-bar-shown", "");
    // Back up to the top in steps: the hero's end comes in under the frame's top, and the bar goes again.
    await glide(frame, end + 240, 0);
    await expect(bar).not.toHaveAttribute("data-bar-shown");

    // An edit can draw the hero's end anew (a first link moves the hero into <main>): the new one is watched.
    await frame.evaluate((element) => {
      const sentinel = element.querySelector("[data-poster-sentinel]");
      sentinel?.replaceWith(sentinel.cloneNode());
    });
    await glide(frame, 0, end + 240);
    await expect(bar).toHaveAttribute("data-bar-shown", "");
    await glide(frame, end + 240, 0);
    await expect(bar).not.toHaveAttribute("data-bar-shown");
  });
});
