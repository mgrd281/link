import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { expect, realEnabled, test } from "./real";

/**
 * Custom domains in the dashboard (ADR 0125), demo build, desktop and mobile, with axe. The demo is Free and has no
 * server: Settings › Eigene Domain shows what it is, the plain Pro note with one row to the plan, and a sample marked
 * "Beispiel" that runs the whole flow in the browser (nothing stored, nothing sent).
 *
 * 1. de: Settings lists the pane and the row opens it; the palette finds it by "dns"; the Free note and the plan row;
 *    the sample refuses an IP address and a Linkyo address in plain words; a domain typed with capitals and https://
 *    is shown lowercased with its two records (TXT `_linkyo.<host>` with the sample token, CNAME to Vercel's target),
 *    each with copy buttons named after the record (the kit's 40 px icon button, reached at 44 px on a touch screen);
 *    "Jetzt prüfen" makes it active, says so in the status region and hides the records; removing asks first (Cancel
 *    keeps it) and then brings the form back. axe at every step.
 * 2. ar, mirrored: the same flow; the hostname and the record values stay left-to-right inside the right-to-left page.
 *    In both languages every value inside a sentence (the example domain, also in the field's error; the page's
 *    address; `https://`; `_linkyo.www`; the host in the dialog) sits in its own left-to-right <bdi>, on one line.
 * 3. At 320 px (ar and de) nothing scrolls sideways, the long TXT value wraps inside its card, and the values inside
 *    sentences stay whole.
 * 4. Honest pricing: with the switch off (every demo build) the plan pane lists no own domain, and the pricing on the
 *    home page names it under Pro as planned.
 * 5. Nothing leaves the app's origin, and the demo asks none of the domain routes.
 *
 * Screenshots go to DOMAINS_SHOTS=<dir> when it is set.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.DOMAINS_SHOTS ?? "";
/** The sample's TXT value (domain-screen.tsx, SAMPLE_TOKEN). */
const SAMPLE_TOKEN = "5f2c9a71d04b8e36a1c7f09d2e4b6a83";
const HOST = "www.mila-musik.de";

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const heading = (page: Page) => page.locator("#main h1").first();
const plain = (text: string) => text.replace(/<\/?bdi>/g, "");

// Every request the page makes, by test: none may leave the app's origin, and none may reach /api/domains.
const requests = new WeakMap<Page, URL[]>();
test.beforeEach(({ page }) => {
  const seen: URL[] = [];
  requests.set(page, seen);
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) seen.push(new URL(request.url()));
  });
});
test.afterEach(({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "http://localhost:3100").origin;
  const seen = requests.get(page) ?? [];
  expect(seen.filter((url) => url.origin !== origin).map((url) => url.href)).toEqual([]);
  expect(seen.filter((url) => url.pathname.startsWith("/api/domains")).map((url) => url.href)).toEqual([]);
});

async function signedIn(page: Page, locale: Locale) {
  const name = `dom-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(heading(page)).toBeVisible();
  return name;
}

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true });
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

const sample = (page: Page) => page.locator("[data-domain-sample]");
/** A toast (the Toaster's list) holding `text`. */
const toastOf = (page: Page, text: string) => page.locator("ol li").filter({ hasText: text });
const field = (page: Page, locale: Locale) => sample(page).getByRole("textbox", { name: MESSAGES[locale].app.domain.field });

/**
 * A host, an address, a record name or an example value inside a sentence: in its own left-to-right <bdi>, and on one
 * line (it moves to the next line whole instead of breaking at its hyphens). A string is matched exactly.
 */
async function isolated(scope: Locator, value: string | RegExp) {
  const pattern = typeof value === "string" ? new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`) : value;
  const element = scope.locator("bdi").filter({ hasText: pattern }).first();
  await expect(element, `${String(value)} in a <bdi>`).toBeVisible();
  await expect(element).toHaveAttribute("dir", "ltr");
  const lines = await element.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  expect(lines, `${String(value)} on one line`).toBe(1);
}

/** The page's own address (`linkyo.app/<name>`; every test's name starts with "dom-"). */
const ADDRESS = /\/dom-[a-z0-9]+$/;

/** Opens the pane from Settings, as a creator would. */
async function openPane(page: Page, locale: Locale) {
  const m = MESSAGES[locale].app;
  await page.goto(`/${locale}/app/settings`);
  await expect(heading(page)).toBeVisible();
  // A row of the Settings list, or on a laptop the section panel beside it (ADR 0135: no row twice).
  await page.locator("#main, #nav-panel").getByRole("link", { name: m.settings.panes.domain, exact: true }).filter({ visible: true }).first().click();
  await page.waitForURL(`**/${locale}/app/settings/domain`);
  await expect(heading(page)).toHaveText(m.settings.panes.domain);
}

