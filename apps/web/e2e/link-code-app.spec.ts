import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { enterDemoCode } from "./auth";

/**
 * A link's code (ADR 0094, audit item 22) on its first page, Elijah Buchan's: the Members Club's WELCOME10
 * stands under the Club's button, outside the link, in BUCHAN's lime under a brown label (the page's one
 * lime element); one tap copies it and screen readers hear "Code copied". The Club's title and second
 * line lose no words at 320, 360, 375 and 390 px (two lines at most, nothing clamped). Without JavaScript
 * the code stays as text to select and the button, which could not copy, is not shown. The creator types
 * it in the dashboard's link editor, under "More options". Phone and desktop, in de, en and ar.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const PATH = (locale: Locale) => `/${locale}/p/elijahbuchan`;
const CLUB = 'a[href="https://buchan.store/pages/loyalty-program"]';
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WORDS: Record<Locale, { copy: string; copied: string; label: string }> = {
  en: { copy: "Copy code WELCOME10", copied: "Code copied", label: "Code" },
  de: { copy: "Code WELCOME10 kopieren", copied: "Code kopiert", label: "Code" },
  ar: { copy: "انسخ الرمز WELCOME10", copied: "تم نسخ الرمز", label: "الرمز" },
};
const LIME = "rgb(217, 245, 35)";
const BROWN = "rgb(71, 58, 51)";

/** Where the Club's link and its code stand, and how the code's two parts look. */
async function layout(page: Page) {
  return page.evaluate((club) => {
    const link = document.querySelector<HTMLElement>(club);
    const row = document.querySelector<HTMLElement>("[data-link-code]");
    const text = row?.querySelector<HTMLElement>("p") ?? null;
    const button = row?.querySelector<HTMLElement>("button") ?? null;
    const label = text?.querySelector<HTMLElement>("span") ?? null;
    if (!link || !row || !text || !button || !label) return null;
    const rect = (element: Element) => element.getBoundingClientRect().toJSON() as DOMRect;
    const look = (element: Element) => {
      const style = getComputedStyle(element);
      return { fill: style.backgroundColor, color: style.color, edge: style.borderTopWidth };
    };
    return {
      sibling: link.nextElementSibling === row,
      inside: link.querySelectorAll("button, [data-link-code]").length,
      rtl: getComputedStyle(row).direction === "rtl",
      link: rect(link),
      text: rect(text),
      button: rect(button),
      looks: [look(text), look(button)],
      label: { transform: getComputedStyle(label).textTransform, spacing: getComputedStyle(label).letterSpacing },
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  }, CLUB);
}

for (const locale of LOCALES) {
  test(`${locale}: WELCOME10 under the Club's button, outside the link, in the lime; one tap copies it and says so`, async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(PATH(locale));
    const row = page.locator("[data-link-code]");
    await expect(row).toHaveCount(1);
    await expect(row.locator("bdi")).toHaveText("WELCOME10");
    await expect(row.locator("bdi")).toHaveAttribute("dir", "ltr");
    await expect(row.locator("p > span")).toHaveText(WORDS[locale].label);
    const box = await layout(page);
    expect(box).not.toBeNull();
    if (!box) return;
    expect(box.sibling).toBe(true);
    expect(box.inside).toBe(0);
    // Under the link, in its middle: the chip's centre (code and button together) is the link's centre.
    expect(box.text.top).toBeGreaterThanOrEqual(box.link.bottom - 1);
    const chip = { left: Math.min(box.text.left, box.button.left), right: Math.max(box.text.right, box.button.right) };
    expect(Math.abs((chip.left + chip.right) / 2 - (box.link.left + box.link.right) / 2)).toBeLessThanOrEqual(1);
    expect(box.rtl).toBe(locale === "ar");
    // 44 px: the code and the button, side by side on one line.
    expect(box.text.height).toBeGreaterThanOrEqual(44);
    expect(box.button.height).toBeGreaterThanOrEqual(44);
    expect(box.button.width).toBeGreaterThanOrEqual(44);
    expect(Math.abs(box.button.top - box.text.top)).toBeLessThanOrEqual(1);
    // The lime under a brown label (8.87:1), with a visible edge.
    for (const look of box.looks) expect(look).toEqual({ fill: LIME, color: BROWN, edge: "1px" });
    // Arabic takes no capitals and no letter-spacing.
    if (locale === "ar") expect(box.label).toEqual({ transform: "none", spacing: "normal" });
    expect(box.overflowX).toBeLessThanOrEqual(0);

    await row.getByRole("button", { name: WORDS[locale].copy, exact: true }).click();
    // Heard first (the words go after a moment), then on the clipboard.
    await expect(row.locator("[aria-live=polite]")).toHaveText(WORDS[locale].copied);
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("WELCOME10");

    const results = await new AxeBuilder({ page }).include("[data-link-code]").withTags(WCAG).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);
  });

  test(`${locale}: the Club's title and second line lose no words at 320, 360, 375 and 390 px`, async ({ page }) => {
    for (const width of [320, 360, 375, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(PATH(locale));
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      const lines = await page.evaluate((club) => {
        const [title, second] = [...(document.querySelector(club)?.querySelectorAll<HTMLElement>("span[dir=auto]") ?? [])];
        const count = (element: HTMLElement) => Math.round(element.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(element).lineHeight));
        // Words hidden by the clamp: without it the box takes more lines, or the words run off its side. Not
        // scrollHeight: an Arabic face's ascent and descent reach past a snug line with no ink cut (25 > 23 px).
        const cut = (element: HTMLElement) => {
          const shown = element.getBoundingClientRect().height;
          element.style.setProperty("-webkit-line-clamp", "none");
          const whole = element.getBoundingClientRect().height;
          element.style.removeProperty("-webkit-line-clamp");
          return whole > shown + 1 || element.scrollWidth > element.clientWidth + 1;
        };
        const row = document.querySelector<HTMLElement>("[data-link-code]");
        return title && second && row
          ? { title: count(title), second: count(second), cut: [cut(title), cut(second)], code: row.scrollWidth <= row.clientWidth + 1, overflowX: document.documentElement.scrollWidth - window.innerWidth }
          : null;
      }, CLUB);
      expect(lines, `${String(width)} px`).not.toBeNull();
      if (!lines) continue;
      // Two lines at most, and nothing hidden by the clamp: the code at the end of the line is there.
      expect(lines.cut, `${String(width)} px`).toEqual([false, false]);
      expect(lines.title, `${String(width)} px`).toBeLessThanOrEqual(2);
      expect(lines.second, `${String(width)} px`).toBeLessThanOrEqual(2);
      expect(lines.code, `${String(width)} px`).toBe(true);
      expect(lines.overflowX, `${String(width)} px`).toBeLessThanOrEqual(0);
    }
  });
}

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  for (const locale of ["en", "ar"] as const) {
    test(`${locale}: the code stays, as text to select whole, and the button that could not copy is not shown`, async ({ page }) => {
      await page.goto(PATH(locale));
      const row = page.locator("[data-link-code]");
      await expect(row.locator("bdi")).toBeVisible();
      await expect(row.locator("bdi")).toHaveText("WELCOME10");
      expect(await row.locator("bdi").evaluate((element) => getComputedStyle(element).userSelect)).toBe("all");
      await expect(row.locator("button")).toBeHidden();
      // The code's own box closes its edge where the button was.
      expect(await row.locator("p").evaluate((element) => getComputedStyle(element).borderInlineEndWidth)).toBe("1px");
    });
  }
});

