import { expect, test, type Page } from "@playwright/test";

/**
 * Focus is never hidden under a creator page's bars (ADR 0094, audit item 35; WCAG 2.4.11): Tab through Elijah
 * Buchan's page at 390 px, forward to its end and back to its top, in en, de and ar; every element that takes focus
 * is 0 % covered by the compact bar at the top (once it shows) or the privacy bar at the foot (once it comes near the
 * videos). The page keeps room for both at every width (scroll padding: control-xl + spacing-2 at the top, the
 * privacy bar's row at the foot), and the privacy bar, when it comes, moves the focused element clear of itself (only
 * when it covers it: an element further down stays where it is). His media kit keeps focus clear of its own sticky
 * bar the same way (`html{scroll-padding-top}` the bar's height, ADR 0095).
 */

const PATH = (locale: string) => `/${locale}/p/elijahbuchan`;

interface Step {
  name: string;
  top: number;
  bottom: number;
  covered: string[];
  notice: boolean;
}

/** The focused element, and how much of it each bar covers (the bars' own controls are theirs to cover). */
async function step(page: Page): Promise<Step | null> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return null;
    const bars: { name: string; top: number; bottom: number; element: Element }[] = [];
    const compact = document.querySelector<HTMLElement>("section.poster-bar");
    if (compact && getComputedStyle(compact).visibility === "visible") {
      // Where it stands at rest (its holder sticks at the top), not where its short fade happens to be.
      const top = compact.parentElement?.getBoundingClientRect().top ?? 0;
      bars.push({ name: "compact bar", top, bottom: top + compact.offsetHeight, element: compact });
    }
    for (const notice of document.querySelectorAll("[data-privacy-notice]")) {
      const box = notice.getBoundingClientRect();
      bars.push({ name: "privacy bar", top: box.top, bottom: box.bottom, element: notice });
    }
    const box = active.getBoundingClientRect();
    const covered = bars
      .filter((bar) => !bar.element.contains(active) && box.height > 0)
      .map((bar) => ({ bar, overlap: Math.max(0, Math.min(box.bottom, bar.bottom) - Math.max(box.top, bar.top)) }))
      .filter(({ overlap }) => overlap > 0.5)
      .map(({ bar, overlap }) => `${bar.name} ${String(Math.round((overlap / box.height) * 100))} %`);
    const name = (active.getAttribute("aria-label") ?? active.textContent).trim().replace(/\s+/g, " ").slice(0, 40);
    return { name: `${active.tagName.toLowerCase()} "${name}"`, top: Math.round(box.top), bottom: Math.round(box.bottom), covered, notice: bars.some((bar) => bar.name === "privacy bar") };
  });
}

for (const locale of ["en", "de", "ar"] as const) {
  test(`${locale}: Tab through the page at 390 px, forward and back: nothing focused is covered by a bar`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PATH(locale));
    await page.evaluate(() => document.fonts.ready);
    const hidden: string[] = [];
    let reached = 0;
    let noticed = false;
    for (const key of ["Tab", "Shift+Tab"]) {
      let inside = false;
      for (let presses = 0; presses < 160; presses += 1) {
        await page.keyboard.press(key);
        // The bars follow the page a frame or two later (an IntersectionObserver), and the compact bar fades in.
        await page.waitForTimeout(150);
        const now = await step(page);
        if (!now) {
          // Past the page's last (or before its first) control: this direction is done.
          if (inside) break;
          continue;
        }
        inside = true;
        reached += 1;
        noticed ||= now.notice;
        if (now.covered.length > 0) hidden.push(`${key} ${String(presses)}: ${now.name} at ${String(now.top)}–${String(now.bottom)}, ${now.covered.join(", ")}`);
      }
    }
    expect(hidden).toEqual([]);
    // The walk met the page's controls both ways, and the privacy bar near the videos.
    expect(reached).toBeGreaterThan(60);
    expect(noticed).toBe(true);
  });
}

