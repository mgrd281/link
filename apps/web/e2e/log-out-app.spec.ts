import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type BrowserContext, type Page, type Route, type TestInfo } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { axe as axeNow, settle } from "./matrix";
import { realEnabled } from "./real";
import { signInAccount, STUB, stubEnabled } from "./stub-team";

/**
 * Logging out of the dashboard on a good line and on a bad one, with real accounts behind the stand-in for Supabase
 * (stub-app.spec.ts says how it is built and run; E2E_STUB=1). Whatever the line does, the session leaves this browser
 * within seconds, and a change that could not be saved is asked about first. `STUB_SHOTS=<dir>` saves pictures.
 */
const FILES = { de, ar };
type Lang = keyof typeof FILES;

const isSites = (url: URL) => url.pathname.endsWith("/rest/v1/sites");
/** Once nothing moves any more: a colour halfway to the dark scheme, or under a backdrop still coming in, is no finding. */
const axe = async (page: Page) => {
  await settle(page);
  return axeNow(page);
};
const session = async (context: BrowserContext) => (await context.cookies()).map(({ name }) => name).filter((name) => name.includes("-auth-token"));

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const dir = process.env.STUB_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  // The dialog has come in.
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(dir, `log-out-${name}-${String(page.viewportSize()?.width)}-${testInfo.project.name}.png`) });
}

/** Settings of a signed-in account, and what a test does there. */
async function settings(page: Page, context: BrowserContext, baseURL: string | undefined, lang: Lang, testInfo: TestInfo) {
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 390, height: 844 });
  const { id, site } = await signInAccount(context, baseURL, lang);
  await page.goto(`/${lang}/app/settings`);
  const t = FILES[lang].app;
  const row = page.getByRole("button", { name: t.settings.logout, exact: true });
  await row.scrollIntoViewIfNeeded();
  return {
    t,
    row,
    ask: page.getByRole("alertdialog", { name: new RegExp(`^(${t.settings.logoutAsk.title}|${t.settings.logoutAsk.maybeTitle})$`) }),
    /** The language of the page changes: a change that is saved. */
    change: () => page.getByLabel(t.settings.rows.pageLanguage).selectOption("en"),
    /** Another device saves another page meanwhile. */
    elsewhere: async () => {
      const newer = { ...site, page: { ...site.page, profile: { ...site.page.profile, displayName: "Mara Neu" } }, updated_at: "2026-11-21T10:00:00Z" };
      expect((await fetch(`${STUB}/__stub/seed`, { method: "POST", body: JSON.stringify({ sites: { [id]: newer } }) })).ok).toBe(true);
    },
  };
}

/** Saves reach the database only once `release()` is called; `count` of them have been sent. */
async function holdSaves(page: Page) {
  let release: () => void = () => undefined;
  const until = new Promise<void>((resolve) => (release = resolve));
  const saves = { count: 0, answered: 0, release: () => release() };
  await page.route(isSites, async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    saves.count += 1;
    await until;
    await route.continue().catch(() => undefined);
    saves.answered += 1;
  });
  return saves;
}

