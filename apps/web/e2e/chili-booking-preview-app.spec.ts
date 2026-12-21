import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { CHILI_BOOKING_URL } from "../src/features/previews/chili";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { bookingsOn } from "./bookings";
import { axe } from "./matrix";

/**
 * Chili Massage's booking preview (features/bookings/previews.ts): with bookings on, the preview note on his prepared
 * page links to `/<locale>/p/chilimassage/termin`, where his four services with a stated length can be walked through
 * in three steps under a "Vorschau von Linkyo" banner. The third step books nothing: no form, no field, no button that
 * sends, only his own booking page on yipi.life and the way back. His page's blocks still lead only to his listing, the
 * map, his phone and Instagram. Nothing leaves for another host and no request other than GET is made. With bookings
 * off the preview and its slots are "not found" and the note has no link to it.
 *
 * Needs no database: the preview reads nothing and stores nothing. Each check opens its own phone context, so the
 * project's device does not matter; the name ends in "-app.spec", so the desktop and the mobile project both run it.
 */

const WORDS = { de, en, ar } as const;
type Lang = keyof typeof WORDS;

const SLUG = "chilimassage";
const flowPath = (lang: Lang) => `/${lang}/p/${SLUG}/termin`;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
/** Classic massage, 60 minutes in the studio: the first option (the ids are the same in every language). */
const OPTION = "9c000000-0000-4000-8000-000000000001";
/** Where a link on his page may lead: his listing, a map, his phone, his Instagram. */
const HIS = /^(https:\/\/yipi\.life\/|https:\/\/maps\.|https:\/\/www\.google\.com\/maps|tel:|https:\/\/(www\.)?instagram\.com\/)/u;

/** Waits until React has hydrated the element (it carries React's fiber): before that, a click is the browser's alone. */
async function hydrated(page: Page, selector: string): Promise<void> {
  await page.waitForFunction((which) => {
    const element = document.querySelector(which);
    return element !== null && Object.keys(element).some((key) => key.startsWith("__reactFiber"));
  }, selector);
}

/** axe once no transition is running. */
async function axeSettled(page: Page): Promise<string[]> {
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  return await axe(page);
}

