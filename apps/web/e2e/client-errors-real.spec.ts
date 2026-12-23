import type { Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { seedBookingAccount } from "./bookings";
import { breakLegalScreen, CRASH_ROUTE, crashWord, failTwice, scrubbedMessage, staysSilent, watchReports } from "./client-errors";
import { applyCell, axe, capture, matrix } from "./matrix";
import { createRealAccount, createTeamMember, expect, realEnabled, seedPage, service, signIn, signInTeam, test, uniqueName, type RealAccount } from "./real";

/**
 * Failure reports with real accounts (ADR 0128, H3): what one crash sends and what is kept of it, the browsers that ask
 * for no reports, who sees them in the team area, and that creators' pages never send any. Each test finds its rows by
 * a word of its own and deletes them.
 */

test.skip(!realEnabled || process.env.NEXT_PUBLIC_ERROR_REPORTS !== "1", "Needs the local Supabase stack (E2E_SUPABASE=1) and a build with NEXT_PUBLIC_ERROR_REPORTS=1.");

const WORDS = { de, en, ar } as const;

const words: string[] = [];
/** A word whose rows go when the tests are done. */
function newWord(): string {
  const word = crashWord();
  words.push(word);
  return word;
}
test.afterAll(async () => {
  for (const word of words) expect((await service().from("client_errors").delete().like("message", `%${word}%`)).error).toBeNull();
});

const rowsWith = async (word: string) => {
  const { data, error } = await service().from("client_errors").select("*").like("message", `%${word}%`).order("kind");
  expect(error).toBeNull();
  return data ?? [];
};

async function creator(prefix: string): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  return createRealAccount({ email, username, locale: "en", onboarded: true, page: seedPage(username, "en", { displayName: "Mila Sommer" }) });
}

const crashScreen = (page: Page) => page.getByRole("heading", { level: 1, name: en.app.crash.title, exact: true });

test("a crash sends one report without a cookie or an address, and one row without anything personal is kept @real", async ({ page }) => {
  test.setTimeout(90_000);
  const word = newWord();
  const account = await creator("crash");
  await signIn(page, account.email, "/en/app/settings");
  const reports = watchReports(page);
  await breakLegalScreen(page, word);
  await page.goto(`/en${CRASH_ROUTE}?secret=abc`);
  await expect(crashScreen(page)).toBeVisible();
  await expect.poll(() => reports.length).toBe(1);

  const [sent] = reports;
  if (!sent) throw new Error("no report");
  expect(sent.method()).toBe("POST");
  const body = sent.postDataJSON() as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(["k", "l", "m", "n", "p", "s"]);
  expect(body).toMatchObject({ k: "screen", n: "TypeError", m: scrubbedMessage(word), p: CRASH_ROUTE, l: "en" });
  const headers = await sent.allHeaders();
  expect(headers.cookie, "no cookie").toBeUndefined();
  expect([undefined, `${new URL(page.url()).origin}/`], "at most the origin").toContain(headers.referer);
  const answer = await sent.response();
  expect(answer?.status()).toBe(204);

  const [row, ...others] = await rowsWith(word);
  expect(others).toEqual([]);
  expect(row).toMatchObject({ kind: "screen", route: CRASH_ROUTE, name: "TypeError", message: scrubbedMessage(word), locale: "en", hits: 1 });
  expect(row?.stack).toMatch(/^[\w.~-]+\.js:\d+:\d+(\n[\w.~-]+\.js:\d+:\d+){0,4}$/);
  // Hexadecimal and file names of our own: any three letters can stand there.
  const kept = JSON.stringify({ ...row, signature: "", stack: "" }).toLowerCase();
  for (const never of ["mila", "sommer", "23456789", "linkyo.app", "abc", "?", account.email, account.username, account.id]) {
    expect(kept, `the row holds "${never}"`).not.toContain(never.toLowerCase());
  }

  // "Try again" meets the same failure: said once.
  await page.getByRole("button", { name: en.app.crash.retry, exact: true }).click();
  await expect(crashScreen(page)).toBeVisible();
  await page.waitForTimeout(1000);
  expect(reports).toHaveLength(1);

  // The next page load counts once more, in the same row.
  await page.reload();
  await expect.poll(() => reports.length).toBe(2);
  await expect.poll(async () => (await rowsWith(word)).map(({ hits }) => hits)).toEqual([2]);
});

