import { readFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import type { Browser, Page } from "@playwright/test";
import { createTranslator } from "next-intl";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { expect, realEnabled, test } from "./real";

/**
 * The fan list in the demo (ADR 0122). Examples and the demo never store an address:
 * 1. An example's sign-up form without JavaScript sends nothing and keeps what was typed (`method="dialog"`, ADR 0130,
 *    item 10). The calm page of a sample ("Just a preview") in German and in Arabic (mirrored): a post to our own route
 *    leads to it, it sets no cookie, axe passes.
 * 2. With JavaScript the same form says so in place and posts nothing.
 * 3. The Fans screen (/app/fans) in de and ar: labelled sample data on example.com, three numbers, the double opt-in
 *    steps, the CSV export (UTF-8 with its byte order mark, one row per sample), deleting one sample through the
 *    confirmation dialog; nothing leaves the app's origin; axe in light and dark.
 * 4. Stats leads to the Fans screen; the sign-up block's form has a promise and button words and says what the demo does.
 *
 * Runs in both projects (desktop 1440 px, mobile Pixel 7):
 *   PW_CHROMIUM_PATH=… npx playwright test e2e/fans-app.spec.ts --project desktop --project mobile
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** An example with a sign-up block in each language the tests use. */
const EXAMPLE: Record<"de" | "ar", string> = { de: "/de/p/journalist", ar: "/ar/p/matbakh-reem" };

const fans = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.fans" });
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`),
    label,
  ).toEqual([]);
}

/**
 * axe on a page that was reached without JavaScript: axe is a script, and with scripts off it never finishes. The same
 * address in a context with JavaScript (a test's `use` options reach `browser.newContext`, so it is switched on here)
 * serves the same HTML.
 */
async function axeWithScripts(browser: Browser, baseURL: string | undefined, url: string, label: string) {
  const context = await browser.newContext({ javaScriptEnabled: true, ...(baseURL ? { baseURL } : {}) });
  const page = await context.newPage();
  await page.goto(url);
  await axe(page, label);
  await context.close();
}

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

async function signedIn(page: Page, locale: Locale) {
  const name = `fans-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(page.locator("#main h1").first()).toBeVisible();
}

test.describe("the sign-up form on an example, without JavaScript", () => {
  test.skip(realEnabled, "Demo build only.");
  test.use({ javaScriptEnabled: false });

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: sends nothing and keeps the address; a sample that is posted gets a calm page that says nothing was sent`, async ({ page, context, browser, baseURL }) => {
      const words = MESSAGES[locale];
      await page.goto(EXAMPLE[locale]);
      const asked: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST" || request.isNavigationRequest()) asked.push(`${request.method()} ${request.url()}`);
      });
      const form = page.locator('form[method="dialog"]:has(input[type="email"])').first();
      await form.scrollIntoViewIfNeeded();
      const field = form.locator('input[type="email"]');
      await expect(field).not.toHaveAttribute("name", /./);
      await field.fill("leserin@example.com");
      await form.locator('button[type="submit"]').click();
      await expect(field).toHaveValue("leserin@example.com");
      expect(new URL(page.url()).pathname).toBe(EXAMPLE[locale]);
      expect(asked).toEqual([]);

      // Whoever posts a sample all the same is answered with a page, before anything is read or stored.
      const answer = await page.request.post("/api/fans/subscribe", { form: { sample: "1", locale, back: EXAMPLE[locale] }, headers: { accept: "text/html" }, maxRedirects: 0 });
      expect(answer.status()).toBe(303);
      await page.goto(answer.headers().location ?? "");
      await expect(page).toHaveURL(new RegExp(`/${locale}/fans/sent\\?state=sample`));

      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(words.fans.sent.sample.title);
      await expect(page.locator('[data-fan-state="sample"]')).toHaveAttribute("role", "status");
      await expect(page.locator('[data-fan-state="sample"]')).toContainText(words.fans.sent.sample.body);
      const back = page.getByRole("link", { name: words.fans.back });
      await expect(back).toHaveAttribute("href", EXAMPLE[locale]);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      expect(await context.cookies()).toEqual([]);
      await axeWithScripts(browser, baseURL, page.url(), `${locale} result page`);

      await back.click();
      await page.waitForURL(`**${EXAMPLE[locale]}`);
    });
  }

  test("an unknown answer reads as 'unavailable', and a way back to another site is dropped", async ({ page }) => {
    await page.goto("/de/fans/sent?state=hacked&back=https%3A%2F%2Fevil.example%2F");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(de.fans.sent.unavailable.title);
    await expect(page.getByRole("link", { name: de.fans.back })).toHaveCount(0);
  });
});

test.describe("the sign-up form on an example, with JavaScript", () => {
  test.skip(realEnabled, "Demo build only.");

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: says it is a preview in place and posts nothing`, async ({ page }) => {
      await page.goto(EXAMPLE[locale]);
      await page.waitForLoadState("networkidle");
      const sent: string[] = [];
      page.on("request", (request) => {
        if (request.method() !== "GET") sent.push(`${request.method()} ${request.url()}`);
      });
      const form = page.locator('form[method="dialog"]:has(input[type="email"])').first();
      await form.scrollIntoViewIfNeeded();
      // The example's form has no field name and no consent sentence: it is a sample, not a sign-up.
      await expect(form.locator('input[name="email"]')).toHaveCount(0);
      await expect(form.locator("[data-fan-form]")).toHaveCount(0);
      await form.locator('input[type="email"]').fill("leserin@example.com");
      await form.locator('button[type="submit"]').click();
      const status = page.locator("[data-newsletter-example]");
      await expect(status).toHaveAttribute("role", "status");
      await expect(status).toContainText(MESSAGES[locale].creator.newsletter.exampleTitle);
      await expect(status).toContainText(MESSAGES[locale].creator.newsletter.exampleBody);
      expect(sent).toEqual([]);
    });
  }
});

