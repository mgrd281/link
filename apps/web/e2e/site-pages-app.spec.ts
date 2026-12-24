import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { COMPANY, legalLinksVisible } from "../src/features/legal/company";
import { LEGAL_PROMISES } from "../src/features/marketing/pages/review";
import { sitePath } from "../src/i18n/pathnames";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

/**
 * The website's own pages (Stage 4, WP4.2): Hilfe, Kontakt, Funktionen, Über uns, Changelog and
 * Sicherheit & Datenschutz in German, English and Arabic; their link previews; the help search; and the laptop type of
 * the hero. Runs on the laptop and the phone project. Prices: pricing-app.spec.ts; header, menu, footer: site-frame-app.spec.ts.
 */
const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const PAGES = [
  { key: "help", path: "/hilfe" },
  { key: "contact", path: "/kontakt" },
  { key: "features", path: "/funktionen" },
  { key: "about", path: "/ueber-uns" },
  { key: "changelog", path: "/changelog" },
  { key: "security", path: "/sicherheit" },
  { key: "pricing", path: "/preise" },
] as const;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const site = (locale: Locale) => MESSAGES[locale].sitePages;
const meta = async (page: Page) => ({
  title: await page.title(),
  description: (await page.locator('meta[name="description"]').getAttribute("content")) ?? "",
});

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

for (const locale of LOCALES) {
  test(`/${locale}: the seven site pages answer 200, in their language and direction, each with a title and description of its own`, async ({ page, request }) => {
    test.setTimeout(120_000);
    const seen = new Map<string, string>();
    for (const { key, path } of PAGES) {
      const response = await page.goto(`/${locale}${sitePath(locale, path)}`);
      expect(response?.status(), path).toBe(200);
      // The address the site links to is the page's own: no redirect on the way.
      expect(response?.request().redirectedFrom(), path).toBeNull();
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(site(locale)[key].title);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/${locale}${sitePath(locale, path)}$`));
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", key === "security" ? "noindex, follow" : "index, follow");
      // Nothing wider than the screen.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
      const { title, description } = await meta(page);
      expect(title).toBe(site(locale)[key].meta.title);
      expect(description.length, path).toBeGreaterThan(60);
      for (const [other, text] of seen) {
        expect(text, `${path} and ${other} share a description`).not.toBe(description);
      }
      seen.set(path, description);
      seen.set(`${path} (title)`, title);
      // Its own link preview: a PNG under 300 KB.
      const image = await page.locator('meta[property="og:image"]').getAttribute("content");
      expect(image).toContain(`/${locale}${path}/opengraph-image`);
      const card = await request.get(new URL(image ?? "").pathname);
      expect(card.status()).toBe(200);
      expect(card.headers()["content-type"]).toBe("image/png");
      expect((await card.body()).byteLength, `${path} preview`).toBeLessThan(300 * 1024);
    }
  });
}

/**
 * The page's own width says nothing about a part that is cut: the sections clip what runs over. So every heading, link and
 * button is measured, except inside a row that scrolls and in the hero's tilted pages.
 */
for (const locale of LOCALES) {
  test(`/${locale}: at 320 px no heading, link or button of the website runs out of the window`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 568 });
    for (const path of ["", ...PAGES.map((entry) => entry.path), "/templates", "/portfolio"]) {
      await page.goto(`/${locale}${sitePath(locale, path)}`);
      await page.evaluate(() => document.fonts.ready);
      const cut = await page.locator("header, main, footer").locator("h1, h2, h3, a, button").evaluateAll((all) =>
        all
          .filter((element) => element.checkVisibility() && element.closest("[inert], [aria-hidden=true], .sr-only") === null)
          .filter((element) => {
            for (let up = element.parentElement; up; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowX)) return false;
            return true;
          })
          .map((element) => ({ name: element.textContent.trim().slice(0, 40), box: element.getBoundingClientRect() }))
          .filter(({ box }) => box.width > 1 && (box.left < -0.5 || box.right > document.documentElement.clientWidth + 0.5))
          .map(({ name, box }) => `${name} (${String(Math.round(box.left))} to ${String(Math.round(box.right))})`),
      );
      expect(cut, path || "home").toEqual([]);
    }
  });
}

test("at 320 px the contact address stands on one line", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/de/kontakt");
  await page.evaluate(() => document.fonts.ready);
  const address = page.locator("[data-contact-email] bdi");
  await expect(address).toHaveText(COMPANY.email);
  const { height, line } = await address.evaluate((element) => ({ height: element.getBoundingClientRect().height, line: Number.parseFloat(getComputedStyle(element).lineHeight) }));
  expect(height).toBeLessThan(line * 1.5);
});

test("every public page's meta description is its own (home, gallery, portfolio, sign-up and the site pages)", async ({ page }) => {
  test.setTimeout(120_000);
  for (const locale of ["de", "ar"] as const) {
    const descriptions = new Map<string, string>();
    for (const path of ["", "/templates", "/portfolio", "/signup", ...PAGES.map((entry) => entry.path)]) {
      await page.goto(`/${locale}${path}`);
      const { description } = await meta(page);
      expect(description, `${locale}${path}`).not.toBe("");
      const twin = descriptions.get(description);
      expect(twin, `${locale}${path} repeats the description of ${locale}${twin ?? ""}`).toBeUndefined();
      descriptions.set(description, path);
    }
    // Sign-up says what sign-up is, not the site's default line.
    expect([...descriptions.entries()].find(([, path]) => path === "/signup")?.[0]).toBe(MESSAGES[locale].sitePages.signup.description);
    expect(descriptions.has(MESSAGES[locale].meta.description)).toBe(false);
  }
});

test("the site pages are accessible in light and dark (axe), with nothing moving", async ({ page }) => {
  test.setTimeout(180_000);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    for (const locale of ["de", "ar"] as const) {
      for (const { path } of PAGES) {
        await page.goto(`/${locale}${path}`);
        await page.waitForLoadState("load");
        const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ") ?? ""}`), `${locale}${path} (${scheme})`).toEqual([]);
      }
    }
  }
});

