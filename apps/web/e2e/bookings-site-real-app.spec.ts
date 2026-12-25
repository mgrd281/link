import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { EXAMPLE_FLOW_SLUGS } from "../src/features/bookings/examples";
import { sitePath } from "../src/i18n/pathnames";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { bookingsOn } from "./bookings";
import { expect, realEnabled, test } from "./real";

/**
 * The website's booking lines (ADR 0110 §16; plan B8 item 4, SA-7) in a build with real accounts: with bookings live each
 * is there, with the flag off none of them is, on the home page's prices, /funktionen, /hilfe and the gallery. The same
 * spec runs in both CI jobs (real-e2e without the flag, real-e2e-bookings with it); a demo build never has the lines
 * (e2e/site-pages-app.spec.ts counts its fourteen help articles). It writes nothing.
 */
const MESSAGES = { de, en, ar } as const;
const LOCALES = ["de", "en", "ar"] as const;
type Locale = (typeof LOCALES)[number];
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** Without the reminders' article: it follows LINKYO_BOOKING_REMINDERS, which no run of this spec has while building. */
const ARTICLES = ["buchungen-einrichten", "buchungszeiten", "zeitzonen", "termin-buchen", "buchungen-aendern", "kalender", "buchungsdaten"] as const;

const plain = (text: string) => text.replace(/<\/?bdi>/g, "");
const group = (locale: Locale) => MESSAGES[locale].sitePages.features.groups.bookings;
/** What only a booking line says, as the pages show it. */
const words = (locale: Locale) => [
  MESSAGES[locale].marketing.pricing.free.lines.bookings,
  MESSAGES[locale].marketing.bookings.title,
  group(locale).lead,
  ...group(locale).points,
  ...ARTICLES.map((slug) => MESSAGES[locale].help.articles[slug].summary),
].map(plain);

