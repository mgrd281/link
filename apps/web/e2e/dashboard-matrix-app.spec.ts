import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { applyCell, axe, capture, cellName, matrix, MATRIX_WIDTHS, settle, type Cell } from "./matrix";
import { realEnabled } from "./real";

/**
 * The creator dashboard in every cell of the matrix (phase D5, SA-2 to SA-4): eight screens at seven widths, in three
 * languages, light and dark, with and without motion, and in forced colours. Each has a picture in
 * `test-results/matrix/d5/` for a person to look at, no axe finding and nothing that sticks out sideways. In forced
 * colours the chosen place, tab and segment still differ from their neighbours, and Home's notice has an edge.
 */

const MESSAGES = { de, en, ar } as const;
const SCREENS = [
  ["home", "/app"],
  ["page", "/app/editor"],
  ["work", "/app/work"],
  ["design", "/app/design"],
  ["settings", "/app/settings"],
  ["publishing", "/app/settings/publishing"],
  ["media-kit", "/app/media-kit"],
  ["stats", "/app/analytics"],
] as const;

async function signUp(page: Page, locale: Cell["locale"]) {
  const name = `dm-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
}

/** Chosen controls that look like a neighbour that is not chosen: colour is all a forced palette leaves to tell them apart. */
const alike = (page: Page) =>
  page.evaluate(() => {
    const look = (element: Element) =>
      [element, ...element.querySelectorAll("*")]
        .map((part) => {
          const style = getComputedStyle(part);
          return [style.backgroundColor, style.borderTopColor, style.borderTopWidth, style.outlineStyle, style.outlineColor, style.fontWeight, style.strokeWidth].join(" ");
        })
        .join("|");
    const found: string[] = [];
    for (const group of document.querySelectorAll("nav, [role=tablist], [role=radiogroup], [role=group]")) {
      if (!group.checkVisibility()) continue;
      const items = [...group.querySelectorAll("a, [role=tab], [role=radio]")].filter((item) => item.checkVisibility());
      const chosen = (item: Element) => ["aria-current", "aria-selected", "aria-checked"].some((name) => ![null, "false"].includes(item.getAttribute(name)));
      const other = items.find((item) => !chosen(item));
      for (const item of items.filter(chosen)) {
        if (other?.childElementCount === item.childElementCount && look(other) === look(item)) found.push((item.getAttribute("aria-label") ?? item.textContent).trim());
      }
    }
    return found;
  });

async function look(page: Page, cell: Cell): Promise<string[]> {
  const wrong: string[] = [];
  await applyCell(page, cell);
  for (const [name, path] of SCREENS) {
    await page.goto(`/${cell.locale}${path}`);
    await expect(page.locator("#main h1").first()).toBeVisible();
    await expect(page.locator("#main [aria-busy=true]")).toHaveCount(0);
    // The looks' pictures load late: without them the picture shows empty frames.
    await page.waitForFunction(() =>
      [...document.images].every((image) => {
        const box = image.getBoundingClientRect();
        const inView = box.width > 0 && box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth;
        return image.complete || !inView || !image.checkVisibility();
      }),
    );
    await settle(page);
    await capture(page, "d5", name, cell);
    const at = `${name} ${cellName(cell)}`;
    for (const line of await axe(page)) {
      // In forced colours the system sets both colours; axe reads the author's text colour beside the forced fill (kit-v3-app).
      if (cell.forcedColors && line.startsWith("color-contrast")) continue;
      wrong.push(`${at}: ${line}`);
    }
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (sideways > 0) wrong.push(`${at}: ${String(sideways)} px sideways`);
    if (!cell.forcedColors) continue;
    for (const item of await alike(page)) wrong.push(`${at}: "${item}" does not look chosen`);
    const edge = page.locator("[data-home-notice]");
    if ((await edge.count()) > 0) {
      const width = await edge.evaluate((notice) => Math.max(...[notice, ...notice.querySelectorAll("*")].map((part) => Number.parseFloat(getComputedStyle(part).borderTopWidth))));
      if (width === 0) wrong.push(`${at}: the notice has no edge`);
    }
  }
  return wrong;
}

test.describe("the creator dashboard: the matrix (SA-2, SA-3, SA-4)", () => {
  test.skip(realEnabled, "Demo mode.");
  test.skip(({ isMobile }) => isMobile, "the matrix sets its own sizes; the desktop project runs it once");

  // One sign-up for every colour, motion and forced colours of a width in a language.
  const groups = new Map<string, Cell[]>();
  for (const cell of matrix({ widths: MATRIX_WIDTHS, forcedColors: true })) {
    const name = `${cell.locale}, ${String(cell.width)} px`;
    groups.set(name, [...(groups.get(name) ?? []), cell]);
  }
  for (const [name, cells] of groups) {
    test(name, async ({ page }) => {
      test.setTimeout(600_000);
      const [first] = cells;
      if (!first) return;
      await applyCell(page, first);
      await signUp(page, first.locale);
      const wrong: string[] = [];
      for (const cell of cells) wrong.push(...(await test.step(cellName(cell), () => look(page, cell))));
      expect(wrong).toEqual([]);
    });
  }
});
