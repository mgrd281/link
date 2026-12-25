import { expect, test } from "@playwright/test";

/** The home page's prices and questions in a demo build (payments off). */
test.describe("the home page's prices and questions", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/en");
  });

  test("one card holds what Free has today; what comes later is one quiet line; all prices are a page of their own", async ({ page }) => {
    const pricing = page.locator("#pricing");
    await expect(pricing.locator("[data-plan]").getByRole("heading", { level: 3 })).toHaveText(["Free"]);
    // The demo has manual publishing (ADR 0098) and counts pages, and has no Ticketmaster key (ADR 0104): that line is
    // planned, so it is on /funktionen and not here.
    const free = pricing.locator('[data-plan="free"]');
    await expect(free.getByRole("listitem")).toHaveCount(7);
    await expect(free.locator('li[data-when="now"]')).toHaveCount(7);
    await expect(pricing).not.toContainText(/iOS|soon|in the works|planned|Ticketmaster/i);
    await expect(pricing.getByRole("link", { name: "Sign up for free" })).toHaveAttribute("href", "/en/signup");
    // Nothing can be bought: the line names the prices and leads nowhere, the one other link opens /en/pricing.
    await expect(pricing.locator("[data-pricing-later]")).toContainText("€8.00");
    await expect(pricing.locator("[data-pricing-later]")).toContainText("€24.99");
    await expect(pricing.getByRole("link")).toHaveCount(2);
    await pricing.getByRole("link", { name: "See all prices" }).click();
    await page.waitForURL("**/en/pricing");
    await page.goto("/en");
    await expect(page.locator("#start").getByRole("textbox", { name: "Choose your page address" })).toBeVisible();
  });

  test("five questions, each answer opens in place and leads on", async ({ page }) => {
    const questions = page.locator("#faq details");
    await expect(questions).toHaveCount(5);
    const answer = page.getByText("Creator pages set no cookies and load no trackers, so they show no cookie banner.");
    await expect(answer).toBeHidden();
    await page.getByText("Does my page show a cookie banner?").click();
    await expect(answer).toBeVisible();
    const more = await page.locator("[data-faq-more]").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    expect(more).toEqual(["/en/pricing", "/en/help#willkommen", "/en/help#design", "/en/help#datenschutz-seite", "/en/help#datenschutz-seite"]);
  });
});