/** All a page holds as text, folded parts included, without its scripts' data; and that data by itself. */
async function read(page: Page, path: string): Promise<{ text: string; data: string }> {
  await page.goto(path);
  return page.evaluate(() => {
    const body = document.body.cloneNode(true) as HTMLElement;
    for (const element of body.querySelectorAll("script, style, template")) element.remove();
    return { text: body.textContent.replace(/\s+/g, " "), data: [...document.querySelectorAll('script[type="application/ld+json"]')].map((script) => script.textContent).join(" ") };
  });
}
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("the website's booking lines @real", () => {
  test.skip(!realEnabled, "needs the local stack (E2E_SUPABASE=1)");

  for (const locale of LOCALES) {
    test(`${locale}: ${bookingsOn ? "each is there with bookings live" : "none is there with the flag off"} @real`, async ({ page }) => {
      test.setTimeout(120_000);
      const seen = new Map<string, string>();
      for (const path of ["", "/preise", "/funktionen", "/hilfe", "/templates"]) {
        const { text, data } = await read(page, `/${locale}${sitePath(locale, path)}`);
        seen.set(path, text);
        // Search engines are told nothing of it, on or off (features/marketing/structured-data.ts).
        for (const word of words(locale)) expect(data, `${path} JSON-LD`).not.toContain(word);
        expect(await sideways(page), path).toBeLessThanOrEqual(0);
      }
      const everywhere = [...seen.values()].join(" ");
      for (const word of words(locale)) expect(everywhere.includes(word), word).toBe(bookingsOn);

      const chip = page.locator("#gallery").getByRole("button", { name: new RegExp(`^${MESSAGES[locale].booking.block.name}\\s*\\d+$`) });
      await expect(chip).toHaveCount(bookingsOn ? 1 : 0);
      await page.goto(`/${locale}${sitePath(locale, "/hilfe")}`);
      await expect(page.getByRole("heading", { level: 2, name: MESSAGES[locale].sitePages.help.groups.bookings, exact: true })).toHaveCount(bookingsOn ? 1 : 0);
      for (const slug of [...ARTICLES, "erinnerungen"]) await expect(page.locator(`[data-help-article="${slug}"]`), slug).toHaveCount(bookingsOn && slug !== "erinnerungen" ? 1 : 0);
      // "Meine Daten exportieren" holds the bookings too, and says so while there are any (§17).
      await expect(page.locator("#konto-loeschen").getByText(plain(MESSAGES[locale].help.articles["konto-loeschen"].bookings))).toHaveCount(bookingsOn ? 1 : 0);
      await page.goto(`/${locale}${sitePath(locale, "/funktionen")}`);
      await expect(page.locator('#terminbuchung, a[href="#terminbuchung"]')).toHaveCount(bookingsOn ? 2 : 0);
      // The home page's section opens the real flow of an example; /preise has the line as a row for both plans.
      await page.goto(`/${locale}`);
      await expect(page.locator("#bookings")).toHaveCount(bookingsOn ? 1 : 0);
      if (bookingsOn) await expect(page.locator('#bookings a[href$="/termin"]')).toHaveAttribute("href", `/${locale}/p/${locale === "de" ? "sarah-neumann" : "coach-yara"}/termin`);
      await page.goto(`/${locale}${sitePath(locale, "/preise")}`);
      await expect(page.locator('[data-row="bookings"]')).toHaveCount(bookingsOn ? 1 : 0);
    });
  }

  test("the sitemap names no booking address @real", async ({ request }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("/de/hilfe");
    expect(sitemap).not.toMatch(/\/termin|\/b\//);
  });

  test("an address that asks for the gallery's category without bookings opens the whole gallery @real", async ({ page }) => {
    test.skip(bookingsOn, "bookings are on");
    await page.goto("/de/templates?category=bookings#gallery");
    await expect(page.locator("#gallery").getByRole("button", { name: new RegExp(`^${de.examples.all}`) })).toHaveAttribute("aria-pressed", "true");
  });

  test.describe("with bookings live", () => {
    test.skip(!bookingsOn, "the build has no bookings flag (NEXT_PUBLIC_BOOKINGS)");

    test("/funktionen leads to the examples that can be booked @real", async ({ page }) => {
      await page.goto("/de/funktionen#terminbuchung");
      const section = page.locator("#terminbuchung");
      await expect(section).toBeInViewport();
      await section.getByRole("link", { name: group("de").action }).click();
      await page.waitForURL("**/de/templates?category=bookings#gallery");
      const chip = page.locator("#gallery").getByRole("button", { name: new RegExp(`^${de.booking.block.name}`) });
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      await expect(chip).toContainText(String(EXAMPLE_FLOW_SLUGS.length));
      const cards = page.locator("#gallery ul").first().getByRole("button");
      await expect(cards).toHaveCount(EXAMPLE_FLOW_SLUGS.length);
      await expect(cards.filter({ hasText: "Sarah Neumann" })).toHaveCount(1);
      // A lawyer's page keeps the link of its own tool and is not among them (ADR 0142).
      await expect(cards.filter({ hasText: "Moritz Albrecht" })).toHaveCount(0);
    });

    test("the help search finds the booking articles by their words, in three languages @real", async ({ page }) => {
      const asked = { de: ["Bundesland", "buchungszeiten"], en: ["daylight", "zeitzonen"], ar: ["عدم الحضور", "buchungen-aendern"] } as const;
      for (const locale of LOCALES) {
        await page.goto(`/${locale}${sitePath(locale, "/hilfe")}`);
        await page.getByRole("searchbox", { name: MESSAGES[locale].help.search.label }).fill(asked[locale][0]);
        await expect(page.locator("[data-help-article]"), locale).toHaveCount(1);
        await expect(page.locator("[data-help-article]"), locale).toHaveAttribute("data-help-article", asked[locale][1]);
      }
    });

    test("the pages with the lines are accessible, in light and dark, left to right and mirrored, at 320 px too @real", async ({ page }) => {
      test.setTimeout(180_000);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        for (const path of ["/de", "/ar", "/de/funktionen", "/ar/features", "/de/hilfe#termin-buchen", "/ar/help#termin-buchen", "/ar/templates?category=bookings"]) {
          await page.goto(path);
          await page.waitForLoadState("load");
          const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
          expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(" ") ?? ""}`), `${path} (${scheme})`).toEqual([]);
        }
      }
      await page.setViewportSize({ width: 320, height: 720 });
      for (const path of ["/de", "/ar", "/de/preise", "/ar/pricing", "/de/funktionen", "/ar/features", "/de/hilfe#buchungen-einrichten", "/ar/help#buchungen-einrichten"]) {
        await page.goto(path);
        expect(await sideways(page), path).toBeLessThanOrEqual(0);
      }
    });
  });
});