test.describe("help", () => {
  /** What people type about the prices, and the article says in other words. */
  const ASKED = { de: "Tarif", en: "pricing", ar: "فاتورة" } as const;
  /** A word that only one article's body holds, in each language. */
  const BODY_WORDS = { de: "Prüfwert", en: "prefetches", ar: "قيمة تحقق" } as const;

  for (const locale of LOCALES) {
    test(`/${locale}/hilfe: the search finds an article by a word in its body, and says when nothing matches`, async ({ page }) => {
      await page.goto(`/${locale}${sitePath(locale, "/hilfe")}`);
      const search = page.getByRole("searchbox", { name: MESSAGES[locale].help.search.label });
      const articles = page.locator("[data-help-article]");
      // Sixteen: "Manuell veröffentlichen" (ADR 0098) is listed wherever the build has manual publishing, as the demo does.
      await expect(articles).toHaveCount(16);
      await search.fill(BODY_WORDS[locale]);
      await expect(articles).toHaveCount(1);
      await expect(articles.first()).toHaveAttribute("data-help-article", "statistik");
      // Found in the body: the article is open, so the words are there to read.
      await expect(articles.first()).toHaveAttribute("open", "");
      await expect(articles.first().getByText(BODY_WORDS[locale]).first()).toBeVisible();
      await expect(page.getByRole("status")).not.toBeEmpty();
      // What people type is found too, though the article says it in other words; those words are never on the page.
      await search.fill(ASKED[locale]);
      await expect(page.locator('[data-help-article="kosten"]')).toBeVisible();
      await expect(page.locator('[data-help-article="kosten"]')).not.toContainText(ASKED[locale]);
      // Nothing matches: the empty state names the search and offers a way on.
      await search.fill(locale === "ar" ? "زرافة" : "xylophon");
      await expect(articles).toHaveCount(0);
      const empty = page.locator("[data-help-empty]");
      await expect(empty).toBeVisible();
      await expect(empty.getByRole("link", { name: MESSAGES[locale].help.search.contact })).toHaveAttribute("href", `/${locale}${sitePath(locale, "/kontakt")}`);
      await empty.getByRole("button", { name: MESSAGES[locale].help.search.clear }).click();
      await expect(articles).toHaveCount(16);
      await expect(search).toHaveValue("");
    });
  }

  test("what the home page asks as well stands in one article, with the same words, and inside the iPhone app no price does", async ({ page }) => {
    await page.goto("/de/hilfe#kosten");
    const article = page.locator('[data-help-article="kosten"]');
    await expect(article).toHaveAttribute("open", "");
    await expect(article.getByRole("heading", { level: 4 }).first()).toHaveText(de.marketing.faq.items.free.q);
    await expect(article).toContainText("€");
    // As the app's document-start script marks the page (e2e/app-mode-app.spec.ts): the root may not be there yet.
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (!document.querySelector("html")) return;
        document.documentElement.dataset.app = "ios";
        observer.disconnect();
      }).observe(document, { childList: true });
    });
    await page.goto("/de/hilfe");
    await expect(page.locator('[data-help-article="kosten"]')).toBeHidden();
    await expect(page.locator('[data-help-article="app"]')).toBeHidden();
  });

  // From the first paint on: until the page's script runs, the markup alone hides what only the website shows.
  test("inside the iPhone app the prices never show, not even before the script runs", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL: baseURL ?? "", javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/de/hilfe");
    await expect(page.locator('[data-help-article="kosten"]')).toBeVisible();
    await page.route("**/de/hilfe", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace("<html ", '<html data-app="ios" ') });
    });
    await page.goto("/de/hilfe");
    await expect(page.locator("html")).toHaveAttribute("data-app", "ios");
    for (const slug of ["kosten", "app"]) await expect(page.locator(`[data-help-article="${slug}"]`)).toBeHidden();
    await expect(page.locator('[data-help-article="statistik"]')).toBeVisible();
    // Links from other articles to them are gone as well, and so are the website's bars.
    await expect(page.locator('a[href="#kosten"]:visible, header:visible, footer:visible')).toHaveCount(0);
    await context.close();
  });

  test("an address with an article's slug opens that article", async ({ page }) => {
    await page.goto("/de/hilfe#konto-loeschen");
    const article = page.locator('[data-help-article="konto-loeschen"]');
    await expect(article).toHaveAttribute("open", "");
    await expect(article.getByText(de.help.articles["konto-loeschen"].body[0] ?? "")).toBeVisible();
    await expect(page.locator("details[open]")).toHaveCount(1);
  });
});