test.describe("Chili Massage's booking preview with bookings on", () => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");

  for (const lang of ["de", "ar"] as const) {
    test(`${lang}: from the preview note to the end in three steps, the banner on every one, no form at the end, nothing sent; axe 0`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ ...PHONE, locale: lang, timezoneId: "Europe/Berlin", reducedMotion: "reduce" });
      await context.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
      const page = await context.newPage();
      const origin = new URL(baseURL ?? "http://localhost:3100").origin;
      const foreign: string[] = [];
      const nonGets: string[] = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (/^https?:$/u.test(url.protocol) && url.origin !== origin) foreign.push(request.url());
        if (!["GET", "HEAD"].includes(request.method())) nonGets.push(`${request.method()} ${url.pathname}`);
      });

      await page.goto(`/${lang}/p/${SLUG}`);
      await page.locator('[data-preview-badge] button[popovertarget="preview-info"]').click();
      const info = page.locator("#preview-info");
      await expect(info).toBeVisible();
      const entry = info.locator('a[href*="/termin"]');
      await expect(entry).toHaveCount(1);
      await expect(entry).toHaveAttribute("href", flowPath(lang));
      await expect(entry).toHaveText(WORDS[lang].preview.bookingPreview);
      const blockLinks = await page.locator("[data-block] a[href]").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
      expect(blockLinks.length).toBeGreaterThan(0);
      expect(blockLinks.filter((href) => !HIS.test(href)), "links on his page that are not his").toEqual([]);

      const words = WORDS[lang].booking.preview;
      const banner = page.locator("[data-booking-preview]");
      await entry.click();
      await expect(page).toHaveURL(new RegExp(`${flowPath(lang)}$`, "u"));
      await expect(banner).toContainText(words.banner);
      await expect(banner.locator(`a[href="${CHILI_BOOKING_URL}"]`)).toBeVisible();
      expect(await axeSettled(page)).toEqual([]);

      await page.locator(`main a[href*="service="]`).first().click();
      const times = page.locator("[data-booking-times] label");
      await expect(times.first()).toBeVisible();
      await expect(banner).toContainText(words.banner);
      await expect(page.locator("main")).toContainText(words.times);
      expect(await axeSettled(page)).toEqual([]);

      await hydrated(page, "[data-booking-times]");
      await times.first().click();
      await page.locator("[data-booking-bar]").getByRole("button").click();
      const end = page.locator("[data-booking-preview-end]");
      await expect(end).toBeVisible();
      await expect(page.locator("#flow-title")).toHaveText(words.endTitle);
      await expect(banner).toContainText(words.banner);
      await expect(page.locator("main form, main input, main textarea, main select, main [type=submit]")).toHaveCount(0);
      await expect(end.locator(`a[href="${CHILI_BOOKING_URL}"]`)).toBeVisible();
      await expect(end.locator(`a[href="/${lang}/p/${SLUG}"]`)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scrolling").toBe(true);
      expect(await axeSettled(page)).toEqual([]);

      expect(nonGets, "requests other than GET").toEqual([]);
      expect(foreign, "requests to another host").toEqual([]);
      expect(await context.cookies()).toEqual([]);
      await context.close();
    });
  }

  test("320 px in de, en and ar: the end fits, no step's label runs into the next step's circle", async ({ browser }) => {
    for (const lang of ["de", "en", "ar"] as const) {
      const context = await browser.newContext({ ...PHONE, viewport: { width: 320, height: 700 }, locale: lang, timezoneId: "Europe/Berlin", reducedMotion: "reduce" });
      const page = await context.newPage();
      await page.goto(flowPath(lang));
      await page.locator(`main a[href*="service="]`).first().click();
      await hydrated(page, "[data-booking-times]");
      await page.locator("[data-booking-times] label").first().click();
      await page.locator("[data-booking-bar]").getByRole("button").click();
      await expect(page.locator("[data-booking-preview-end]")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${lang}: no sideways scrolling`).toBe(true);
      const overruns = await page.evaluate(() => {
        const rtl = document.documentElement.dir === "rtl";
        const items = [...document.querySelectorAll("[data-booking-preview-end] ol > li")];
        return items.slice(0, -1).flatMap((item, index) => {
          const words = item.children[1]?.firstChild;
          const circle = items[index + 1]?.children[0];
          if (!words || !circle) return [`step ${String(index + 1)}: no label or circle`];
          const range = document.createRange();
          range.selectNodeContents(words);
          const text = range.getBoundingClientRect();
          const next = circle.getBoundingClientRect();
          const overlap = rtl ? next.right - text.left : text.right - next.left;
          return overlap > 0 ? [`step ${String(index + 1)}: ${String(Math.round(overlap))} px`] : [];
        });
      });
      expect(overruns, `${lang}: labels over the next circle`).toEqual([]);
      await context.close();
    }
  });

  test("the preview is noindex in every language, its slots answer GET only", async ({ request }) => {
    for (const lang of ["de", "en", "ar"] as const) {
      const page = await request.get(flowPath(lang));
      expect(page.status(), lang).toBe(200);
      expect(page.headers()["x-robots-tag"] ?? (await page.text())).toMatch(/noindex/u);
    }
    const slots = await request.get(`${flowPath("de")}/slots?option=${OPTION}&from=2027-01-04&days=7`);
    expect(slots.status()).toBe(200);
    expect(slots.headers()["cache-control"]).toMatch(/no-store/u);
    expect((await request.post(`${flowPath("de")}/slots`, { data: {} })).status()).toBe(405);
  });
});

test.describe("Chili Massage's booking preview with bookings off", () => {
  test.skip(bookingsOn, "Checks a build without NEXT_PUBLIC_BOOKINGS.");

  test("no preview, no slots, and no link to it in the preview note", async ({ page, request }) => {
    for (const lang of ["de", "en", "ar"] as const) expect((await request.get(flowPath(lang))).status(), `${lang} preview`).toBe(404);
    expect((await request.get(`${flowPath("de")}/slots?option=${OPTION}&from=2027-01-04&days=7`)).status(), "slots").toBe(404);
    await page.goto(`/de/p/${SLUG}`);
    await expect(page.locator("#preview-info")).toBeAttached();
    await expect(page.locator('a[href$="/termin"]')).toHaveCount(0);
  });
});