/** The focused element on the media kit, and how much of it the kit's sticky bar covers (its own controls aside). */
async function kitStep(page: Page): Promise<{ name: string; covered: number } | null> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return null;
    const bar = document.querySelector("header[data-kit-bar]");
    const box = active.getBoundingClientRect();
    const name = (active.getAttribute("aria-label") ?? active.textContent).trim().replace(/\s+/g, " ").slice(0, 40);
    if (!bar || bar.contains(active) || box.height === 0) return { name, covered: 0 };
    const edge = bar.getBoundingClientRect();
    return { name: `${active.tagName.toLowerCase()} "${name}"`, covered: Math.max(0, Math.min(box.bottom, edge.bottom) - Math.max(box.top, edge.top)) / box.height };
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`${locale}: Tab through the media kit at 390 px, forward and back: nothing focused is under its bar (ADR 0095)`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${PATH(locale)}/media-kit`);
    await page.evaluate(() => document.fonts.ready);
    const hidden: string[] = [];
    let reached = 0;
    for (const key of ["Tab", "Shift+Tab"]) {
      let inside = false;
      for (let presses = 0; presses < 80; presses += 1) {
        await page.keyboard.press(key);
        const now = await kitStep(page);
        if (!now) {
          if (inside) break;
          continue;
        }
        inside = true;
        reached += 1;
        if (now.covered > 0.005) hidden.push(`${key} ${String(presses)}: ${now.name}, ${String(Math.round(now.covered * 100))} % under the bar`);
      }
    }
    expect(hidden).toEqual([]);
    expect(reached).toBeGreaterThan(20);
  });
}

test("the privacy bar, when it comes, moves the focused element clear of itself", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PATH("en"));
  await page.evaluate(() => document.fonts.ready);
  // A player near the videos, focused at the very foot of the window; the scroll that put it there brings the bar.
  const target = page.locator('[data-block="video-Yc-m9HyoNEg"] button').first();
  await target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    window.scrollTo(0, window.scrollY + box.bottom - window.innerHeight + 2);
    element.focus({ preventScroll: true });
  });
  await expect(page.locator("[data-privacy-notice='bar']")).toBeVisible();
  await expect(target).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const focused = document.activeElement?.getBoundingClientRect();
        const bar = document.querySelector("[data-privacy-notice='bar']")?.getBoundingClientRect();
        return focused && bar ? Math.max(0, Math.min(focused.bottom, bar.bottom) - Math.max(focused.top, bar.top)) : -1;
      }),
    )
    .toBe(0);
});

test("an element focused further down, out of the window, stays there: the page does not jump when the privacy bar comes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PATH("en"));
  await page.evaluate(() => document.fonts.ready);
  // Focus far below, on the footer's last link (as after a jump down and a click there), then up to the videos.
  const far = page.locator("footer a[href]").last();
  await far.evaluate((element) => {
    element.focus({ preventScroll: true });
  });
  await page.locator('[data-block="video-Yc-m9HyoNEg"]').evaluate((element) => {
    window.scrollTo(0, Math.round(element.getBoundingClientRect().top + window.scrollY - 200));
  });
  await expect(page.locator("[data-privacy-notice='bar']")).toBeVisible();
  await expect(far).toBeFocused();
  const at = await page.evaluate(() => Math.round(window.scrollY));
  // The focused link is out of the window, below it: nothing of it is under the bar, so nothing moves.
  expect(await far.evaluate((element) => element.getBoundingClientRect().top > window.innerHeight)).toBe(true);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(at);
});

test("the room the page keeps for its bars, at every width", async ({ page }) => {
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(PATH("en"));
    const padding = () => page.evaluate(() => ({ top: getComputedStyle(document.documentElement).scrollPaddingTop, bottom: getComputedStyle(document.documentElement).scrollPaddingBottom }));
    // The compact bar's 56 px and its hairline, and a little air: control-xl + spacing-2. No privacy bar yet.
    expect(await padding(), `${String(width)} at load`).toEqual({ top: "64px", bottom: "auto" });
    // Near the videos the privacy bar comes, and the foot keeps room for its row: control-lg + spacing-4.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    await expect(page.locator("[data-privacy-notice='bar']")).toBeVisible();
    expect(await padding(), `${String(width)} with the privacy bar`).toEqual({ top: "64px", bottom: "64px" });
  }
});