test.describe("logging out", () => {
  test.skip(!stubEnabled, "needs the stub build (E2E_STUB=1), see stub-app.spec.ts");

  for (const lang of ["de", "ar"] as const) {
    test(`${lang}: a save that never gets an answer: the button says it is at it, then the question, and either answer holds`, async ({ page, context, baseURL }, testInfo) => {
      const { t, row, ask, change } = await settings(page, context, baseURL, lang, testInfo);
      const saves = await holdSaves(page);
      await change();
      await row.click();
      await expect(row).toHaveAttribute("aria-busy", "true", { timeout: 2_000 });
      await expect(page.getByRole("status").filter({ hasText: t.settings.logoutBusy })).toHaveCount(1);
      await shot(page, testInfo, `${lang}-busy`);
      // A second press does nothing: no second question, no other end.
      await row.dispatchEvent("click");
      await expect(ask).toBeVisible({ timeout: 8_000 });
      await expect(page.getByRole("alertdialog")).toHaveCount(1);
      expect(saves.count).toBe(1);
      // The save may arrive all the same: the question says perhaps, in its title too.
      await expect(ask).toHaveAccessibleName(t.settings.logoutAsk.maybeTitle);
      await expect(ask).toContainText(t.settings.logoutAsk.maybe);
      await expect(ask).toContainText(t.settings.logoutAsk.trying);
      const stay = ask.getByRole("button", { name: t.settings.logoutAsk.stay, exact: true });
      await expect(stay).toBeFocused();
      expect(await axe(page)).toEqual([]);
      await shot(page, testInfo, `${lang}-question`);
      await page.emulateMedia({ colorScheme: "dark" });
      await shot(page, testInfo, `${lang}-question-dark`);
      expect(await axe(page)).toEqual([]);
      await page.emulateMedia({ colorScheme: "light" });

      await stay.click();
      await expect(ask).toHaveCount(0);
      await expect(row).toBeFocused();
      await expect(row).not.toHaveAttribute("aria-busy", "true");
      expect(await session(context)).toHaveLength(1);

      await row.click();
      await expect(ask).toBeVisible({ timeout: 8_000 });
      const anyway = Date.now();
      const asked: string[] = [];
      page.on("request", (request) => asked.push(`${new URL(request.url()).pathname} ${request.postData() ?? ""}`));
      await ask.getByRole("button", { name: t.settings.logoutAsk.confirm, exact: true }).click();
      await expect.poll(() => session(context), { timeout: 4_000 }).toEqual([]);
      await page.waitForURL(`**/${lang}/login**`);
      await expect(page.locator("#login-email")).toBeVisible();
      expect(Date.now() - anyway).toBeLessThan(8_000);
      // The copy visitors get is told of the save on its way, before the session ends.
      const told = asked.indexOf('/api/account/revalidate {"late":true}');
      expect(told).toBeGreaterThanOrEqual(0);
      expect(asked.findIndex((request) => request.startsWith("/auth/v1/logout"))).toBeGreaterThan(told);
    });

    test(`${lang}: the save goes through while the question stands: the log-out goes on by itself`, async ({ page, context, baseURL }, testInfo) => {
      const { row, ask, change } = await settings(page, context, baseURL, lang, testInfo);
      const saves = await holdSaves(page);
      await change();
      await row.click();
      await expect(ask).toBeVisible({ timeout: 8_000 });
      const saved = page.waitForResponse((response) => isSites(new URL(response.url())) && response.request().method() === "PATCH");
      saves.release();
      expect((await saved).status()).toBe(200);
      await page.waitForURL(`**/${lang}/login**`);
      expect(await session(context)).toEqual([]);
      await expect(page.locator("#login-email")).toBeVisible();
    });

    test(`${lang}: without a line: asked first, then signed out with a word where the login cannot load, and there it is once the line is back`, async ({ page, context, baseURL }, testInfo) => {
      const { t, row, ask, change } = await settings(page, context, baseURL, lang, testInfo);
      await context.setOffline(true);
      await change();
      await row.click();
      await expect(ask).toBeVisible({ timeout: 4_000 });
      // Nothing left this browser: the change is not saved, and the question does not call that possible.
      await expect(ask).toHaveAccessibleName(t.settings.logoutAsk.title);
      await expect(ask).toContainText(`${t.settings.logoutAsk.body} ${t.settings.logoutAsk.trying}`);
      expect(await session(context)).toHaveLength(1);
      await ask.getByRole("button", { name: t.settings.logoutAsk.confirm, exact: true }).click();
      const heading = page.getByRole("heading", { level: 1, name: t.signedOut.title, exact: true });
      await expect(heading).toBeVisible({ timeout: 5_000 });
      await expect(heading).toBeFocused();
      expect(await session(context)).toEqual([]);
      expect(new URL(page.url()).pathname).toBe(`/${lang}/app/settings`);
      expect(await axe(page)).toEqual([]);
      await shot(page, testInfo, `${lang}-signed-out`);
      await context.setOffline(false);
      await page.waitForURL(`**/${lang}/login**`);
      await expect(page.locator("#login-email")).toBeVisible();
    });
  }

  test("offline with a change, and the line comes back while the question stands: saved at once, then logged out", async ({ page, context, baseURL }, testInfo) => {
    const { row, ask, change } = await settings(page, context, baseURL, "de", testInfo);
    await context.setOffline(true);
    await change();
    await row.click();
    await expect(ask).toBeVisible({ timeout: 4_000 });
    // The store's own tries are further apart by now (2 s, 5 s, 15 s): its next one is not what saves here.
    await page.waitForTimeout(3_000);
    await expect(ask).toBeVisible();
    const saved = page.waitForResponse((response) => isSites(new URL(response.url())) && response.request().method() === "PATCH", { timeout: 2_000 });
    await context.setOffline(false);
    expect((await saved).status()).toBe(200);
    await page.waitForURL("**/de/login**");
    expect(await session(context)).toEqual([]);
  });

  for (const lang of ["de", "ar"] as const) {
    test(`${lang}: whoever leaves Settings while the save still waits is asked where they are`, async ({ page, context, baseURL }, testInfo) => {
      const { t, row, ask, change } = await settings(page, context, baseURL, lang, testInfo);
      await holdSaves(page);
      await change();
      await row.click();
      await page.getByRole("link", { name: t.nav.page, exact: true }).first().click();
      await page.waitForURL(`**/${lang}/app/editor`);
      await expect(ask).toBeVisible({ timeout: 8_000 });
      expect(new URL(page.url()).pathname).toBe(`/${lang}/app/editor`);
      await expect(ask.getByRole("button", { name: t.settings.logoutAsk.stay, exact: true })).toBeFocused();
      expect(await axe(page)).toEqual([]);
      await shot(page, testInfo, `${lang}-question-editor`);
      await ask.getByRole("button", { name: t.settings.logoutAsk.confirm, exact: true }).click();
      await page.waitForURL(`**/${lang}/login**`);
      expect(await session(context)).toEqual([]);
    });
  }

  test("whoever has gone on to look at the page is asked in the dashboard's black and grey", async ({ page, context, baseURL }, testInfo) => {
    const { row, ask, change } = await settings(page, context, baseURL, "de", testInfo);
    await holdSaves(page);
    await change();
    await row.click();
    // The way there from here: Home's link to it, without a new document.
    await page.evaluate(() => (window as unknown as { next: { router: { push: (href: string) => void } } }).next.router.push("/de/app/preview"));
    await page.waitForURL("**/de/app/preview");
    await expect(ask).toBeVisible({ timeout: 8_000 });
    await expect(ask).toHaveAttribute("data-console", /.*/);
    await shot(page, testInfo, "de-question-preview");
  });

  test("the browser says that it is online, and nothing gets through: a word stands for the login page, and it opens by itself", async ({ page, context, baseURL }, testInfo) => {
    const { t, row, ask } = await settings(page, context, baseURL, "de", testInfo);
    await page.waitForLoadState("networkidle");
    const dead = (route: Route) => route.abort("namenotresolved");
    await context.route("**/*", dead);
    await row.click();
    const heading = page.getByRole("heading", { level: 1, name: t.signedOut.title, exact: true });
    await expect(heading).toBeVisible({ timeout: 8_000 });
    await expect(ask).toHaveCount(0);
    expect(await session(context)).toEqual([]);
    // No button: it would lead to the browser's own error page.
    await expect(page.getByRole("link", { name: t.signedOut.login, exact: true })).toHaveCount(0);
    await page.waitForTimeout(4_000);
    await expect(heading).toBeVisible();
    await context.unroute("**/*", dead);
    await page.waitForURL("**/de/login**");
    await expect(page.locator("#login-email")).toBeVisible();
  });

  test("the page was changed elsewhere, and that costs the change: asked, not logged out over it", async ({ page, context, baseURL }, testInfo) => {
    const { t, row, ask, change, elsewhere } = await settings(page, context, baseURL, "de", testInfo);
    const saves = await holdSaves(page);
    await change();
    await row.click();
    await expect.poll(() => saves.count).toBe(1);
    await elsewhere();
    saves.release();
    await expect(ask).toBeVisible();
    // Gone is gone: the question says what the message behind it says, nobody promises that it is still being saved, and
    // nothing goes on by itself.
    await expect(ask).toContainText(t.sync.conflict.body);
    await expect(ask).toHaveAccessibleName(t.settings.logoutAsk.title);
    await expect(ask).not.toContainText(t.settings.logoutAsk.body);
    await expect(ask).not.toContainText(t.settings.logoutAsk.maybe);
    await expect(ask).not.toContainText(t.settings.logoutAsk.trying);
    await shot(page, testInfo, "de-question-changed-elsewhere");
    await page.waitForTimeout(3_000);
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: t.settings.logoutAsk.stay, exact: true }).click();
    // Nothing waits any more.
    await row.click();
    await page.waitForURL("**/de/login**");
  });

  test("a legal notice that was typed and not saved is asked about too", async ({ page, context, baseURL }, testInfo) => {
    const { t, row, ask } = await settings(page, context, baseURL, "de", testInfo);
    await page.getByRole("link", { name: new RegExp(`^${t.settings.rows.legal}`) }).click();
    await page.getByLabel(t.settings.legalName).fill("Mara Beispiel");
    await page.goBack();
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await expect(ask).toBeVisible();
    await expect(ask).toHaveAccessibleName(t.settings.logoutAsk.title);
    await expect(ask).toContainText(t.settings.logoutAsk.body);
    await expect(ask).not.toContainText(t.settings.logoutAsk.trying);
    await ask.getByRole("button", { name: t.settings.logoutAsk.confirm, exact: true }).click();
    await page.waitForURL("**/de/login**");
    expect(await session(context)).toEqual([]);
  });

  test("nothing waits, or what waits is saved: no question, the server is told, the login page is there", async ({ page, context, baseURL }, testInfo) => {
    const { row, ask, change } = await settings(page, context, baseURL, "de", testInfo);
    const asked: string[] = [];
    page.on("request", (request) => asked.push(`${request.method()} ${new URL(request.url()).pathname}`));
    let questions = 0;
    await page.exposeFunction("questionSeen", () => (questions += 1));
    await page.evaluate(() => {
      new MutationObserver(() => {
        if (document.querySelector("[role=alertdialog]")) void (window as unknown as { questionSeen: () => Promise<void> }).questionSeen();
      }).observe(document.body, { childList: true, subtree: true });
    });
    await change();
    await row.click();
    await page.waitForURL("**/de/login**");
    await expect(page.locator("#login-email")).toBeVisible();
    await expect(ask).toHaveCount(0);
    expect(questions).toBe(0);
    expect(await session(context)).toEqual([]);
    const order = ["PATCH /rest/v1/sites", "POST /api/account/revalidate", "POST /auth/v1/logout"];
    expect(asked.filter((request) => order.includes(request)).filter((request, i, all) => all.indexOf(request) === i)).toEqual(order);
  });

  test("the session has run out and its renewal never answers: gone from this browser within seconds, in the other tabs too", async ({ page, context, baseURL }, testInfo) => {
    const { row, ask } = await settings(page, context, baseURL, "de", testInfo);
    const other = await context.newPage();
    await other.goto("/de/app");
    await expect(other.locator("#main h1").first()).toBeVisible();
    await page.bringToFront();
    for (const tab of [page, other]) await tab.route("**/auth/v1/token**", () => undefined);
    // An hour later: the access token in the cookie no longer counts.
    await page.evaluate(() => {
      const [name = "", value = ""] = (/sb-[^=;]+-auth-token=[^;]*/.exec(document.cookie)?.[0] ?? "").split("=");
      const bytes = Uint8Array.from(atob(value.replace("base64-", "").replaceAll("-", "+").replaceAll("_", "/")), (one) => one.charCodeAt(0));
      const kept = JSON.parse(new TextDecoder().decode(bytes)) as { expires_at: number };
      kept.expires_at = Math.floor(Date.now() / 1000) - 60;
      const written = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(kept)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
      document.cookie = `${name}=base64-${written}; path=/`;
    });
    const renewal = page.waitForRequest("**/auth/v1/token**");
    await row.click();
    await renewal;
    await expect.poll(() => session(context), { timeout: 6_000 }).toEqual([]);
    await page.waitForURL("**/de/login**");
    await expect(ask).toHaveCount(0);
    await other.waitForURL("**/de/login**");
  });

  test("the login page does not answer: after a while a word stands for it, and it opens when it is there", async ({ page, context, baseURL }, testInfo) => {
    const { t, row } = await settings(page, context, baseURL, "de", testInfo);
    let release: () => void = () => undefined;
    const until = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/de\/login/, async (route) => {
      await until;
      await route.continue().catch(() => undefined);
    });
    await row.click();
    await expect.poll(() => session(context)).toEqual([]);
    await expect(page.getByRole("heading", { level: 1, name: t.signedOut.title, exact: true })).toBeVisible({ timeout: 8_000 });
    await expect(page.getByRole("link", { name: t.signedOut.login, exact: true })).toHaveAttribute("href", "/de/login?next=%2Fapp%2Fsettings");
    expect(await axe(page)).toEqual([]);
    release();
    await expect(page.locator("#login-email")).toBeVisible({ timeout: 15_000 });
  });
});

test("the demo logs out at once, a legal notice that was not saved or not", async ({ page }) => {
  test.skip(stubEnabled || realEnabled, "Demo mode.");
  const { app } = FILES.de;
  const name = `out-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.goto(`/de/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL("**/de/app/welcome");
  await page.getByRole("button", { name: app.welcome.skip, exact: true }).click();
  await page.waitForURL("**/de/app");
  await page.goto("/de/app/settings");
  await page.getByRole("link", { name: new RegExp(`^${app.settings.rows.legal}`) }).click();
  await page.getByLabel(app.settings.legalName).fill("Mara Beispiel");
  await page.goBack();
  await page.getByRole("button", { name: app.settings.logout, exact: true }).click();
  await page.waitForURL("**/de/login**", { timeout: 5_000 });
  await expect(page.locator("#login-email")).toBeVisible();
});
