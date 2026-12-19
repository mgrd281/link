import { expect, test, type Page } from "@playwright/test";

/**
 * Programme D1.7 (WCAG 2.4.7 Focus Visible, 2.4.11 Focus Not Obscured): tabbing through the homepage at 1024 and
 * 1440 px, in German and Arabic, with motion on, every element that takes focus can be seen: its box meets the
 * window and is not cut away by a scroller it sits in (overflow hidden, as the example strip's was while it slid along
 * with the page). The walk ends when focus comes back round or after MAX_TABS presses.
 */

const MAX_TABS = 160;

/** Where the focused element stands: in view (some of it inside the window and every clipping ancestor), or why not. */
async function focusedInView(page: Page): Promise<{ name: string; visible: boolean; key: string } | null> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === document.body) return null;
    const box = element.getBoundingClientRect();
    let left = Math.max(box.left, 0);
    let top = Math.max(box.top, 0);
    let right = Math.min(box.right, window.innerWidth);
    let bottom = Math.min(box.bottom, window.innerHeight);
    for (let node = element.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const clip = node.getBoundingClientRect();
      if (style.overflowX !== "visible") [left, right] = [Math.max(left, clip.left), Math.min(right, clip.right)];
      if (style.overflowY !== "visible") [top, bottom] = [Math.max(top, clip.top), Math.min(bottom, clip.bottom)];
    }
    const label = element.getAttribute("aria-label") ?? element.textContent.trim().slice(0, 40);
    const name = `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""} "${label}"`;
    // A key that tells this element from the others (the walk stops once it meets the first one again).
    const path: string[] = [];
    for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
      path.unshift(String([...(node.parentElement?.children ?? [])].indexOf(node)));
    }
    return { name, visible: right - left >= 1 && bottom - top >= 1, key: path.join(".") };
  });
}

for (const locale of ["de", "ar"] as const) {
  for (const width of [1024, 1440] as const) {
    test(`D1.7: every focused element on /${locale} is in view at ${String(width)} px`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.setViewportSize({ width, height: width === 1024 ? 768 : 900 });
      await page.goto(`/${locale}`);
      await page.waitForLoadState("networkidle");
      const hidden: string[] = [];
      const seen = new Set<string>();
      let walked = 0;
      for (let press = 0; press < MAX_TABS; press++) {
        await page.keyboard.press("Tab");
        // Focus scrolls the page (and a scroller) to the element; two frames let the scroll timelines follow.
        await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        const focused = await focusedInView(page);
        if (focused === null) continue;
        if (seen.has(focused.key)) break;
        seen.add(focused.key);
        walked++;
        if (!focused.visible) {
          // A smooth scroll may still be on its way: give it a moment before calling the element hidden.
          const settled = await expect
            .poll(async () => (await focusedInView(page))?.visible ?? true, { timeout: 1_500 })
            .toBe(true)
            .then(() => true)
            .catch(() => false);
          if (!settled) hidden.push(focused.name);
        }
      }
      test.info().annotations.push({ type: "focus-walk", description: `${String(walked)} elements` });
      expect(walked).toBeGreaterThan(20);
      expect(hidden).toEqual([]);
    });
  }
}