test.describe("contact and security", () => {
  test("/kontakt: the e-mail address of the company data as a mailto link, the Impressum, no form and no phone number", async ({ page }) => {
    await page.goto("/de/kontakt");
    await expect(page.locator("[data-contact-email]")).toHaveAttribute("href", `mailto:${COMPANY.email}`);
    await expect(page.locator("main form, main input, main textarea")).toHaveCount(0);
    await expect(page.locator('main a[href^="tel:"]')).toHaveCount(0);
    expect(await page.locator("main").textContent()).not.toContain(COMPANY.phone);
    if (legalLinksVisible) {
      await expect(page.locator("main").getByRole("link", { name: de.sitePages.common.imprint })).toHaveAttribute("href", "/de/impressum");
      await expect(page.locator("main").getByRole("link", { name: de.sitePages.contact.report.action })).toHaveAttribute("href", "/de/melden");
    }
    await expect(page.locator("main").getByRole("link", { name: de.sitePages.contact.help.action })).toHaveAttribute("href", "/de/hilfe");
  });

  for (const locale of LOCALES) {
    test(`/${locale}/sicherheit: every legal promise carries the lawyer's review marker, in German`, async ({ page }) => {
      await page.goto(`/${locale}${sitePath(locale, "/sicherheit")}`);
      const markers = page.locator("[data-review-marker]");
      await expect(markers).toHaveCount(LEGAL_PROMISES.security.length);
      for (const marker of await markers.all()) {
        await expect(marker).toHaveText("[vom Anwalt zu prüfen]");
        await expect(marker).toHaveAttribute("lang", "de");
      }
      // The note under the title says what the marker means.
      await expect(page.locator("[data-review-note]")).toContainText("[vom Anwalt zu prüfen]");
      // The counting is described as ADR 0081 does it: no cookie, a daily key, Do Not Track honoured.
      await expect(page.locator("#statistik")).toContainText("HMAC-SHA-256");
    });
  }
});

