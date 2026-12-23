import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { breakLegalScreen, CRASH_ROUTE, crashWord, failTwice, mendLegalScreen, staysSilent, watchReports } from "./client-errors";
import { axe } from "./matrix";

/**
 * Failure reports in the demo (ADR 0128, H3): a dashboard screen that crashes shows its message inside the frame and
 * sends nothing (there are no real accounts), a screen that does not exist keeps its own message, and creators' pages
 * and the website never listen. Needs the build's flag, without which none of it is there (production-shape.spec.ts);
 * what is sent with real accounts: client-errors-real.spec.ts.
 */

const WORDS = { en, ar } as const;

test.skip(process.env.NEXT_PUBLIC_ERROR_REPORTS !== "1", "Needs a build with NEXT_PUBLIC_ERROR_REPORTS=1.");

async function signUp(page: Page, locale: keyof typeof WORDS): Promise<void> {
  const name = `crash-${randomUUID().slice(0, 8)}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: WORDS[locale].app.welcome.skip, exact: true }).click();
  await page.waitForURL(`**/${locale}/app`);
}

for (const locale of ["en", "ar"] as const) {
  test(`${locale}: a screen that crashes says so inside the frame and sends nothing; one that does not exist keeps its own message`, async ({ page }) => {
    test.setTimeout(90_000);
    const crash = WORDS[locale].app.crash;
    await signUp(page, locale);
    const reports = watchReports(page);
    await breakLegalScreen(page, crashWord());
    await page.goto(`/${locale}${CRASH_ROUTE}`);
    await expect(page.getByRole("heading", { level: 1, name: crash.title, exact: true })).toBeVisible();
    await expect(page.locator(`nav a[href='/${locale}/app/design']`).filter({ visible: true }).first(), "the frame stays").toBeVisible();
    expect(await axe(page)).toEqual([]);

    // The listeners are there, and with no real accounts they say nothing.
    await failTwice(page, crashWord());
    await page.waitForTimeout(1000);
    expect(reports).toHaveLength(0);

    // "Try again" once the cause is gone: the screen itself.
    await mendLegalScreen(page);
    await page.getByRole("button", { name: crash.retry, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: WORDS[locale].app.settings.panes.legal, exact: true })).toBeVisible();

    // An address the dashboard does not have is no crash. Its message fills the page: every such address is answered
    // before the frame, with a real 404 (features/errors/gated-routes.ts, not-found-app.spec.ts).
    await page.goto(`/${locale}/app/settings/does-not-exist`);
    await expect(page.getByRole("heading", { level: 1, name: WORDS[locale].errors.notFound.title, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: crash.title })).toHaveCount(0);
    expect(reports).toHaveLength(0);
  });
}

for (const address of ["/de/p/jonas-brandt", "/de/p/taylor-swift", "/de", "/de/login"]) {
  test(`${address}: a failure there sends nothing and loads no script that could`, async ({ page }) => {
    await staysSilent(page, address);
  });
}
