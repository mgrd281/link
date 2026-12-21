import AxeBuilder from "@axe-core/playwright";
import { colorSchemeOf, resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { expect, test, type Page } from "@playwright/test";

import { bookingsOn } from "./bookings";

/**
 * The booking block on a creator page (ADR 0110 §7, plan B4 item 4), in all 17 templates, at 390 and 1440 px, in German
 * and Arabic, each template in its own colour scheme, on the directions' sample with a fictional offer
 * (`?page=booking`, features/bookings/sample-offer.ts): the block draws three service rows and the week, the derived
 * "Termin buchen" opens the page, one booking entry per kind (the hero's action, so no "Alle freien Termine"), every
 * duration line whole (never cut), the ranges left to right in Arabic, nothing wider than the screen, and axe 0
 * (WCAG 2.2 AA). With reduced motion, as the other template sweeps run: a reveal still fading in is not what a
 * visitor reads.
 *
 * Needs a build with `NEXT_PUBLIC_BOOKINGS=1`; without it the sample answers 404 (e2e/production-shape.spec.ts).
 */
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WORDS = {
  de: { action: "Termin buchen", all: "Alle freien Termine", choose: "Termin wählen", hours: "Buchungszeiten", days: /^Mo\.?–Fr\.?$/ },
  ar: { action: "احجز موعدًا", all: "كل الأوقات المتاحة", choose: "اختر موعدًا", hours: "أوقات الحجز", days: /^الاثنين–الجمعة$/ },
} as const;

async function axe(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");

for (const width of [390, 1440] as const) {
  for (const locale of ["de", "ar"] as const) {
    for (const template of TEMPLATE_IDS) {
      test(`booking block: ${template}, ${locale}, ${String(width)} px`, async ({ page }) => {
        const scheme = colorSchemeOf(resolveCreatorTheme({ template }).palette.mode);
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ reducedMotion: "reduce", colorScheme: scheme });
        const response = await page.goto(`/${locale}/directions/poster?page=booking&template=${template}&chrome=0`);
        expect(response?.status()).toBe(200);
        await page.evaluate(() => document.fonts.ready);
        const words = WORDS[locale];

        const block = page.locator("[data-booking]");
        await expect(block).toHaveCount(1);
        await block.scrollIntoViewIfNeeded();
        const rows = block.locator('a[href*="/termin?service="]');
        await expect(rows).toHaveCount(3);
        // The single-option service leads straight to step 2 with its place and length.
        await expect(rows.first()).toHaveAttribute("href", /service=[0-9a-f-]+&place=[0-9a-f-]+&minutes=30$/);
        for (const row of await rows.all()) {
          await expect(row.getByRole("img", { name: words.choose })).toHaveCount(1);
          // The time line (second line of the row's words) is never cut.
          const cut = await row.evaluate((link) => {
            const lines = [...link.querySelectorAll(":scope > span:nth-child(2) > span")];
            return lines.slice(1).some((line) => line.scrollWidth > line.clientWidth + 1 || getComputedStyle(line).textOverflow === "ellipsis");
          });
          expect(cut).toBe(false);
        }
        // The week, with Monday to Friday as one group, its ranges left to right.
        await expect(block.getByRole("heading", { name: words.hours })).toBeVisible();
        await expect(block.locator("dt").first()).toHaveText(words.days);
        await expect(block.locator('dd bdi[dir="ltr"]').first()).toHaveText("9–13");

        // One booking entry per kind: the derived action is in the page, so the block has no foot action.
        await expect(page.locator('[data-block="booking-action"]').first()).toBeAttached();
        await expect(page.getByRole("link", { name: words.all })).toHaveCount(0);
        await expect(page.getByText(words.action).first()).toBeAttached();

        await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        expect(await axe(page)).toEqual([]);
      });
    }
  }
}

/** Gallery, Stage and Mosaic draw the block through their generic row fallback (ADR 0110 §7), on their own cards. */
for (const direction of ["gallery", "stage", "mosaic"] as const) {
  for (const locale of ["de", "ar"] as const) {
    test(`booking block: ${direction}, ${locale}, 390 px`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const response = await page.goto(`/${locale}/directions/${direction}?page=booking&chrome=0`);
      expect(response?.status()).toBe(200);
      await page.evaluate(() => document.fonts.ready);
      const block = page.locator("[data-booking]");
      await expect(block).toHaveCount(1);
      await expect(block.locator('a[href*="/termin?service="]')).toHaveCount(3);
      await expect(block.getByRole("heading", { name: WORDS[locale].hours })).toBeVisible();
      await expect(page.getByRole("link", { name: WORDS[locale].all })).toHaveCount(0);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(await axe(page)).toEqual([]);
    });
  }
}
