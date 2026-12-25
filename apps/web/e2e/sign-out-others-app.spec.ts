import { test as base, type Browser, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { axe } from "./matrix";
import { clientAs, createRealAccount, expect, realEnabled, signIn, test, uniqueName, type RealAccount } from "./real";

/**
 * "Alle anderen Geräte abmelden" in Einstellungen › Konto (programme H2.5). With real accounts: this device stays signed
 * in, the others do not; a device that is signed out itself is told so, never "done"; a server that fails or does not answer
 * is a message, and the button works again. The demo and Linkyo's iPhone app do not offer it.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const LOCALES = Object.keys(MESSAGES) as Locale[];
const STUB = process.env.E2E_STUB === "1";
const path = (locale: Locale) => `/${locale}/app/settings/account`;
const LOGOUT = /\/auth\/v1\/logout\b/;

/** The signal of the app's document-start script (app-mode-app.spec.ts has all of it). */
const APP_SIGNAL = `(() => {
  const mark = () => { document.documentElement.dataset.app = "ios"; };
  if (document.documentElement) mark();
  else new MutationObserver((_, observer) => { if (document.documentElement) { mark(); observer.disconnect(); } }).observe(document, { childList: true });
})();`;

const words = (locale: Locale) => MESSAGES[locale].app.settings;
const button = (page: Page, locale: Locale) => page.locator("#signins").getByRole("button", { name: words(locale).signOutOthers, exact: true });
const asked = (page: Page, locale: Locale) => page.getByRole("alertdialog", { name: words(locale).signOutOthersTitle });
const over = (page: Page, locale: Locale) => page.getByRole("alertdialog", { name: words(locale).signInAgainTitle });
const done = (page: Page, locale: Locale) => page.getByText(words(locale).signOutOthersDone);

/** Opens the question and says yes to it. */
async function press(page: Page, locale: Locale): Promise<void> {
  await button(page, locale).click();
  await asked(page, locale).getByRole("button", { name: words(locale).signOutOthers, exact: true }).click();
}

/** Linkyo is flat and has no underlines (ADR 0037, ADR 0041). */
const drawnWrong = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("#signins *, [role=alertdialog], [role=alertdialog] *")]
      .filter((element) => getComputedStyle(element).boxShadow !== "none" || getComputedStyle(element).textDecorationLine !== "none")
      .map((element) => element.outerHTML.slice(0, 80)),
  );

async function account(locale: Locale = "de"): Promise<RealAccount> {
  return createRealAccount({ ...uniqueName("others"), locale, onboarded: true });
}

/** Another device of the same account: a browser of its own with a session of its own. */
async function otherDevice(browser: Browser, person: RealAccount, next: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, person.email, next);
  return page;
}

/** What an hour does: this browser's session has to be renewed when it is needed next. */
async function expire(page: Page): Promise<void> {
  const context = page.context();
  const parts = (await context.cookies()).filter((cookie) => /^sb-.*-auth-token(\.\d+)?$/.test(cookie.name)).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const before = parts.map((cookie) => cookie.value).join("");
  const kept = JSON.parse(Buffer.from(before.replace(/^base64-/, ""), "base64url").toString("utf8")) as { expires_at: number };
  const after = `base64-${Buffer.from(JSON.stringify({ ...kept, expires_at: Math.floor(Date.now() / 1000) - 60 })).toString("base64url")}`;
  // Only digits changed, so the value fills the same cookies.
  expect(after).toHaveLength(before.length);
  let from = 0;
  const changed = parts.map((cookie) => ({ ...cookie, value: after.slice(from, (from += cookie.value.length)) }));
  await context.addCookies(changed);
}

/** Lets the session run out and opens the page again. Answers how the renewal went. */
async function renewal(page: Page): Promise<number> {
  const [answer] = await Promise.all([page.waitForResponse(/\/auth\/v1\/token\?grant_type=refresh_token/), expire(page).then(() => page.reload())]);
  return answer.status();
}

