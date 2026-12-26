import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { sitePath } from "../src/i18n/pathnames";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

/** /preise, and what search engines are told of prices. Runs on the laptop and the phone project; a demo build (payments off). */
const MESSAGES = { de, en, ar } as const;
const LOCALES = ["de", "en", "ar"] as const;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

const jsonLd = (page: Page) => page.locator('script[type="application/ld+json"]').evaluateAll((scripts) => scripts.map((script) => JSON.parse(script.textContent) as Record<string, unknown>));
const asked = (block: Record<string, unknown> | undefined) => (block as { mainEntity: { name: string }[] }).mainEntity.map(({ name }) => name);

test("the home page tells search engines the free plan and exactly the five questions it shows", async ({ page }) => {
  await page.goto("/de");
  const blocks = await jsonLd(page);
  expect(blocks.map((block) => block["@type"])).toEqual(["Organization", "WebSite", "SoftwareApplication", "FAQPage"]);
  expect((blocks[2] as { offers: unknown[] }).offers).toEqual([expect.objectContaining({ name: "Free", price: "0", priceCurrency: "EUR" })]);
  expect(asked(blocks[3])).toHaveLength(5);
  // The same words; the page's own carry the invisible joiner that keeps "Link-Seite" on one line (line-breaks.test.ts).
  const shown = (await page.locator("#faq summary").allTextContents()).map((text) => text.replaceAll("\u2060", "").trim());
  for (const name of asked(blocks[3])) expect(shown).toContain(name);
});

test("the home page does not repeat itself: cookies twice at most, a credit card once", async ({ page }) => {
  for (const locale of LOCALES) {
    await page.goto(`/${locale}`);
    const text = await page.locator("#main").innerText();
    expect((text.match(/cookie|تعريف ارتباط|تعريف الارتباط/gi) ?? []).length, `${locale}: cookies`).toBeLessThanOrEqual(2);
    expect((text.match(/Kreditkarte|credit card|بطاقة ائتمان/gi) ?? []).length, `${locale}: credit card`).toBeLessThanOrEqual(1);
  }
});

for (const locale of LOCALES) {
  test(`${locale}: /preise compares Free and Pro in a table, sells nothing yet, answers about paying, and is accessible at 320 px`, async ({ page }) => {
    const words = MESSAGES[locale];
    await page.setViewportSize({ width: 320, height: 720 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const response = await page.goto(`/${locale}${sitePath(locale, "/preise")}`);
      expect(response?.status()).toBe(200);
      const found = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(found.violations.map((violation) => violation.id), colorScheme).toEqual([]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const table = page.getByRole("table");
    await expect(table.getByRole("columnheader")).toHaveCount(3);
    await expect(table.getByRole("row")).toHaveCount(11);
    // Pro has what Free has, and the AI drafts; a state is a word for screen readers, not only a sign.
    await expect(table.locator('[data-row="drafts"] td').nth(0)).toContainText(words.sitePages.pricing.compare.excluded);
    await expect(table.locator('[data-row="drafts"] td').nth(1)).toContainText(words.sitePages.pricing.compare.included);
    // Nothing to buy: no link to a checkout or to the page service's page.
    await expect(page.locator('#main a[href*="/checkout/"], #main a[href$="/service"]')).toHaveCount(0);
    await expect(page.locator("#fragen dt")).toHaveCount(4);
    const blocks = await jsonLd(page);
    expect(blocks.map((block) => block["@type"])).toEqual(["Organization", "SoftwareApplication", "FAQPage"]);
    expect(asked(blocks[2])).toHaveLength(4);
    await expect(page.locator(`a[href="/${locale}${sitePath(locale, "/funktionen#geplant")}"]`)).toHaveCount(1);
  });
}
