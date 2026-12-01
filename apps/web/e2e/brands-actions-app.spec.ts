import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { enterDemoCode } from "./auth";

/**
 * A section's one action and the collaborations' roles (ADR 0094, audit items 25 and 10), on Elijah Buchan's page:
 * Shop ends in "All products"; Videos ends in nothing (his channel is a link in Contact & more, the founder's choice of
 * 1 Dec 2026). On a phone and in the column the action is a
 * full-width secondary button under the section (a strong edge, no fill, 44 px, its arrow turned around in Arabic);
 * from layout.work it stands at the end of the section's title row, and only one of the two is ever shown. Every
 * collaboration says what it was under its name: two across on a phone under a hairline each, four across on the
 * canvas on the products' own lines. The creator sets the action in the section title's editor. In de, en and ar.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const PATH = (locale: Locale) => `/${locale}/p/elijahbuchan`;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const ALL = "https://buchan.store/collections/all";
const CHANNEL = "https://www.youtube.com/@elijahbuchan";
const WORDS: Record<Locale, { all: string; channel: string; roles: string[] }> = {
  en: { all: "All products", channel: "My YouTube", roles: ["Custom shoes", "Capsule collection · 13 stores · 2025", "Custom shoes", "Sponsored post"] },
  de: { all: "Alle Produkte", channel: "Mein YouTube", roles: ["Custom-Schuhe", "Capsule-Kollektion · 13 Läden · 2025", "Custom-Schuhe", "Gesponserter Beitrag"] },
  ar: { all: "كل المنتجات", channel: "قناتي على YouTube", roles: ["أحذية مخصّصة", "تشكيلة كبسولة · 13 متجرًا · 2025", "أحذية مخصّصة", "منشور مموَّل"] },
};

/** Every section action on the page: where it stands, whether it shows, and how it looks. */
async function actions(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-section-action]")].map((element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      const title = element.closest("section")?.querySelector("h2")?.getBoundingClientRect() ?? null;
      const arrow = element.querySelector("svg");
      return {
        place: element.dataset.sectionAction,
        block: element.dataset.block,
        href: element.getAttribute("href"),
        shown: style.display !== "none",
        width: Math.round(box.width),
        height: Math.round(box.height),
        edge: style.borderTopWidth,
        fill: style.backgroundColor,
        // Its row is the title's: the action's middle falls inside the title's height.
        inTitleRow: title !== null && box.top + box.height / 2 > title.top && box.top + box.height / 2 < title.bottom,
        arrowScale: arrow ? getComputedStyle(arrow).scale : null,
        column: element.parentElement ? Math.round(element.parentElement.getBoundingClientRect().width) : 0,
      };
    }),
  );
}

