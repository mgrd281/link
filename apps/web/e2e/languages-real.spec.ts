import AxeBuilder from "@axe-core/playwright";
import type { Block } from "@linkyo/blocks";
import { textKey } from "@linkyo/blocks/translations";
import type { Page } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { createRealAccount, expect, mockCalls, realEnabled, seedPage, service, signIn, test, uniqueName, type RealAccount } from "./real";

/**
 * One page in several languages (ADR 0124) with real accounts: the local stack, the proxy and the creator page's own
 * routes, and the local mock Messages API for the AI's suggestion. Run with the real-mode environment:
 *
 *   E2E_SUPABASE=1 E2E_MOCKS=1 AI_ENABLED=1 npx playwright test e2e/languages-real.spec.ts --grep @real --project desktop
 *
 * (the build and `next start` need AI_ENABLED=1, ANTHROPIC_API_KEY=sk-ant-local-test and ANTHROPIC_BASE_URL pointing at
 * the mock, as for ai-build-app.spec.ts.)
 *
 * 1. The bare address picks the visitor's language from Accept-Language (English, or the main language when the page
 *    does not have the one asked for); the cache never mixes them up.
 * 2. Each language's own address: in its language and direction, no Vary on Accept-Language, its own canonical, hreflang for every
 *    language and x-default; no cookie anywhere.
 * 3. The switcher: a named nav at the foot, lang and hreflang on each link, aria-current on the shown one; axe.
 * 4. A page in one language has no switcher, and its language addresses lead back to the page.
 * 5. "Translate with AI": one call to the mock, no address or phone number in it, the suggestion shown with them put
 *    back, nothing stored until the owner takes it, and one AI draft counted.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const BIO = "Neue Songs jeden Monat.";
const BIO_EN = "New songs every month.";
const TAGLINE = "Sängerin aus Köln";

const link = (title: string): Block => ({ id: "l1", type: "link", visible: true, highlight: false, title, url: "https://example.com/album" });

/** A German page with an English translation of its bio and link (and none of its tagline: it falls back). */
async function translated(prefix: string): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  const page = seedPage(username, "de", { displayName: "Mira Okafor", bio: BIO, tagline: TAGLINE }, [link("Neues Album")]);
  page.profile.translations = { en: { profile: { [textKey(BIO)]: BIO_EN }, blocks: { l1: { [textKey("Neues Album")]: "New album" } } } };
  return createRealAccount({ email, username, locale: "de", onboarded: true, page });
}

async function axe(page: Page, label: string) {
  // A page just opened is still changing over from the last one: measured halfway, a colour is not the page's. (Not the
  // hero's own fade: it follows the scrolling and never ends.)
  await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.timeline instanceof DocumentTimeline).map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`),
    label,
  ).toEqual([]);
}

const langOf = (html: string) => /<html[^>]*\slang="([a-z]{2})"/.exec(html)?.[1] ?? null;

test.describe("a page in several languages @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

  // The proxy marks the bare address `Vary: …, Accept-Language` (proxy.test.ts). Under `next start` Next.js 16 replaces
  // the Vary of every page it renders with its own, so here the header cannot be read; on Vercel it is checked live at
  // go-live (SUPABASE_SETUP.md). What holds everywhere is tested here: each visitor's answer is cached on its own.
  test("the bare address follows Accept-Language, and the cache never mixes them up @real", async ({ request }) => {
    const owner = await translated("lang-accept");
    // Twice each, interleaved: the second answer of each comes from the cache.
    for (let round = 0; round < 2; round += 1) {
      const english = await request.get(`/${owner.username}`, { headers: { "accept-language": "en-GB,en;q=0.9,de;q=0.5" } });
      expect(english.status()).toBe(200);
      const englishHtml = await english.text();
      expect(langOf(englishHtml)).toBe("en");
      expect(englishHtml).toContain(BIO_EN);
      // Untranslated texts stay in the main language.
      expect(englishHtml).toContain(TAGLINE);

      const german = await request.get(`/${owner.username}`, { headers: { "accept-language": "de-DE,de;q=0.9" } });
      const germanHtml = await german.text();
      expect(langOf(germanHtml)).toBe("de");
      expect(germanHtml).toContain(BIO);
      expect(germanHtml).not.toContain(BIO_EN);

      // A language the page does not have: the main language.
      const french = await request.get(`/${owner.username}`, { headers: { "accept-language": "fr-FR,fr;q=0.9,ar;q=0.8" } });
      expect(langOf(await french.text())).toBe("de");
      for (const response of [english, german, french]) expect(response.headers()["set-cookie"]).toBeUndefined();
    }
  });

  test("each language has its own address: canonical, hreflang, no Vary, no cookie @real", async ({ request }) => {
    const owner = await translated("lang-address");
    const response = await request.get(`/en/${owner.username}`, { headers: { "accept-language": "de" } });
    expect(response.status()).toBe(200);
    expect(response.headers().vary?.toLowerCase() ?? "").not.toContain("accept-language");
    expect(response.headers()["set-cookie"]).toBeUndefined();
    const html = await response.text();
    expect(langOf(html)).toBe("en");
    expect(html).toContain(BIO_EN);
    expect(html).toMatch(new RegExp(`<link rel="canonical" href="[^"]*/en/${owner.username}"`, "i"));
    for (const [hreflang, path] of [
      ["de", `/de/${owner.username}`],
      ["en", `/en/${owner.username}`],
      ["x-default", `/${owner.username}`],
    ] as const) {
      expect(html).toMatch(new RegExp(`<link rel="alternate" hreflang="${hreflang}" href="[^"]*${path}"`, "i"));
    }
    // A language the page does not have leads back to the page.
    const arabic = await request.get(`/ar/${owner.username}`, { maxRedirects: 0 });
    expect([307, 308]).toContain(arabic.status());
    expect(arabic.headers().location).toMatch(new RegExp(`/${owner.username}$`));
  });

  test("the switcher at the foot of the page: named, marked, in each language's own words @real", async ({ page, context }) => {
    const owner = await translated("lang-switch");
    await page.goto(`/de/${owner.username}`);
    const nav = page.getByRole("navigation", { name: de.creator.languages.label });
    await expect(nav.getByRole("link", { name: "Deutsch" })).toHaveAttribute("aria-current", "page");
    const english = nav.getByRole("link", { name: "English" });
    await expect(english).toHaveAttribute("hreflang", "en");
    await expect(english).toHaveAttribute("lang", "en");
    await expect(nav.getByRole("link")).toHaveCount(2);
    await axe(page, "de");
    await english.click();
    await page.waitForURL(`**/en/${owner.username}`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("navigation", { name: en.creator.languages.label }).getByRole("link", { name: "English" })).toHaveAttribute("aria-current", "page");
    // The page's own words follow the language shown.
    await expect(page.getByRole("link", { name: en.creator.privacy })).toBeVisible();
    await axe(page, "en");
    expect(await context.cookies()).toEqual([]);
  });

  test("a page in one language has no switcher, and no language addresses @real", async ({ page, request }) => {
    const { username, email } = uniqueName("lang-single");
    await createRealAccount({ email, username, locale: "de", onboarded: true, page: seedPage(username, "de", { bio: BIO }) });
    await page.goto(`/${username}`);
    await expect(page.locator("nav[data-languages]")).toHaveCount(0);
    expect(await page.locator('link[rel="alternate"][hreflang]').count()).toBe(0);
    const english = await request.get(`/en/${username}`, { maxRedirects: 0 });
    expect([307, 308]).toContain(english.status());
  });
});

