import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

/**
 * The claim form with real accounts (D3.5, ADR 0130): what it says while a name is typed, and that a missing answer holds
 * nobody up. The answers of `/api/username` are given here; the route has its own tests. Needs the stub build
 * (stub-app.spec.ts says how), because the demo never asks.
 */
const MESSAGES = { de, en, ar } as const;
const LONG = "a-very-long-name-with-30-chars";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.skip(process.env.E2E_STUB !== "1", "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

const field = (page: Page) => page.locator("main form input[inputmode=url]").first();
const line = (page: Page) => page.locator("[data-claim-line]").first();
const answers = (page: Page, status: number, body: unknown) => page.route("**/api/username?*", (route) => route.fulfill({ status, json: body }));

for (const locale of ["de", "en", "ar"] as const) {
  const words = MESSAGES[locale].marketing.claim;

  test(`${locale}: free, taken and reserved, on a phone of 320 px, nothing moves and nothing overflows`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await answers(page, 200, { status: "ok" });
    await page.goto(`/${locale}`);
    await field(page).focus();
    const below = page.locator("[data-claim-line]").first().locator("xpath=ancestor::form/following::*[1]");
    const before = (await below.boundingBox())?.y;
    await field(page).fill(LONG);
    await expect(line(page)).toContainText(words.free);
    expect((await below.boundingBox())?.y).toBe(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.unroute("**/api/username?*");
    await answers(page, 200, { status: "usernameTaken" });
    await field(page).fill("mila");
    await expect(line(page)).toContainText(words.taken);
    await expect(field(page)).toHaveAttribute("aria-invalid", "true");
    const found = await new AxeBuilder({ page }).include("form").withTags(WCAG).analyze();
    expect(found.violations.map((violation) => violation.id)).toEqual([]);
    // It stays here to be changed.
    await field(page).press("Enter");
    await expect(field(page)).toBeFocused();
    expect(new URL(page.url()).pathname).toBe(`/${locale}`);
    // Reserved is known in the browser: nobody is asked.
    await field(page).fill("admin");
    await expect(line(page)).toContainText(words.reserved);
  });
}

test("no answer (past the limit, database away) shows nothing and goes on to sign-up", async ({ page }) => {
  await answers(page, 429, { error: "tooManyRequests" });
  await page.goto("/de");
  await field(page).fill("mila-aurel");
  await page.waitForResponse("**/api/username?*");
  await expect(line(page)).toHaveAttribute("data-claim-line", "hint");
  await field(page).press("Enter");
  await page.waitForURL("**/de/signup?name=mila-aurel");
  await expect(page.locator("[data-claimed-address]").getByRole("status")).toBeEmpty();
});

test("the public sign-in offers no password; the way to the team area does", async ({ page }) => {
  await page.goto("/de/login");
  await expect(page.locator("#login-email")).toBeVisible();
  await expect(page.getByRole("button", { name: de.auth.login.withPassword })).toHaveCount(0);
  await page.goto("/de/login?next=%2Fadmin%2Forders");
  await expect(page.getByRole("button", { name: de.auth.login.withPassword })).toBeVisible();
});