test.describe("the Fans screen (demo)", () => {
  test.skip(realEnabled, "Demo build only.");

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: labelled samples, the numbers, the CSV and deleting one; nothing leaves the origin`, async ({ page, baseURL }) => {
      const t = fans(locale);
      const origin = new URL(baseURL ?? "http://localhost:3100").origin;
      const foreign: string[] = [];
      page.on("request", (request) => {
        if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) foreign.push(request.url());
      });
      await signedIn(page, locale);
      await page.goto(`/${locale}/app/fans`);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t("title"));

      // Sample data, said so twice: the note above and the list's footer.
      const sample = page.locator("[data-fans-sample]");
      await expect(sample).toContainText(t("sample.title"));
      await expect(sample).toContainText(t("sample.body"));
      await expect(page.getByText(t("sample.footer"))).toBeVisible();

      // Six samples on example.com, each with a delete button named after its address.
      const rows = page.getByRole("button", { name: new RegExp(fill(t.raw("delete.label") as string, { email: ".+@example\\.com" })) });
      await expect(rows).toHaveCount(6);
      await expect(page.getByText(t("counts.confirmed"), { exact: true })).toBeVisible();
      await expect(page.getByText(t("counts.pending"), { exact: true })).toBeVisible();
      await expect(page.getByText(t("optIn.title"))).toBeVisible();

      // The CSV: a byte order mark, the header in the screen's language, one row per sample, no formula.
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: t("csv.action") }).click()]);
      expect(download.suggestedFilename()).toBe(t("csv.fileSample"));
      const csv = await readFile(await download.path(), "utf8");
      expect(csv.charCodeAt(0)).toBe(0xfeff);
      const lines = csv.slice(1).split("\n");
      expect(lines[0]).toBe(`"${t("csv.email")}","${t("csv.confirmed")}","${t("csv.source")}"`);
      expect(lines).toHaveLength(7);
      for (const line of lines.slice(1)) expect(line).toMatch(/^"[a-z.]+@example\.com","\d{4}-\d{2}-\d{2}T/);

      // Deleting one asks first, then the row and one confirmed are gone.
      const first = "lena.beispiel@example.com";
      await page.getByRole("button", { name: t("delete.label", { email: first }) }).click();
      const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
      await expect(dialog).toContainText(t("delete.title"));
      await expect(dialog).toContainText(first);
      await axe(page, `${locale} delete dialog`);
      await dialog.getByRole("button", { name: t("delete.confirm"), exact: true }).click();
      await expect(page.getByRole("button", { name: t("delete.label", { email: first }) })).toHaveCount(0);
      await expect(rows).toHaveCount(5);
      // The toast's own line (its announcement for screen readers says the same words in a live region).
      await expect(page.getByText(t("delete.done"), { exact: true })).toBeVisible();

      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        await axe(page, `${locale} Fans ${scheme}`);
      }
      // Nothing wider than the window (phone first).
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(foreign).toEqual([]);
    });
  }

  test("Stats leads to the fan list, and the sign-up block's form has its promise, button words and the demo's note", async ({ page }) => {
    await signedIn(page, "de");
    await page.goto("/de/app/analytics");
    const link = page.getByRole("link", { name: de.app.fans.open }).first();
    await expect(link).toBeVisible();
    await link.click();
    await page.waitForURL("**/de/app/fans");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(de.app.fans.title);

    // A sign-up block's form: the promise, the button's words (at most 30 characters) and what the demo does.
    await page.goto("/de/app/editor");
    await page.evaluate(() => {
      const key = "linkyo.demo.v1";
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { blocks: unknown[] } }> };
      const site = db.sites[db.session.accountId];
      if (site) site.page.blocks = [{ id: "news", type: "newsletter", visible: true, highlight: false, title: "Als Erste wissen" }];
      window.localStorage.setItem(key, JSON.stringify(db));
    });
    await page.goto("/de/app/editor?edit=news");
    const sheet = page.getByRole("dialog").first();
    await expect(sheet.getByLabel(de.app.fields.newsletterPromise)).toBeVisible();
    await expect(sheet.getByLabel(de.app.fields.newsletterButton)).toBeVisible();
    await expect(sheet.getByLabel(de.app.fields.newsletterButton)).toHaveAttribute("maxlength", "30");
    await expect(sheet.getByText(de.app.fields.signUp.demo)).toBeVisible();
  });
});
