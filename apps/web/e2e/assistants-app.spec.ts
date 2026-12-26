import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * Settings › KI-Assistenten (ADR 0126) on the demo build: the pane with the address to add in an assistant (copied
 * with the button), the steps, what an assistant may do and never does, the demo's sample assistant (marked as one, no
 * "Trennen"), no suggestions; the consent and review screens say the demo connects nothing; the MCP endpoint and its
 * metadata answer 503 ("needs a real Linkyo account"); the help and the Datenschutz do not name the feature (the demo
 * cannot use it). Desktop and mobile, German and Arabic (mirrored), axe in light and dark.
 *
 * The real flow (register, consent, tokens, tools, a suggestion applied and published) is `mcp-real.spec.ts` (@real).
 * Playwright's web server starts with LINKYO_MCP=on unless the run sets it.
 *
 *   npx playwright test assistants-app.spec.ts --project desktop --project mobile
 *   MCP_SHOTS=/some/dir npx playwright test assistants-app.spec.ts --project desktop --project mobile   # screenshots
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.MCP_SHOTS ?? "";
const stubEnabled = process.env.E2E_STUB === "1";

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const toasts = (page: Page) => page.locator("[role=region][aria-label$='(F8)'] li[data-state=open]");
/** A message as the screen shows it: the <bdi> marks are elements, not text. */
const plain = (message: string) => message.replace(/<\/?bdi>/g, "");

async function signedIn(page: Page, locale: Locale) {
  const name = `kia-${unique()}`;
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
  return MESSAGES[locale];
}

async function axe(page: Page, include?: string) {
  // Wait for the running animations that end (a skeleton's pulse never does): text mid-fade reads as too faint.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity))
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const builder = new AxeBuilder({ page }).withTags(WCAG);
  const results = await (include ? builder.include(include) : builder).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true });
}

/** Nothing wider than the screen (phone first). */
const overflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

test.describe("Settings › AI assistants (ADR 0126), demo", () => {
  test.skip(stubEnabled, "Runs on the demo build: it signs in with the demo code.");
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: the pane, the address copied, the sample assistant; mirrored in Arabic; axe`, async ({ page }) => {
      const m = await signedIn(page, locale);
      const a = m.app.assistants;

      // From Settings, as a creator finds it: a row of the list, or on a laptop the panel beside it (ADR 0135).
      await page.goto(`/${locale}/app/settings`);
      await page.locator("#main, #nav-panel").getByRole("link", { name: m.app.settings.panes.assistants, exact: true }).filter({ visible: true }).first().click();
      await page.waitForURL(`**/${locale}/app/settings/assistants`);
      await expect(page.locator("#main h1").first()).toHaveText(a.title);
      await expect(page).toHaveTitle(new RegExp(m.app.settings.panes.assistants));
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.locator("#main")).toContainText(a.lead);

      // The address: the endpoint on this site, left to right in every language, copied by the button.
      const connect = page.locator('section[aria-labelledby="assistants-connect"]');
      await expect(page.locator("#assistants-connect")).toHaveText(a.connect.title);
      const address = connect.locator('p[dir="ltr"]');
      await expect(address).toHaveText(/^https?:\/\/[^/\s]+\/api\/mcp$/);
      const url = (await address.textContent()) ?? "";
      await connect.getByRole("button", { name: a.connect.copy }).click();
      await expect(toasts(page).filter({ hasText: a.connect.copied })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

      // Three steps and the demo's own note (no "works with Claude or ChatGPT" promise here: nothing connects).
      const steps = connect.locator("ol > li");
      await expect(steps).toHaveCount(3);
      await expect(steps.nth(0)).toHaveText(plain(a.connect.step1));
      await expect(steps.nth(2)).toHaveText(plain(a.connect.step3));
      await expect(connect).toContainText(plain(a.connect.demo));
      await expect(connect).not.toContainText(plain(a.connect.footer));
      // Latin names inside Arabic text stay isolated.
      if (locale === "ar") await expect(steps.nth(2).locator("bdi")).toHaveText("Linkyo");

      // What an assistant may do, and never.
      const may = page.locator('section[aria-labelledby="assistants-may"], [aria-labelledby="assistants-may"]').first();
      await expect(page.locator("#assistants-may")).toHaveText(a.may.title);
      for (const line of [a.may.read, a.may.suggest, a.may.never]) await expect(may).toContainText(line);

      // The sample assistant, marked as one; nothing to end, no suggestions.
      await expect(page.locator("#assistants-connections")).toHaveText(a.connections.title);
      await expect(page.locator("#main")).toContainText(a.sample.name);
      await expect(page.locator("#main")).toContainText(a.sample.note);
      await expect(page.locator("#main").getByRole("button", { name: a.connections.revoke })).toHaveCount(0);
      await expect(page.locator("#assistants-suggestions")).toHaveText(a.suggestions.title);
      await expect(page.locator("#main")).toContainText(a.suggestions.empty);

      expect(await overflows(page), `${locale} fits the screen`).toBe(false);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        expect(await axe(page), `${locale} ${scheme} pane`).toEqual([]);
        await shot(page, `assistants-${locale}-${scheme}`);
      }
    });

    test(`${locale}: the consent and review screens connect nothing in the demo; never framed; axe`, async ({ page }) => {
      const m = await signedIn(page, locale);
      const a = m.app.assistants;

      const response = await page.goto(`/${locale}/app/connect/${"A".repeat(16)}${"b_-9".repeat(4)}`);
      expect(response?.headers()["x-frame-options"]).toBe("DENY");
      expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
      await expect(page.locator("main h1")).toHaveText(a.consent.title);
      await expect(page.locator("main")).toContainText(a.consent.demo);
      await expect(page.getByRole("button", { name: a.consent.allow })).toHaveCount(0);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      expect(await overflows(page), `${locale} consent fits`).toBe(false);
      expect(await axe(page), `${locale} consent`).toEqual([]);
      await shot(page, `assistants-consent-${locale}`);

      await page.goto(`/${locale}/app/suggestions/${randomUUID()}`);
      await expect(page.locator("header h1")).toHaveText(a.review.titlePlain);
      await expect(page.locator("main")).toContainText(a.review.demo);
      await expect(page.getByRole("button", { name: a.review.apply })).toHaveCount(0);
      expect(await axe(page), `${locale} review`).toEqual([]);
      await shot(page, `assistants-review-${locale}`);
      // "Später prüfen" goes back to the pane.
      await page.getByRole("button", { name: a.review.later }).click();
      await page.waitForURL(`**/${locale}/app/settings/assistants`);
      await expect(page.locator("#main h1").first()).toHaveText(a.title);
    });
  }

  test("the MCP endpoint and its metadata need a real account; help and Datenschutz do not name the feature", async ({ request, page }) => {
    const mcp = await request.post("/api/mcp", {
      headers: { Accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } },
    });
    expect(mcp.status()).toBe(503);
    expect(((await mcp.json()) as { error_description?: string }).error_description).toContain("real Linkyo account");
    for (const path of ["/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource/api/mcp", "/api/mcp/oauth/register"]) {
      const response = path.endsWith("register") ? await request.post(path, { data: { redirect_uris: ["https://example.com/cb"] } }) : await request.get(path);
      expect(response.status(), path).toBe(503);
    }

    // The demo cannot use it: the help lists no article for it, the privacy policy has no section.
    for (const locale of ["de", "en", "ar"] as const) {
      await page.goto(`/${locale}/hilfe`);
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(page.locator("#ki-assistenten")).toHaveCount(0);
    }
    await page.goto("/de/datenschutz");
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.locator("#ki-assistenten")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("Model Context Protocol");
  });
});