test("a promise nobody took and an error in a timer have kinds of their own; with Global Privacy Control nothing is sent @real", async ({ page, context }) => {
  const account = await creator("crash-kinds");
  await signIn(page, account.email, "/en/app/settings");
  await expect(page.getByRole("heading", { level: 1, name: en.app.nav.settings, exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const word = newWord();
  const reports = watchReports(page);
  await failTwice(page, word);
  await expect.poll(async () => (await rowsWith(word)).map(({ kind, name, route, hits }) => ({ kind, name, route, hits }))).toEqual([
    { kind: "error", name: "RangeError", route: "/app/settings", hits: 1 },
    { kind: "promise", name: "TypeError", route: "/app/settings", hits: 1 },
  ]);
  expect(reports).toHaveLength(2);

  const quiet = newWord();
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { configurable: true, get: () => true });
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: en.app.nav.settings, exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await failTwice(page, quiet);
  await page.waitForTimeout(1500);
  expect(reports, "none with Global Privacy Control").toHaveLength(2);
  expect(await rowsWith(quiet)).toEqual([]);
});

test("an owner sees the failure on the Overview, an admin does not @real", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const word = newWord();
  const account = await creator("crash-seen");
  const context = await browser.newContext();
  const theirs = await context.newPage();
  await signIn(theirs, account.email, "/en/app/settings");
  await breakLegalScreen(theirs, word);
  await theirs.goto(`/en${CRASH_ROUTE}`);
  await expect(crashScreen(theirs)).toBeVisible();
  await expect.poll(async () => (await rowsWith(word)).length).toBe(1);
  await context.close();

  const panel = page.locator("section[aria-labelledby=client-errors-title]");
  const admin = await createTeamMember("crash-admin", "admin");
  await signInTeam(page, admin, "/de/admin");
  await expect(page.locator("main [data-kpis]")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(panel).toHaveCount(0);

  const owner = await createTeamMember("crash-owner", "owner");
  for (const cell of matrix({ widths: [390, 1440], schemes: ["light"], motions: ["reduce"] })) {
    const said = WORDS[cell.locale].admin.clientErrors;
    const where = `${cell.locale} ${String(cell.width)}`;
    await applyCell(page, cell);
    await signInTeam(page, owner, `/${cell.locale}/admin`);
    const row = panel.getByRole("listitem").filter({ hasText: word });
    await expect(row).toContainText(said.kind.screen);
    await expect(row).toContainText(CRASH_ROUTE);
    await expect(row.locator("code")).toHaveText(`TypeError: ${scrubbedMessage(word)}`);
    const details = row.getByRole("button");
    await details.press("Enter");
    await expect(details).toHaveAttribute("aria-expanded", "true");
    await expect(row.getByRole("region", { name: said.details })).toContainText(".js:");
    expect(await axe(page, "section[aria-labelledby=client-errors-title]"), where).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(1);
    await capture(page, "h", "client-errors", cell, { of: panel });
  }
});

test("a creator's page, their booking page and a booking's own page send nothing and load no script @real", async ({ page }) => {
  test.setTimeout(90_000);
  const { username } = await seedBookingAccount({ prefix: "crash-page" });
  // Without the bookings flag the last two are "not found" pages, which must stay as quiet.
  for (const address of [`/${username}`, `/${username}/termin`, "/b/AAAAAAAAAAAAAAAAAAAAAA"]) await staysSilent(page, address, { anyStatus: true });
});
