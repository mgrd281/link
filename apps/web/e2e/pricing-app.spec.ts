import { expect, test } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };

/** Prices and what search engines are told of them. Runs on the laptop and the phone project. */
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("the home page carries Organization, WebSite, SoftwareApplication (the free plan) and FAQPage as JSON-LD", async ({ page }) => {
  await page.goto("/de");
  const blocks = await page.locator('script[type="application/ld+json"]').evaluateAll((scripts) => scripts.map((script) => JSON.parse(script.textContent) as Record<string, unknown>));
  expect(blocks.map((block) => block["@type"])).toEqual(["Organization", "WebSite", "SoftwareApplication", "FAQPage"]);
  const application = blocks[2] as { offers: { price: string; name: string }[] };
  expect(application.offers).toEqual([expect.objectContaining({ name: "Free", price: "0", priceCurrency: "EUR" })]);
  const faq = blocks[3] as { mainEntity: { name: string }[] };
  // The questions are the ones the page shows.
  for (const { name } of faq.mainEntity) expect(await page.locator("#faq, #pricing").getByText(name, { exact: true }).count(), name).toBeGreaterThan(0);
});

test.describe("pricing", () => {
  test("Free now, Pro and the page service with the start: prices from ADR 0066, nothing to buy, no feature 'in Arbeit' that is live", async ({ page }) => {
    await page.goto("/de");
    const pricing = page.locator("#pricing");
    const card = (plan: string) => pricing.locator(`[data-plan="${plan}"]`);
    await expect(card("free").locator("[data-when-badge]")).toHaveText(de.marketing.pricing.when.now);
    await expect(card("pro").locator("[data-when-badge]")).toHaveText(de.marketing.pricing.when.launch);
    await expect(card("service").locator("[data-when-badge]")).toHaveText(de.marketing.pricing.when.launch);
    // Each card's price line: Free, Pro's month and the page service's first package (ADR 0066).
    await expect(card("free").locator("[data-price]")).toContainText(/0\s€/);
    await expect(card("pro").locator("[data-price]")).toContainText(/8,00\s€/);
    await expect(card("service").locator("[data-price]")).toContainText(/ab 24,99\s€/);
    await expect(card("service")).toContainText(/79,99\s€/);
    await expect(card("pro")).toContainText(de.marketing.pricing.when.planned);
    // Only Free leads somewhere: there is nothing to buy yet.
    await expect(card("free").getByRole("link", { name: de.marketing.pricing.free.cta })).toHaveAttribute("href", "/de/signup");
    await expect(card("pro").getByRole("link")).toHaveCount(0);
    await expect(card("service").getByRole("link")).toHaveCount(0);
    await expect(pricing).not.toContainText("in Arbeit");
    await expect(card("free")).toContainText(de.marketing.pricing.free.lines.statistics);
    // The questions about paying and cancelling, as the code answers them before the start.
    await expect(pricing.getByRole("heading", { level: 3, name: de.marketing.pricing.billing.title })).toBeVisible();
    await expect(pricing).toContainText(de.marketing.pricing.billing.items.when.q);
  });
});