base.describe("the demo", () => {
  base.skip(realEnabled || STUB, "The demo build; the tests below cover real accounts.");

  base("has no other device, so nothing is offered", async ({ page }) => {
    await page.goto(`/de/signup?name=others-${Date.now().toString(36)}`);
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(`others-${Date.now().toString(36)}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/de/app/welcome");
    await page.getByRole("button", { name: de.app.welcome.skip }).click();
    await page.waitForURL("**/de/app");
    await page.goto(path("de"));
    await expect(page.getByRole("heading", { name: words("de").signIns })).toBeVisible();
    await expect(button(page, "de")).toHaveCount(0);
  });
});

test.describe("real accounts", () => {
  test.skip(!realEnabled, "Needs the local stack (E2E_SUPABASE=1).");

  test("the device that asks stays signed in, the other one lands on the login at its next renewal @real", async ({ page, browser }) => {
    const person = await account();
    await signIn(page, person.email, path("de"));
    const other = await otherDevice(browser, person, "/de/app");
    await expect(other.locator("#main h1").first()).toBeVisible();

    await button(page, "de").click();
    const dialog = asked(page, "de");
    await expect(dialog).toContainText(words("de").signOutOthersBody);
    const [request] = await Promise.all([page.waitForRequest((candidate) => LOGOUT.test(candidate.url()) && candidate.method() === "POST"), dialog.getByRole("button", { name: words("de").signOutOthers, exact: true }).click()]);
    expect(new URL(request.url()).searchParams.get("scope")).toBe("others");
    expect((await request.response())?.status()).toBe(204);
    await expect(done(page, "de").first()).toBeVisible();
    await expect(over(page, "de")).toHaveCount(0);

    // This device's session can be renewed.
    expect(await renewal(page)).toBe(200);
    await expect(button(page, "de")).toBeVisible();

    // The other one's cannot: its token is good for an hour at most.
    expect(await renewal(other)).toBe(400);
    await other.waitForURL(/\/de\/login\?next=/);
    await expect(other.locator("#login-email")).toBeVisible();
    await other.context().close();
  });

  for (const locale of LOCALES) {
    test(`${locale}: at twice the text size the button stays inside the screen, all its words in it @real`, async ({ page }) => {
      const person = await account(locale);
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn(page, person.email, path(locale));
      await expect(button(page, locale)).toBeVisible();
      const height = (await button(page, locale).boundingBox())?.height ?? 0;
      expect(height).toBeGreaterThanOrEqual(40);
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      await button(page, locale).scrollIntoViewIfNeeded();
      const box = await button(page, locale).boundingBox();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 999) <= 390, `inside the screen: ${JSON.stringify(box)}`).toBe(true);
      // The words themselves: on touch the button's hit area reaches past its edge, so its scroll size says nothing.
      const outside = await button(page, locale).evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const edge = element.getBoundingClientRect();
        return [...range.getClientRects()].filter((line) => line.left < edge.left || line.right > edge.right || line.top < edge.top || line.bottom > edge.bottom).length;
      });
      expect(outside, "lines of words outside the button").toBe(0);
      await page.screenshot({ path: test.info().outputPath(`text-200-${locale}.png`) });
    });
  }

  test("a device that was signed out itself is told so, by the server's own answer, and can sign in again @real", async ({ page }) => {
    const person = await account();
    await signIn(page, person.email, path("de"));
    await expect(button(page, "de")).toBeVisible();
    // Another device was faster.
    const faster = await clientAs(person.email);
    expect((await faster.auth.signOut({ scope: "others" })).error).toBeNull();
    const [answer] = await Promise.all([page.waitForResponse((response) => LOGOUT.test(response.url()) && response.request().method() === "POST"), press(page, "de")]);
    expect(answer.status()).toBe(403);
    await expect(over(page, "de")).toBeVisible();
    await expect(done(page, "de")).toHaveCount(0);
    await over(page, "de").getByRole("button", { name: words("de").signInAgain }).click();
    await page.waitForURL(/\/de\/login\?next=/);
    expect(new URL(page.url()).searchParams.get("next")).toBe("/app/settings/account");
    await expect(page.locator("#login-email")).toBeVisible();
    // The faster device was not touched.
    expect((await faster.auth.refreshSession()).error).toBeNull();
  });

  for (const [way, name] of [["signInAgain", "sign in again"], ["cancel", "cancel"]] as const) {
    test(`signed out from elsewhere and with a token that has run out: told so before the page goes, then the login (${name}) @real`, async ({ page }) => {
      const person = await account();
      await signIn(page, person.email, path("de"));
      await expect(button(page, "de")).toBeVisible();
      const faster = await clientAs(person.email);
      expect((await faster.auth.signOut({ scope: "others" })).error).toBeNull();
      // What the dashboard still reads in the background (with bookings, the list of them) must not be the first to find
      // the dead session: then the page goes to the login before anything was pressed.
      await page.waitForLoadState("networkidle");
      await expire(page);
      // The renewal is refused and the library forgets the session: the dashboard would close without a word.
      const [answer] = await Promise.all([page.waitForResponse(/\/auth\/v1\/token\?grant_type=refresh_token/), press(page, "de")]);
      expect(answer.status()).toBe(400);
      await expect(over(page, "de")).toContainText(words("de").signInAgainBody);
      await expect(done(page, "de")).toHaveCount(0);
      await over(page, "de").getByRole("button", { name: words("de")[way], exact: true }).click();
      await page.waitForURL(/\/de\/login\?next=/);
      expect(new URL(page.url()).searchParams.get("next")).toBe("/app/settings/account");
      await expect(page.locator("#login-email")).toBeVisible();
    });
  }

  for (const [answered, name] of [[true, "answered"], [false, "closed without an answer"]] as const) {
    test(`signed out from elsewhere, and something else finds it while the question stands: the screen stays under it (${name}) @real`, async ({ page }) => {
      const person = await account();
      await signIn(page, person.email, path("de"));
      await expect(button(page, "de")).toBeVisible();
      const faster = await clientAs(person.email);
      expect((await faster.auth.signOut({ scope: "others" })).error).toBeNull();
      await page.waitForLoadState("networkidle");
      await button(page, "de").click();
      await expect(asked(page, "de")).toBeVisible();
      await expire(page);
      // What a laptop does that wakes up: the library renews the session, as a read in the background would.
      const [answer] = await Promise.all([page.waitForResponse(/\/auth\/v1\/token\?grant_type=refresh_token/), page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")))]);
      expect(answer.status()).toBe(400);
      await page.waitForTimeout(1_000);
      await expect(asked(page, "de")).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(path("de"));
      await asked(page, "de").getByRole("button", { name: answered ? words("de").signOutOthers : words("de").cancel, exact: true }).click();
      if (answered) {
        await expect(over(page, "de")).toContainText(words("de").signInAgainBody);
        await expect(done(page, "de")).toHaveCount(0);
        await over(page, "de").getByRole("button", { name: words("de").signInAgain, exact: true }).click();
      }
      await page.waitForURL(/\/de\/login\?next=/);
      expect(new URL(page.url()).searchParams.get("next")).toBe("/app/settings/account");
      await expect(page.locator("#login-email")).toBeVisible();
    });
  }

  for (const locale of LOCALES) {
    test(`${locale}: the question, and "signed out here" instead of "done"; axe, 320 px, flat @real`, async ({ page }) => {
      const person = await account(locale);
      await page.setViewportSize({ width: 320, height: 720 });
      await page.route(LOGOUT, (route) => route.fulfill({ status: 403, headers: { "x-supabase-api-version": "2024-01-01" }, json: { code: "session_not_found", message: "Session from session_id claim in JWT does not exist" } }));
      await signIn(page, person.email, path(locale));
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await button(page, locale).scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const box = await button(page, locale).boundingBox();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 999) <= 320, `the button is inside the screen: ${JSON.stringify(box)}`).toBe(true);
      expect(await axe(page, "#signins")).toEqual([]);

      await button(page, locale).click();
      await expect(asked(page, locale)).toContainText(words(locale).signOutOthersBody);
      expect(await axe(page, "[role=alertdialog]")).toEqual([]);
      expect(await drawnWrong(page)).toEqual([]);
      await asked(page, locale).getByRole("button", { name: words(locale).signOutOthers, exact: true }).click();

      await expect(over(page, locale)).toContainText(words(locale).signInAgainBody);
      await expect(done(page, locale)).toHaveCount(0);
      expect(await axe(page, "[role=alertdialog]")).toEqual([]);
      expect(await drawnWrong(page)).toEqual([]);
      await over(page, locale).getByRole("button", { name: words(locale).signInAgain }).click();
      await page.waitForURL(new RegExp(`/${locale}/login\\?next=`));
    });
  }

  test("a server that never answers: a message after eight seconds, and the button works again @real", async ({ page }) => {
    const person = await account();
    await signIn(page, person.email, path("de"));
    await expect(button(page, "de")).toBeVisible();
    // Taken and left without an answer.
    await page.route(LOGOUT, () => undefined);
    await press(page, "de");
    await expect(button(page, "de")).toHaveAttribute("aria-busy", "true");
    await expect(page.getByText(de.auth.errors.serverError).first()).toBeVisible({ timeout: 12_000 });
    await expect(button(page, "de")).not.toHaveAttribute("aria-busy", "true");
    await expect(over(page, "de")).toHaveCount(0);
    await page.unroute(LOGOUT);
    await press(page, "de");
    await expect(done(page, "de").first()).toBeVisible();
  });

  test("a server that fails is a message, and the button works again @real", async ({ page }) => {
    const person = await account();
    await signIn(page, person.email, path("de"));
    await expect(button(page, "de")).toBeVisible();
    await page.route(LOGOUT, (route) => route.fulfill({ status: 500, json: { code: "unexpected_failure", message: "Internal Server Error" } }));
    await press(page, "de");
    await expect(page.getByText(de.auth.errors.serverError).first()).toBeVisible();
    await expect(done(page, "de")).toHaveCount(0);
    await expect(over(page, "de")).toHaveCount(0);
    await page.unroute(LOGOUT);
    await press(page, "de");
    await expect(done(page, "de").first()).toBeVisible();
  });

  test("by keyboard: Enter opens it on Abbrechen, Escape closes it, the focus is back on the button @real", async ({ page }) => {
    const person = await account();
    await signIn(page, person.email, path("de"));
    await button(page, "de").focus();
    await page.keyboard.press("Enter");
    await expect(asked(page, "de").getByRole("button", { name: words("de").cancel })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(asked(page, "de")).toHaveCount(0);
    await expect(button(page, "de")).toBeFocused();
    // While the answer is on its way, Enter on the busy button does not ask again.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(LOGOUT, async (route) => {
      await held;
      await route.continue();
    });
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(button(page, "de")).toHaveAttribute("aria-busy", "true");
    await expect(button(page, "de")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(asked(page, "de")).toHaveCount(0);
    release();
    await expect(done(page, "de").first()).toBeVisible();
    await expect(button(page, "de")).not.toHaveAttribute("aria-busy", "true");
  });

  test("Linkyo's iPhone app does not offer it: its own session is one of the others @real", async ({ page }) => {
    const person = await account();
    await page.addInitScript(APP_SIGNAL);
    await signIn(page, person.email, path("de"));
    await expect(page.getByRole("heading", { name: words("de").signIns })).toBeVisible();
    await expect(button(page, "de")).toHaveCount(0);
  });
});