for (const locale of LOCALES) {
  test(`${locale}: Shop ends in every product, one action at every width; his channel is in Contact & more`, async ({ page }) => {
    for (const [width, height] of [
      [390, 844],
      [768, 1024],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(PATH(locale));
      const found = await actions(page);
      const canvas = width >= 1120;
      // One shown per section: the title row's on the canvas, the foot's below it.
      expect(found.filter((action) => action.shown).map(({ place, block, href }) => ({ place, block, href }))).toEqual([
        { place: canvas ? "head" : "foot", block: "store", href: ALL },
      ]);
      const shown = found.filter((action) => action.shown);
      for (const action of shown) {
        // At least 44 px to a finger (the title row's grows past its line with an invisible extension).
        if (canvas) {
          expect(action.inTitleRow).toBe(true);
          expect(action.edge).toBe("0px");
        } else {
          expect(action.height).toBeGreaterThanOrEqual(44);
          // A secondary button: the whole column wide, a strong edge, no fill.
          expect(action.width).toBe(action.column);
          expect(action.edge).toBe("1px");
          expect(action.fill).toBe("rgba(0, 0, 0, 0)");
        }
        // The arrow follows the page: turned around in Arabic, as drawn elsewhere.
        expect(action.arrowScale).toBe(locale === "ar" ? "-1 1" : "none");
      }
      await expect(page.getByRole("link", { name: WORDS[locale].all, exact: true })).toBeVisible();
      // His channel: a link of its own in Contact & more, after BUCHAN's accounts.
      const channel = page.locator("main a", { hasText: WORDS[locale].channel });
      await expect(channel).toHaveCount(1);
      await expect(channel).toHaveAttribute("href", CHANNEL);
    }
  });

  test(`${locale}: every collaboration says what it was, two across on a phone and four on the products' lines on the canvas`, async ({ page }) => {
    for (const [width, height, across] of [
      [390, 844, 2],
      [1440, 900, 4],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(PATH(locale));
      const list = page.locator("[data-block='collaborations'] ul");
      await list.scrollIntoViewIfNeeded();
      const cells = await list.locator(":scope > li").evaluateAll((items) =>
        items.map((item) => {
          const box = item.getBoundingClientRect();
          return { start: Math.round(box.left), end: Math.round(box.right), top: Math.round(box.top), edge: getComputedStyle(item).borderTopWidth, text: (item as HTMLElement).innerText };
        }),
      );
      expect(cells).toHaveLength(4);
      // The role under each name.
      cells.forEach((cell, index) => expect(cell.text.split("\n").at(-1)).toBe(WORDS[locale].roles[index]));
      // A hairline over every cell, and as many on a row as the width takes.
      expect(cells.every((cell) => cell.edge === "1px")).toBe(true);
      expect(new Set(cells.map((cell) => cell.top)).size).toBe(4 / across);
      // On the products' own lines: the same starts and ends as the four tiles of Shop.
      const tiles = await page.locator("ul > li[data-block^='product-']").evaluateAll((items) =>
        items.map((item) => {
          const box = item.getBoundingClientRect();
          return { start: Math.round(box.left), end: Math.round(box.right) };
        }),
      );
      const lines = (boxes: { start: number; end: number }[]) => [...new Set(boxes.map((box) => `${String(box.start)}-${String(box.end)}`))].sort();
      expect(lines(cells)).toEqual(lines(tiles));
      // The names that lead somewhere are links, named by their name and what the work was.
      await expect(list.getByRole("link")).toHaveCount(2);
      await expect(list.getByRole("link").first()).toHaveAttribute("href", "https://www.youtube.com/shorts/1FZKItC8NYw");
    }
  });

  test(`${locale}: axe finds nothing on the actions and the collaborations`, async ({ page }) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(PATH(locale));
      const results = await new AxeBuilder({ page }).include("[data-section-action]").include("[data-block='collaborations']").withTags(WCAG).analyze();
      expect(results.violations).toEqual([]);
    }
  });
}

test.describe("the dashboard's section editor", () => {
  let counter = 0;
  /** A demo account past the welcome flow (everything lives in this browser's storage). */
  async function signedIn(page: Page) {
    const name = `nora-${Date.now().toString(36)}${(counter++).toString(36)}`;
    await page.goto(`/en/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/welcome");
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.waitForURL("**/en/app");
  }

  test("a section's button: words without a link wait with an error under the link, both show at the section's end", async ({ page }) => {
    await signedIn(page);
    await page.goto("/en/app/editor");
    await page.getByRole("button", { name: "Add", exact: true }).first().click();
    await page.getByRole("dialog", { name: "Add to your page" }).getByRole("button", { name: /^Header A heading for part of your page/ }).click();
    const edit = page.getByRole("dialog", { name: "Add Header" });
    await edit.getByLabel("Section title", { exact: true }).fill("Shop");
    await expect(edit.getByRole("group", { name: /^Button at the end \(optional\)/ })).toBeVisible();
    await edit.getByLabel("Button text", { exact: true }).fill("All products");
    await edit.getByRole("button", { name: "Add to page" }).click();
    await expect(edit.getByText("Enter a full web address, e.g. https://example.com.").first()).toBeVisible();
    const url = edit.getByLabel("Link", { exact: true });
    await url.fill("https://shop.example.com/collections/all");
    await edit.getByRole("button", { name: "Add to page" }).click();
    await expect(edit).toBeHidden();
    await page.goto("/en/app/preview");
    const action = page.locator("[data-section-action]:visible");
    await expect(action).toHaveCount(1);
    await expect(action).toHaveAttribute("href", "https://shop.example.com/collections/all");
    await expect(action).toHaveText("All products");
  });
});
