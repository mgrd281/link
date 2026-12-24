import { expect, test, type Page } from "@playwright/test";

import { sitePath } from "../src/i18n/pathnames";
import en from "../src/messages/en.json" with { type: "json" };

/**
 * A visitor who is faster than the page's scripts, or a password manager, which always is (src/lib/early-input.ts;
 * ADR 0130, item 10): what stands in a field before React is awake stays and counts, and a form sent that early does the
 * right thing by itself: the home page's address goes on to sign-up, an e-mail address never gets into the address bar.
 */

/** Opens a page whose scripts wait until the returned function is called; everything else of it is there. */
async function openEarly(page: Page, url: string): Promise<() => void> {
  let arrive: () => void = () => undefined;
  const scripts = new Promise<void>((resolve) => (arrive = resolve));
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await scripts;
    await route.continue();
  });
  // Its load event waits for the scripts, so nothing here may wait for it.
  await page.goto(url, { waitUntil: "commit" });
  return arrive;
}

const pathAndQuery = (page: Page) => page.url().slice(new URL(page.url()).origin.length);

test.describe("the home page's address, typed before the scripts arrive", () => {
  test("sent after they arrive: the name is still there and sign-up gets it", async ({ page }) => {
    const arrive = await openEarly(page, "/en");
    const field = page.locator("#hero-claim");
    await field.fill("Nora Müller");
    arrive();
    // The line under the field names the address: React knows what was typed.
    await expect(page.locator("#hero-claim-answer")).toHaveText("Your address will be nora-muller.", { timeout: 20_000 });
    await expect(field).toHaveValue("Nora Müller");
    await field.press("Enter");
    await page.waitForURL("**/en/signup?name=nora-muller");
  });

  for (const locale of ["de", "en", "ar"]) {
    test(`sent before they arrive (${locale}): sign-up opens in the same language with the address`, async ({ page }) => {
      const arrive = await openEarly(page, `/${locale}`);
      const field = page.locator("#hero-claim");
      await field.fill("Nora Müller");
      await field.press("Enter");
      await page.waitForURL((url) => url.pathname === `/${locale}/signup`, { waitUntil: "commit" });
      expect(new URL(page.url()).searchParams.get("name")).toBe("Nora Müller");
      arrive();
      await expect(page.locator("[data-claimed-address]")).toContainText("linkyo.app/nora-muller", { timeout: 20_000 });
    });
  }

  test("an e-mail address goes nowhere, before and after they arrive", async ({ page }) => {
    const arrive = await openEarly(page, "/en");
    const field = page.locator("#hero-claim");
    await field.fill("mila@example.com");
    await field.press("Enter");
    // Time enough for a page change that must not come.
    await page.waitForTimeout(1000);
    expect(pathAndQuery(page)).toBe("/en");
    await expect(field).toHaveValue("mila@example.com");
    arrive();
    // Awake, the form says in our words why.
    await expect(async () => {
      await field.press("Enter");
      await expect(field).toHaveAttribute("aria-invalid", "true", { timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.locator("#hero-claim-answer")).toHaveText(en.marketing.claim.invalid);
    await expect(field).toHaveValue("mila@example.com");
    expect(pathAndQuery(page)).toBe("/en");
  });
});

for (const { name, url, field } of [
  { name: "sign-up", url: "/en/signup?name=mila-early", field: "#signup-email" },
  { name: "sign-in", url: "/en/login?next=/admin", field: "#login-email" },
]) {
  test.describe(`${name}, before the scripts arrive`, () => {
    test("an e-mail address filled in stays and is the one the code goes to", async ({ page }) => {
      const arrive = await openEarly(page, url);
      const email = page.locator(field);
      await email.fill("mila@example.com");
      arrive();
      const code = page.locator('input[autocomplete="one-time-code"]');
      // Enter does nothing until React is awake; the first one it hears is enough.
      await expect(async () => {
        if (await email.isVisible()) await email.press("Enter", { timeout: 1000 });
        await expect(code).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 25_000 });
      await expect(page.getByText("mila@example.com").first()).toBeVisible();
    });

    test("Enter leaves everything as it is: nothing in the address bar, nothing lost", async ({ page }) => {
      const arrive = await openEarly(page, url);
      const email = page.locator(field);
      await email.fill("mila@example.com");
      await email.press("Enter");
      // Time enough for a page change that must not come.
      await page.waitForTimeout(1000);
      expect(pathAndQuery(page)).toBe(url);
      await expect(email).toHaveValue("mila@example.com");
      // No password can be typed this early: its field comes with a press on a button React has to hear.
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
      arrive();
    });
  });
}

test("the newsletter example on a creator page keeps what was typed and sent before the scripts arrived", async ({ page }) => {
  const url = "/de/p/journalist";
  const arrive = await openEarly(page, url);
  const email = page.locator('form input[type="email"]').first();
  await email.fill("leserin@example.com");
  await email.press("Enter");
  // Time enough for a page change that must not come.
  await page.waitForTimeout(1000);
  expect(pathAndQuery(page)).toBe(url);
  await expect(email).toHaveValue("leserin@example.com");
  arrive();
  // Awake, it is the example it was, with the address still in its field.
  await expect(async () => {
    if (await email.isVisible()) {
      await expect(email).toHaveValue("leserin@example.com", { timeout: 1000 });
      await email.press("Enter", { timeout: 1000 });
    }
    await expect(page.locator("[data-newsletter-example]")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 25_000 });
});

test("the help page searches for what was typed before the scripts arrived", async ({ page }) => {
  const arrive = await openEarly(page, `/en${sitePath("en", "/hilfe")}`);
  const search = page.getByRole("searchbox");
  await search.fill("zzzz");
  arrive();
  await expect(page.locator("[data-help-empty]")).toBeVisible({ timeout: 20_000 });
  await expect(search).toHaveValue("zzzz");
});