/** The whole sample flow in one locale; checks axe at every step and takes the screenshots. */
async function sampleFlow(page: Page, locale: Locale) {
  const m = MESSAGES[locale].app.domain;
  const main = page.locator("#main");

  // Free: the plain note and one row to the plan, never a dialog.
  await expect(main.getByText(plain(m.proOnly))).toBeVisible();
  await expect(main.getByRole("link", { name: m.planLink })).toHaveAttribute("href", `/${locale}/app/settings/plan`);
  await expect(sample(page).getByText(m.sample.badge, { exact: true })).toBeVisible();
  await expect(sample(page).getByText(m.sample.lead)).toBeVisible();
  // The values in the sentences: the intro's example and the page's address, the hint's scheme.
  await isolated(main, m.placeholder);
  await isolated(main, ADDRESS);
  await isolated(sample(page), "https://");
  expect(await axe(page)).toEqual([]);
  await shot(page, `domains-${locale}-1-free`);

  // Refusals in plain words, before anything is "connected".
  const input = field(page, locale);
  // The box is laid out left to right (TextField's `ltr` sets it on the frame), so the typed domain reads LTR in ar too.
  await expect(input).toHaveCSS("direction", "ltr");
  await input.fill("192.0.2.10");
  await sample(page).getByRole("button", { name: m.connect }).click();
  await expect(sample(page).getByText(m.problems.ip)).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  // The example in the error is isolated too (the field's message takes rich text).
  await input.fill("mila-musik");
  await sample(page).getByRole("button", { name: m.connect }).click();
  await expect(sample(page).getByText(plain(m.problems.format))).toBeVisible();
  await isolated(sample(page), m.placeholder);
  await input.fill("mila.linkyo.app");
  await sample(page).getByRole("button", { name: m.connect }).click();
  await expect(sample(page).getByText(m.problems.linkyo)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await shot(page, `domains-${locale}-2-refused`);

  // Connected: lowercased, without the scheme, with its two records.
  await input.fill("https://WWW.Mila-Musik.de/");
  await sample(page).getByRole("button", { name: m.connect }).click();
  await expect(toastOf(page, m.sample.connected)).toBeVisible();
  const hostname = sample(page).locator("bdi", { hasText: HOST }).first();
  await expect(hostname).toHaveText(HOST);
  await expect(hostname).toHaveAttribute("dir", "ltr");
  await expect(sample(page).getByText(m.status.pending, { exact: true })).toBeVisible();
  const records = sample(page).locator("li").filter({ has: page.locator("dl") });
  await expect(records).toHaveCount(2);
  await expect(records.nth(0).locator("dd")).toHaveText([`_linkyo.${HOST}`, SAMPLE_TOKEN]);
  await expect(records.nth(1).locator("dd")).toHaveText([HOST, "cname.vercel-dns.com"]);
  for (const type of ["TXT", "CNAME"]) {
    for (const label of [m.copyName, m.copyValue]) {
      const button = sample(page).getByRole("button", { name: label.replace("{type}", type), exact: true });
      await expect(button).toBeVisible();
      // Drawn at the kit's 40 px; on a touch screen its `::before` grows the target to 44 px (IconButton).
      const box = await button.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(40);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
      const target = await button.evaluate((element) => {
        const before = getComputedStyle(element, "::before");
        return { coarse: matchMedia("(pointer: coarse)").matches, width: parseFloat(before.width), height: parseFloat(before.height) };
      });
      if (target.coarse) {
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
      }
    }
  }
  for (const value of await records.locator("dd bdi").all()) await expect(value).toHaveAttribute("dir", "ltr");
  // The records' hint names the short record name; the note under Remove names the page's address.
  await isolated(sample(page), "_linkyo.www");
  await isolated(sample(page), ADDRESS);
  expect(await axe(page)).toEqual([]);
  await shot(page, `domains-${locale}-3-records`);

  // Checked: active, said in the status region, the records gone, the address to copy; no link out of the sample.
  await sample(page).getByRole("button", { name: m.check }).click();
  await expect(sample(page).getByText(m.status.active, { exact: true })).toBeVisible();
  await expect(sample(page).getByRole("status")).toHaveText(m.checkedActive);
  await expect(records).toHaveCount(0);
  await expect(sample(page).getByRole("button", { name: m.copyAddress })).toBeVisible();
  await expect(sample(page).getByRole("link", { name: m.open })).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await shot(page, `domains-${locale}-4-active`);

  // Removing asks first; Cancel keeps the domain.
  await sample(page).getByRole("button", { name: m.remove }).click();
  const dialog = page.getByRole("alertdialog", { name: m.removeTitle });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("bdi", { hasText: HOST })).toHaveAttribute("dir", "ltr");
  await isolated(dialog, HOST);
  await isolated(dialog, ADDRESS);
  expect(await axe(page)).toEqual([]);
  await shot(page, `domains-${locale}-5-confirm`);
  await dialog.getByRole("button", { name: m.cancel }).click();
  await expect(dialog).toBeHidden();
  await expect(hostname).toBeVisible();
  await sample(page).getByRole("button", { name: m.remove }).click();
  await page.getByRole("alertdialog", { name: m.removeTitle }).getByRole("button", { name: m.removeConfirm }).click();
  await expect(toastOf(page, m.removed)).toBeVisible();
  await expect(field(page, locale)).toBeVisible();
  await expect(field(page, locale)).toHaveValue("");
}

