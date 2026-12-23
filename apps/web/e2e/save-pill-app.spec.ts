import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * The save state in words in the phone's top bar (D5): a pill with a short word from 360 px, its glyph alone at 320 px,
 * never at the cost of the back label beside it. The word stands in the name of the link to an unsaved legal notice, and
 * so does the whole sentence. Demo mode, where a full browser storage is what makes a save fail; a page too large to
 * save is read in features/app/save-pill.test.ts. Both projects, on a phone's own widths.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const STORAGE_KEY = "linkyo.demo.v1";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WIDTHS = [320, 360, 390] as const;

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const heading = (page: Page) => page.locator("#main h1").first();
const bar = (page: Page) => page.locator("header[data-app-hide]").first();
/** The bar's save status: the one live region the phone shows. */
const status = (page: Page) => bar(page).locator("p[role=status]");

async function signedIn(page: Page, locale: Locale) {
  const name = `sv-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(heading(page)).toBeVisible();
}

/** This browser's storage takes no more of the page: the demo's save fails, as it does when the storage is full. */
const fillStorage = (page: Page) =>
  page.evaluate((key) => {
    const setItem = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")?.value as (this: Storage, key: string, value: string) => void;
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (name === key) throw new DOMException("full", "QuotaExceededError");
      setItem.call(this, name, value);
    };
  }, STORAGE_KEY);

/** How the bar stands: every control's box, the back label whole, the word shown or for screen readers only. */
const measure = (page: Page, word: string) =>
  bar(page).evaluate((element, text) => {
    const boxes = [...element.querySelectorAll<HTMLElement>("a, button, p[role=status]")].map((node) => {
      const box = node.getBoundingClientRect();
      return { name: node.innerText.trim() || (node.getAttribute("aria-label") ?? ""), left: box.left, right: box.right, width: box.width, height: box.height, link: node.matches("a, button") };
    });
    const label = [...element.querySelectorAll<HTMLElement>("a span")].find((node) => getComputedStyle(node).textOverflow === "ellipsis");
    const shown = [...element.querySelectorAll<HTMLElement>("p[role=status] span")].find((node) => node.textContent === text && node.childElementCount === 0);
    const box = shown?.getBoundingClientRect();
    return {
      boxes,
      labelCut: label ? label.scrollWidth - label.clientWidth : null,
      wordWidth: box?.width ?? 0,
      wordCut: shown ? shown.scrollWidth - shown.clientWidth : null,
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  }, word);

async function expectBar(page: Page, locale: Locale, width: number, word: string) {
  const where = `${locale} at ${String(width)}`;
  const { boxes, labelCut, wordWidth, wordCut, sideways } = await measure(page, word);
  expect(sideways, `${where}: nothing sideways`).toBe(0);
  expect(labelCut, `${where}: the back label is whole`).toBe(0);
  if (width >= 360) {
    expect(wordWidth, `${where}: the word shows`).toBeGreaterThan(20);
    expect(wordCut, `${where}: the word is whole`).toBeLessThanOrEqual(0);
  } else expect(wordWidth, `${where}: only the glyph shows`).toBeLessThanOrEqual(1);
  // Controls of 44 px at least, inside the bar, and none over another (a link inside the live region is that region's).
  const controls = boxes.filter((box) => box.link);
  for (const box of controls) {
    expect(box.height, `${where}: "${box.name}" is 44 px high`).toBeGreaterThanOrEqual(44);
    expect(box.width, `${where}: "${box.name}" is 44 px wide`).toBeGreaterThanOrEqual(44);
    expect(box.left, `${where}: "${box.name}" is inside the bar`).toBeGreaterThanOrEqual(0);
    expect(box.right, `${where}: "${box.name}" is inside the bar`).toBeLessThanOrEqual(width);
  }
  const pill = boxes.find((box) => !box.link);
  const others = [...controls.filter((box) => pill && !(box.left >= pill.left - 1 && box.right <= pill.right + 1)), ...(pill ? [pill] : [])].sort((a, b) => a.left - b.left);
  for (const [index, box] of others.entries()) {
    const next = others[index + 1];
    if (next) expect(box.right, `${where}: "${box.name}" ends before "${next.name}"`).toBeLessThanOrEqual(next.left + 0.5);
  }
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).include("header[data-app-hide]").withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

test.describe("the save state in the phone's bar", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const locale of ["de", "en", "ar"] as const) {
    test(`${locale}: a failed save says so in a word from 360 px, a glyph at 320 px, beside a whole back label`, async ({ page }) => {
      const words = MESSAGES[locale].app.save;
      await signedIn(page, locale);
      await page.goto(`/${locale}/app/settings/visibility`);
      await expect(heading(page)).toBeVisible();
      // Saved: nothing to see, and the words for screen readers.
      await expect(status(page)).toHaveText(words.saved);
      expect((await status(page).boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);

      await fillStorage(page);
      await page.locator("#main").getByRole("switch").first().click();
      await expect(status(page)).toHaveText(words.short.failed);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 844 });
        await expectBar(page, locale, width, words.short.failed);
      }
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        // The pill's colours fade over: axe reads them at rest.
        await expect.poll(() => bar(page).evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
        expect(await axe(page), colorScheme).toEqual([]);
      }
    });

    test(`${locale}: an unsaved legal notice is a link that says the word and the whole sentence`, async ({ page }) => {
      const words = MESSAGES[locale].app.save;
      await signedIn(page, locale);
      await page.goto(`/${locale}/app/settings/legal`);
      await page.locator("#main form input, #main input").first().fill("Mila Aurel");
      const link = status(page).getByRole("link");
      await expect(link).toHaveAccessibleName(`${words.short.failed} ${words.unsavedLegal}`);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 844 });
        await expect(link).toHaveAccessibleName(`${words.short.failed} ${words.unsavedLegal}`);
        await expectBar(page, locale, width, words.short.failed);
      }
      // From another screen it leads back to the notice.
      await bar(page).getByRole("link").first().click();
      await page.waitForURL(`**/${locale}/app/settings`);
      await link.click();
      await page.waitForURL(`**/${locale}/app/settings/legal`);
    });
  }

  test("a save that takes a while says that it is saving, in words", async ({ page }) => {
    await signedIn(page, "de");
    await page.goto("/de/app/settings/visibility");
    await expect(heading(page)).toBeVisible();
    // The demo saves 400 ms after the last change: changes that keep coming hold it back for more than a second. The
    // page's clock stands still in between, however slow the machine is.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    const toggle = page.locator("#main").getByRole("switch").first();
    for (let step = 0; step < 6; step++) {
      await toggle.click();
      await page.clock.runFor(250);
    }
    await expect(status(page)).toHaveText(de.app.save.saving);
    await page.setViewportSize({ width: 360, height: 844 });
    await expectBar(page, "de", 360, de.app.save.saving);
    await page.clock.runFor(2_000);
    await expect(status(page)).toHaveText(de.app.save.saved);
  });
});