test.describe("translate with AI @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack, the mocks and AI_ENABLED=1 (E2E_SUPABASE=1).");
  test.describe.configure({ timeout: 120_000 });

  test("one call, no contacts in it, a suggestion that is only kept once taken, one AI draft counted @real", async ({ page, tag }) => {
    const { username, email } = uniqueName("lang-ai");
    const booking = `booking-${tag}@example.com`;
    // The mock answers translate-en: F1 the tagline, F2 the bio (with its address put back).
    const bio = `Neue Songs jeden Monat. Booking: ${booking} [[fixture:translate-en#${tag}]]`;
    const seeded = seedPage(username, "de", { displayName: "Mira Okafor", tagline: "Musik aus Mannheim", bio });
    seeded.profile.translations = { en: {} };
    const owner = await createRealAccount({ email, username, locale: "de", onboarded: true, page: seeded });

    await signIn(page, owner.email, "/de/app/languages");
    await page.waitForURL("**/de/app/languages");
    const t = de.app.languages;
    const ask = page.getByRole("button", { name: t.ai.action });
    await expect(ask).toBeEnabled({ timeout: 20_000 });
    await expect(page.getByText(t.ai.privacy)).toBeVisible();
    await ask.click();

    const suggestions = page.locator("[data-language-suggestions=ai]");
    await expect(suggestions).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("[data-suggestion]").filter({ hasText: "Music from Mannheim" })).toBeVisible();
    await expect(page.locator("[data-suggestion]").filter({ hasText: `New songs every month. Booking: ${booking}` })).toBeVisible();
    expect(await mockCalls(tag)).toBe(1);

    // Nothing is stored before the owner takes it.
    const before = await service().from("sites").select("page").eq("profile_id", owner.id).single();
    expect(JSON.stringify(before.data?.page)).not.toContain("Music from Mannheim");

    await suggestions.getByRole("button", { name: t.suggestions.takeAll }).click();
    await expect(page.locator("[data-translation]").first()).toHaveValue("Music from Mannheim");
    await expect
      .poll(async () => JSON.stringify((await service().from("sites").select("page").eq("profile_id", owner.id).single()).data?.page), { timeout: 15_000 })
      .toContain("Music from Mannheim");

    const { data: runs } = await service().from("ai_runs").select("status, counted, prompt_version, schema_version, route").eq("profile_id", owner.id);
    expect(runs).toEqual([{ status: "succeeded", counted: true, prompt_version: "translate-v1", schema_version: "translations-v1", route: "dashboard" }]);
    // The page now says it was partly written by AI in English.
    const stored = (await service().from("sites").select("page").eq("profile_id", owner.id).single()).data?.page as { profile: { translations?: { en?: { ai?: boolean } } } };
    expect(stored.profile.translations?.en?.ai).toBe(true);
  });
});