test.describe("the dashboard's link editor", () => {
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

  test("a code goes under More options: a space is refused in words, a good one shows under the button with its copy button", async ({ page }) => {
    await signedIn(page);
    await page.goto("/en/app/editor");
    await page.getByRole("button", { name: "Add", exact: true }).first().click();
    await page.getByRole("dialog", { name: "Add to your page" }).getByRole("button", { name: /^Link Any website/ }).click();
    const edit = page.getByRole("dialog", { name: "Add Link" });
    await edit.getByLabel("Title", { exact: true }).fill("10% off your first order");
    await edit.getByLabel("Link", { exact: true }).fill("https://shop.example.com/club");
    await edit.getByText("More options", { exact: true }).click();
    const code = edit.getByLabel("Code to copy (optional)");
    // Left to right in every language: the field's box sets it (the `ltr` field of @linkyo/ui), the input inherits it.
    await expect(code.locator("xpath=ancestor::*[@dir][1]")).toHaveAttribute("dir", "ltr");
    await expect(code).toHaveCSS("direction", "ltr");
    await code.fill("WELCOME 10");
    await edit.getByRole("button", { name: "Add to page" }).click();
    await expect(edit.getByText("Only A–Z, 0–9, dashes and underscores, without spaces.").first()).toBeVisible();
    await code.fill(" WELCOME10 ");
    await expect(code).toHaveValue("WELCOME10");
    await edit.getByRole("button", { name: "Add to page" }).click();
    await expect(edit).toBeHidden();
    await page.goto("/en/app/preview");
    const row = page.locator("[data-link-code]");
    await expect(row.locator("bdi")).toHaveText("WELCOME10");
    await expect(row.getByRole("button", { name: "Copy code WELCOME10", exact: true })).toBeVisible();
    // Outside the link, never in it.
    await expect(page.locator('a[href="https://shop.example.com/club"] button')).toHaveCount(0);
  });
});
