import { expect, test } from "@playwright/test";

import { sitePath, SITE_PATHNAMES } from "../src/i18n/pathnames";
import en from "../src/messages/en.json" with { type: "json" };

/**
 * The website's addresses in each language (programme D3.10, ADR 0129; i18n/pathnames.ts): `/en/features`, `/ar/help`,
 * `/de/hilfe`. Runs on both projects (desktop and phone).
 */
const LOCALES = ["de", "en", "ar"] as const;
const PAGES = Object.entries(SITE_PATHNAMES);

test.describe("another language's word", () => {
  test("leads permanently to the page's own address, in one step, with its query", async ({ request }) => {
    for (const locale of LOCALES) {
      for (const [folder, names] of PAGES) {
        const own = `/${locale}${sitePath(locale, folder)}`;
        for (const word of new Set(Object.values(names))) {
          const asked = `/${locale}${word}`;
          const answer = await request.get(`${asked}?utm_source=a%26b&x=1`, { maxRedirects: 0 });
          if (asked === own) {
            expect(answer.status(), asked).toBe(200);
            continue;
          }
          expect(answer.status(), asked).toBe(308);
          const to = new URL(answer.headers().location ?? "", answer.url());
          expect(`${to.pathname}${to.search}`, asked).toBe(`${own}?utm_source=a%26b&x=1`);
        }
      }
    }
  });

  test("an old link to a help article opens it: the browser keeps the anchor over the redirect", async ({ page }) => {
    await page.goto("/en/hilfe#konto-loeschen");
    await page.waitForURL("**/en/help#konto-loeschen");
    await expect(page.locator('[data-help-article="konto-loeschen"]')).toHaveAttribute("open", "");
  });
});

test("every address of the sitemap answers 200 without a redirect, is its own canonical address and names its language versions", async ({ request }) => {
  test.setTimeout(180_000);
  const xml = await (await request.get("/sitemap.xml")).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1] ?? "").pathname);
  expect(paths.length).toBeGreaterThan(20);
  expect(paths).toContain("/en/features");
  const listed = new Set(paths);
  for (const path of paths) {
    const answer = await request.get(path, { maxRedirects: 0 });
    expect(answer.status(), path).toBe(200);
    const html = await answer.text();
    const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
    expect(new URL(canonical ?? "", answer.url()).pathname, path).toBe(path);
    const alternates = [...html.matchAll(/<link rel="alternate" hrefLang="([^"]+)" href="([^"]+)"/gi)].map((match) => [match[1], new URL(match[2] ?? "", answer.url()).pathname] as const);
    expect(alternates.map(([code]) => code).sort(), path).toEqual(["ar", "de", "en", "x-default"]);
    for (const [code, to] of alternates) expect(listed.has(to), `${path} → ${String(code)}: ${to}`).toBe(true);
    // The answer's Link header names the same versions as the page, the default language too (proxy.ts).
    const header = [...(answer.headers().link ?? "").matchAll(/<([^>]+)>; rel="alternate"; hreflang="([^"]+)"/g)].map((match) => [match[2], new URL(match[1] ?? "", answer.url()).pathname] as const);
    expect(Object.fromEntries(header), `Link header of ${path}`).toEqual(Object.fromEntries(alternates));
  }
});

test("no page links to another language's word", async ({ page }) => {
  test.setTimeout(120_000);
  const foreign = new RegExp(`^/(?:en|ar)(?:${PAGES.map(([folder]) => folder).join("|")})$|^/de(?:${PAGES.map(([, names]) => names.en).join("|")})$`);
  for (const locale of LOCALES) {
    for (const path of ["", ...PAGES.map(([folder]) => folder), "/changelog", "/signup", "/login", "/portfolio", "/templates"]) {
      await page.goto(`/${locale}${sitePath(locale, path)}`);
      const links = await page.locator("a[href]").evaluateAll((all) => all.map((link) => new URL((link as HTMLAnchorElement).href)).filter((url) => url.origin === location.origin).map((url) => url.pathname));
      expect(links.filter((link) => foreign.test(link)), `/${locale}${path}`).toEqual([]);
    }
  }
});

test("the footer opens a page without a reload, and the language switch keeps the page", async ({ page }) => {
  await page.goto("/en");
  await page.evaluate(() => {
    (window as unknown as { __same: boolean }).__same = true;
  });
  await page.getByRole("contentinfo").getByRole("link", { name: en.marketing.footer.features, exact: true }).click();
  await page.waitForURL("**/en/features");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en.sitePages.features.title);
  expect(await page.evaluate(() => (window as unknown as { __same?: boolean }).__same)).toBe(true);
  // Desktop: the header's switch; phone: the menu's.
  for (const [code, to] of [["de", "/de/funktionen"], ["ar", "/ar/features"]] as const) {
    await page.goto("/en/features");
    await expect(page.locator(`a[hreflang="${code}"][href="${to}"]`).first()).toBeAttached();
  }
});