test.describe("custom domains in the dashboard (demo, ADR 0125)", () => {
  test.skip(realEnabled, "Demo build only (no Supabase settings).");

  test("de: Settings and the palette lead to the pane; the sample runs from the domain to active and back", async ({ page }) => {
    await signedIn(page, "de");
    // The palette finds the pane by one of its words.
    await page.keyboard.press("ControlOrMeta+k");
    const combobox = page.getByRole("combobox", { name: de.app.palette.label });
    await expect(combobox).toBeFocused();
    await combobox.fill("dns");
    await expect(page.getByRole("option", { name: de.app.settings.panes.domain })).toBeVisible();
    await page.keyboard.press("Enter");
    await page.waitForURL("**/de/app/settings/domain");
    await expect(heading(page)).toHaveText(de.app.settings.panes.domain);

    await openPane(page, "de");
    await noSideScroll(page);
    await sampleFlow(page, "de");
  });

  test("ar: the same flow, mirrored, with domains and records left to right", async ({ page }) => {
    await signedIn(page, "ar");
    await openPane(page, "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await noSideScroll(page);
    await sampleFlow(page, "ar");
  });

  for (const locale of ["ar", "de"] as const) {
    test(`${locale} at 320 px: nothing scrolls sideways, the long values wrap in their card`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 720 });
      await signedIn(page, locale);
      await page.goto(`/${locale}/app/settings/domain`);
      await expect(heading(page)).toBeVisible();
      const m = MESSAGES[locale].app.domain;
      await field(page, locale).fill("sehr-lange-subdomain-fuer-den-test.mila-musik-und-freunde.de");
      await sample(page).getByRole("button", { name: m.connect }).click();
      await expect(toastOf(page, m.sample.connected)).toBeVisible();
      await noSideScroll(page);
      const card = sample(page).locator("li").filter({ has: page.locator("dl") }).first();
      const cardBox = await card.boundingBox();
      for (const value of await card.locator("dd").all()) {
        const box = await value.boundingBox();
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((cardBox?.x ?? 0) + (cardBox?.width ?? 0) + 1);
        expect(box?.x ?? 0).toBeGreaterThanOrEqual((cardBox?.x ?? 0) - 1);
      }
      // The values in the sentences stay whole on a narrow phone.
      await isolated(page.locator("#main"), m.placeholder);
      await isolated(page.locator("#main"), ADDRESS);
      await isolated(sample(page), "_linkyo.www");
      expect(await axe(page)).toEqual([]);
      await shot(page, `domains-${locale}-320`);
    });
  }

  test("honest pricing: no own domain in the plan pane while the switch is off, planned on /funktionen and not in the pricing", async ({ page }) => {
    await signedIn(page, "de");
    await page.goto("/de/app/settings/plan");
    await expect(heading(page)).toBeVisible();
    await expect(page.locator("#main").getByText(de.app.settings.plan.includes.domain)).toHaveCount(0);

    // What is planned stands on /funktionen alone (programme D3.4): the home page's plans and /preise do not name it.
    await page.goto("/de");
    await expect(page.locator("#pricing")).not.toContainText(de.marketing.pricing.pro.lines.domain);
    await page.goto("/de/preise");
    await expect(page.getByRole("table")).not.toContainText(de.marketing.pricing.pro.lines.domain);
    await page.goto("/de/funktionen#geplant");
    await expect(page.locator('[data-planned="domain"]')).toContainText(de.marketing.pricing.pro.lines.domain);
  });
});
