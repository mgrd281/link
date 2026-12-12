import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { expect, realEnabled, test } from "./real";

/**
 * One page in several languages (ADR 0124), in the demo:
 * 1. The Languages screen (/app/languages) in de and ar: add English, translate one text (one step: undo and redo),
 *    the demo's labelled sample instead of the AI (nothing leaves the browser), "Take all" as one step, the preview in
 *    English, remove English behind the confirmation; axe at each stage; Arabic mirrored.
 * 2. An example in three languages (/de/p/nela-voss): the footer's switcher (a named nav, lang and hreflang on each
 *    link, aria-current on the shown one), each address in its language and direction, no cookie; axe.
 *
 * Runs in both projects (desktop 1440 px, mobile Pixel 7). `LANG_SHOTS=<dir>` also saves screenshots:
 *   PW_CHROMIUM_PATH=… LANG_SHOTS=$PWD/.shots/languages npx playwright test e2e/languages-app.spec.ts --project desktop --project mobile
 */

const MESSAGES = { de, en, ar } as const;
type Locale = "de" | "ar";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.LANG_SHOTS ?? "";

const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
const words = (locale: Locale) => MESSAGES[locale].app.languages;

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`),
    label,
  ).toEqual([]);
}

async function shot(page: Page, name: string, project: string) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}-${project}.png`), fullPage: true });
}

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

async function signedIn(page: Page, locale: Locale) {
  const name = `lang-${unique()}`;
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

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** What the test writes on the page, as a creator would. */
const LINK_TITLE: Record<Locale, string> = { de: "Neues Album", ar: "الألبوم الجديد" };
const BIO: Record<Locale, string> = { de: "Neue Songs jeden Monat.", ar: "أغانٍ جديدة كل شهر." };

/**
 * Gives a fresh page its first texts the way a creator would: a link block from the editor's Add sheet (the page is
 * open in the editor), then a short bio in Settings › Profile.
 */
async function addTexts(page: Page, locale: Locale) {
  const m = MESSAGES[locale];
  await page.getByRole("button", { name: m.app.nav.add, exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: m.app.add.title });
  await sheet.getByRole("button", { name: new RegExp(`^${escape(m.dashboard.types.link)}\\s*${escape(m.app.add.desc.link)}`) }).click();
  const edit = page.getByRole("dialog", { name: fill(m.app.edit.addTitle, { type: m.dashboard.types.link }) });
  await edit.getByLabel(m.app.fields.title, { exact: true }).fill(LINK_TITLE[locale]);
  await edit.getByLabel(m.app.fields.url, { exact: true }).fill("https://example.com/album");
  await edit.getByRole("button", { name: m.app.edit.add }).click();
  await expect(edit).toBeHidden();

  await page.goto(`/${locale}/app/settings`);
  await page
    .locator("#main")
    .getByRole("listitem")
    .filter({ has: page.getByText(m.app.settings.rows.profile, { exact: true }) })
    .getByRole("button")
    .click();
  const profile = page.getByRole("dialog", { name: m.app.profile.title });
  await profile.getByLabel(m.app.profile.bio).fill(BIO[locale]);
  await profile.getByRole("button", { name: m.app.profile.save }).locator("visible=true").first().click();
  await expect(profile).toBeHidden();
}

/** Nothing on the screen counts or offers to translate: no bar, no "0 of 0", no AI panel. */
async function nothingToCount(page: Page, locale: Locale) {
  const t = words(locale);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByText(fill(t.editor.progressValue, { done: 0, total: 0 }))).toHaveCount(0);
  await expect(page.getByText(fill(t.list.waiting, { done: 0, total: 0 }))).toHaveCount(0);
  await expect(page.getByText(t.ai.nothingEmpty)).toHaveCount(0);
  await expect(page.getByText(t.ai.demo)).toHaveCount(0);
  await expect(page.getByRole("button", { name: t.ai.sampleAction })).toHaveCount(0);
}

/** The progress line "{done} of {total}" of the open language, as numbers. */
async function progress(page: Page): Promise<{ done: number; total: number }> {
  const bar = page.getByRole("progressbar");
  const now = Number(await bar.getAttribute("aria-valuenow"));
  const max = Number(await bar.getAttribute("aria-valuemax"));
  return { done: now, total: max };
}