test("/changelog: dated entries, newest first", async ({ page }) => {
  await page.goto("/de/changelog");
  const dates = await page.locator("[data-changelog] time").evaluateAll((times) => times.map((time) => time.getAttribute("datetime") ?? ""));
  expect(dates.length).toBeGreaterThan(4);
  expect([...dates].sort().reverse()).toEqual(dates);
  // The newest entry: a dashboard that says one thing at a time (ADR 0135).
  await expect(page.locator("[data-changelog] time").first()).toHaveText("23. Dezember 2026");
});

test("search engines find the site pages in every language, each under its own address; the page under review waits", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const locale of LOCALES) {
    for (const { key, path } of PAGES) {
      const listed = `/${locale}${sitePath(locale, path)}</loc>`;
      // /sicherheit shows the lawyer's marks: out of the search engines until they are gone (`UNDER_REVIEW`, lib/seo.ts).
      if (key === "security") expect(sitemap).not.toContain(listed);
      else expect(sitemap).toContain(listed);
    }
  }
  // The page service only where it can be booked.
  expect(sitemap).not.toContain("/service</loc>");
});

test.describe("laptop type", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.skip(({ isMobile }) => isMobile, "laptop widths, measured once on the laptop project");

  test("the hero's promise is at least 56 px at 1440 and fills the first screen; section titles grow too", async ({ page }) => {
    await page.goto("/de");
    const size = await page.locator("#hero-title").evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    expect(size).toBeGreaterThanOrEqual(56);
    // The hero fills the first screen under the header.
    const hero = await page.locator("#hero-title").evaluate((element) => element.closest("section")?.getBoundingClientRect().height ?? 0);
    expect(hero).toBeGreaterThanOrEqual(900 - 64 - 1);
    expect(await page.locator("#pricing-title").evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(40);
  });

  test("the prices and the help are as wide as the band that ends the page of the prices", async ({ page }) => {
    const sides = (selector: string) =>
      page.locator(selector).first().evaluate((element) => {
        const { left, right } = element.getBoundingClientRect();
        return [Math.round(left), Math.round(right)];
      });
    for (const locale of ["de", "ar"] as const) {
      await page.goto(`/${locale}${sitePath(locale, "/preise")}`);
      const band = await sides("#start > *");
      for (const block of ["[data-plan=free]", "main table"]) expect(await sides(block), `${locale}/preise ${block}`).toEqual(band);
      await page.goto(`/${locale}${sitePath(locale, "/hilfe")}`);
      for (const block of ["[data-help-article]", "section:has(> * > #help-more-title) > *"]) expect(await sides(block), `${locale}/hilfe ${block}`).toEqual(band);
    }
  });

  test("at 1920 the hero uses the wide column, and its sentence keeps a reading measure", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/de");
    const width = await page.locator("#hero-title").evaluate((element) => element.closest("section > div")?.getBoundingClientRect().width ?? 0);
    expect(width).toBeGreaterThan(1500);
    const lead = await page.locator("#hero-title + p").evaluate((element) => element.getBoundingClientRect().width);
    expect(lead).toBeLessThanOrEqual(640);
  });
});
