import { expect, test } from "@playwright/test";

/** The home page's prices and questions (moved out of home.spec.ts, so that prices and frame are built side by side). */
test.describe("the home page's prices and questions", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/en");
  });

  test("pricing, questions, the last word and the footer", async ({ page }) => {
    const pricing = page.locator("#pricing");
    await expect(pricing.locator("[data-plan]").getByRole("heading", { level: 3 })).toHaveText(["Free", "Pro", "Page service"]);
    // The Free plan lists what exists today: the app that is still being built is no included feature. Manual
    // publishing is a Free line since ADR 0098, there today in the demo (templates, links, media, publishing,
    // statistics, imprint). Tour dates from Ticketmaster (ADR 0104) need real accounts and the key: the demo lists
    // them under "Planned", never as there today.
    const free = pricing.locator('[data-plan="free"]');
    await expect(free.getByRole("listitem")).toHaveCount(7);
    await expect(free.locator('li[data-when="now"]')).toHaveCount(6);
    await expect(free.locator('li[data-when="planned"]')).toHaveText(["Tour dates from Ticketmaster, kept current"]);
    await expect(free).not.toContainText(/iOS|coming|soon|in the works/i);
    await expect(pricing.getByRole("link", { name: "Sign up for free" })).toHaveAttribute("href", "/en/signup");
    // Pro and the page service are not for sale yet: no button.
    await expect(pricing.locator('[data-plan="pro"]').getByRole("link")).toHaveCount(0);
    await expect(pricing.locator('[data-plan="service"]').getByRole("link")).toHaveCount(0);
    await expect(page.locator("#start").getByRole("textbox", { name: "Choose your page address" })).toBeVisible();
  });

  test("FAQ answers open in place", async ({ page }) => {
    const answer = page.getByText("Creator pages set no cookies and load no trackers, so they show no cookie banner.");
    await expect(answer).toBeHidden();
    await page.getByText("Does my page show a cookie banner?").click();
    await expect(answer).toBeVisible();
  });
});