test.describe("the Languages screen in the demo", () => {
  test.skip(realEnabled, "Demo build only.");

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: add English, translate, a labelled sample instead of the AI, preview, remove`, async ({ page }, testInfo) => {
      const t = words(locale);
      const english = t.names.en;
      await signedIn(page, locale);
      const requests: string[] = [];
      page.on("request", (request) => requests.push(request.url()));

      // Settings › Your page leads here.
      await page.goto(`/${locale}/app/settings`);
      await page.getByRole("link", { name: new RegExp(MESSAGES[locale].app.settings.rows.pageLanguages) }).click();
      await page.waitForURL(`**/${locale}/app/languages`);
      await expect(page.getByRole("heading", { level: 1, name: MESSAGES[locale].app.nav.languages })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");

      // A fresh page (the welcome flow skipped) has no text yet: one clear empty state, nothing that counts, no AI.
      const empty = page.locator("[data-languages-empty]");
      const emptyHeading = empty.getByRole("heading", { level: 2, name: t.empty.title });
      await expect(emptyHeading).toBeVisible();
      await expect(empty).toContainText(t.empty.body);
      await nothingToCount(page, locale);
      await axe(page, `${locale}: nothing to translate yet`);
      await shot(page, `languages-${locale}-no-texts`, testInfo.project.name);
      // A language can still be added: the focus lands on the empty state, and its row says there is nothing yet.
      await page.getByRole("button", { name: fill(t.list.add, { language: english }) }).click();
      await expect(emptyHeading).toBeFocused();
      await expect(page.getByText(t.list.noTexts)).toBeVisible();
      await nothingToCount(page, locale);
      // Undo takes it back in one step.
      await page.getByRole("button", { name: MESSAGES[locale].app.undo, exact: true }).first().click();
      await expect(page.getByRole("button", { name: fill(t.list.add, { language: english }) })).toBeVisible();
      // The way on: the editor, where the page gets its first texts.
      await empty.getByRole("link", { name: t.empty.action }).click();
      await page.waitForURL(`**/${locale}/app/editor`);
      await addTexts(page, locale);

      // Back on the screen with texts to translate.
      await page.goto(`/${locale}/app/languages`);
      await expect(page.getByText(t.editor.none)).toBeVisible();
      await expect(page.locator("[data-languages-empty]")).toHaveCount(0);
      await axe(page, `${locale}: no language yet`);
      await shot(page, `languages-${locale}-empty`, testInfo.project.name);

      // Add English: the editor's heading takes focus; nothing is translated yet.
      await page.getByRole("button", { name: fill(t.list.add, { language: english }) }).click();
      const heading = page.getByRole("heading", { level: 2, name: fill(t.editor.title, { language: english }) });
      await expect(heading).toBeFocused();
      const start = await progress(page);
      expect(start.done).toBe(0);
      // The bio and the link's title.
      expect(start.total).toBe(2);
      await expect(page.getByText(fill(t.editor.notLive, { language: english }))).toBeVisible();

      // One field, one step: typed, left, undone, redone.
      const field = page.locator("[data-translation]").first();
      await field.fill("Hello from the test");
      await field.press("Tab");
      await expect.poll(async () => (await progress(page)).done).toBe(1);
      // The language's own address, a Latin one kept whole in an Arabic line.
      await expect(page.locator("bdi[dir=ltr]").filter({ hasText: /\/en\// }).first()).toBeVisible();
      const undo = page.getByRole("button", { name: MESSAGES[locale].app.undo, exact: true }).first();
      await undo.click();
      await expect.poll(async () => (await progress(page)).done).toBe(0);
      await expect(field).toHaveValue("");
      await page.getByRole("button", { name: MESSAGES[locale].app.redo, exact: true }).first().click();
      await expect(field).toHaveValue("Hello from the test");

      // The demo asks no AI: a labelled sample, taken in one step.
      await expect(page.getByText(t.ai.demo)).toBeVisible();
      await page.getByRole("button", { name: t.ai.sampleAction }).click();
      const suggestions = page.locator("[data-language-suggestions=sample]");
      await expect(suggestions.getByRole("heading", { name: t.suggestions.sampleTitle })).toBeVisible();
      await expect(page.locator("[data-suggestion]").first()).toContainText(t.suggestions.sampleLabel);
      await axe(page, `${locale}: sample shown`);
      await shot(page, `languages-${locale}-sample`, testInfo.project.name);
      await suggestions.getByRole("button", { name: t.suggestions.takeAll }).click();
      await expect.poll(async () => (await progress(page)).done).toBe(start.total);
      await expect(page.locator("[data-suggestion]")).toHaveCount(0);

      // The preview shows the page in English (beside the screen on a laptop, behind the preview button on a phone).
      if (testInfo.project.name === "mobile") {
        await page.getByRole("button", { name: MESSAGES[locale].app.preview.show }).first().click();
        await expect(page.getByRole("dialog").locator("[data-language-preview=en]")).toBeVisible();
        await shot(page, `languages-${locale}-preview`, testInfo.project.name);
        await page.keyboard.press("Escape");
      } else {
        await expect(page.locator("[data-preview-aside] [data-language-preview=en]")).toBeVisible();
        await page.locator("[data-preview-aside]").getByRole("radio", { name: t.names[locale === "ar" ? "ar" : "de"] }).click();
        await expect(page.locator(`[data-preview-aside] [data-language-preview=${locale}]`)).toBeVisible();
      }

      // Remove English behind the confirmation; Undo brings it back.
      await page.getByRole("button", { name: fill(t.list.remove, { language: english }) }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText(fill(t.removeDialog.title, { language: english }));
      await axe(page, `${locale}: remove dialog`);
      await dialog.getByRole("button", { name: t.removeDialog.confirm }).click();
      await expect(page.getByRole("button", { name: fill(t.list.add, { language: english }) })).toBeVisible();
      await expect(page.getByText(t.editor.none)).toBeVisible();

      // Nothing left the app's origin (the demo's sample is made in the browser).
      const origin = new URL(page.url()).origin;
      expect(requests.filter((url) => !url.startsWith(origin) && !url.startsWith("data:") && !url.startsWith("blob:"))).toEqual([]);
      expect(requests.some((url) => url.includes("/api/ai/translate"))).toBe(false);
    });
  }
});

test.describe("an example in three languages", () => {
  test.skip(realEnabled, "Demo build only.");

  test("the footer's switcher leads to each language's address, in its language and direction, without a cookie", async ({ page, context }, testInfo) => {
    await page.goto("/de/p/nela-voss");
    const nav = page.getByRole("navigation", { name: de.creator.languages.label });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link")).toHaveCount(3);
    const current = nav.getByRole("link", { name: "Deutsch" });
    await expect(current).toHaveAttribute("aria-current", "page");
    await expect(current).toHaveAttribute("lang", "de");
    const english = nav.getByRole("link", { name: "English" });
    await expect(english).toHaveAttribute("hreflang", "en");
    await expect(english).toHaveAttribute("href", "/en/p/nela-voss");
    await expect(nav.getByRole("link", { name: "العربية" })).toHaveAttribute("dir", "rtl");
    await axe(page, "de");
    await shot(page, "example-nela-de", testInfo.project.name);

    await english.click();
    await page.waitForURL("**/en/p/nela-voss");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByText("Singer · Songwriter · Founder")).toBeVisible();
    await expect(page.getByRole("navigation", { name: en.creator.languages.label }).getByRole("link", { name: "English" })).toHaveAttribute("aria-current", "page");
    // Names stay: the album and the hoodies keep theirs.
    await expect(page.getByRole("link", { name: /White Line Hoodie/ })).toBeVisible();
    await axe(page, "en");

    await page.goto("/ar/p/nela-voss");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByText("مغنية · كاتبة أغانٍ · مؤسِّسة")).toBeVisible();
    await axe(page, "ar");
    await shot(page, "example-nela-ar", testInfo.project.name);

    expect(await context.cookies()).toEqual([]);
  });

  test("a page in one language shows no switcher", async ({ page }) => {
    await page.goto("/de/p/lenz");
    await expect(page.locator("nav[data-languages]")).toHaveCount(0);
  });
});
