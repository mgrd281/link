import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { previewFlow } from "../src/features/bookings/previews";
import { CHILI_BOOKING_URL, chiliServiceUrl } from "../src/features/previews/chili";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { bookingsOn } from "./bookings";
import { axe } from "./matrix";

/**
 * Chili Massage's booking preview (features/bookings/previews.ts): with bookings on, the preview note on his prepared
 * page links to `/<locale>/p/chilimassage/termin`, where his five services with a stated length can be walked through
 * in three steps under a "Vorschau von Linkyo" banner. The third step books nothing: no form, no field, no button that
 * sends, only the chosen treatment's own booking page on yipi.life and the way back. His page's blocks still lead only to his listing, the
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
/** Its own entry on yipi, at the free times: where step 3 hands over once the first option is chosen. */
const HANDOVER = chiliServiceUrl("classic", "studio", 60);
/** Where a link on his page may lead: his listing, a map (with its licence), his phone, his Instagram. */
const HIS = /^(https:\/\/yipi\.life\/|https:\/\/maps\.|https:\/\/www\.google\.com\/maps|https:\/\/www\.openstreetmap\.org\/copyright$|tel:|https:\/\/(www\.)?instagram\.com\/)/u;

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
      await expect(end.locator("[data-booking-outside]")).toHaveAttribute("href", HANDOVER);
      await expect(end.locator("[data-booking-outside]")).toBeVisible();
      await expect(end.locator(`a[href="/${lang}/p/${SLUG}"]`)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scrolling").toBe(true);
      expect(await axeSettled(page)).toEqual([]);

      expect(nonGets, "requests other than GET").toEqual([]);
      expect(foreign, "requests to another host").toEqual([]);
      expect(await context.cookies()).toEqual([]);
      await context.close();
    });
  }

  test("320 px in de, en and ar: every step fits, no step's label runs into the line or the next step's circle", async ({ browser }) => {
    for (const lang of ["de", "en", "ar"] as const) {
      const context = await browser.newContext({ ...PHONE, viewport: { width: 320, height: 700 }, locale: lang, timezoneId: "Europe/Berlin", reducedMotion: "reduce" });
      const page = await context.newPage();
      /** Each drawn label (a label kept for screen readers only is not drawn) against the line after it and the next circle. */
      const overruns = () =>
        page.evaluate(() => {
          const rtl = document.documentElement.dir === "rtl";
          const items = [...document.querySelectorAll("main ol[aria-label] > li")];
          return items.flatMap((item, index) => {
            const label = item.children[1];
            const words = label?.firstChild;
            if (!label || !words) return [`step ${String(index + 1)}: no label`];
            if (label.getBoundingClientRect().width <= 1) return [];
            const range = document.createRange();
            range.selectNodeContents(words);
            const text = range.getBoundingClientRect();
            const after = [item.children[2], items[index + 1]?.children[0]].filter((element) => element !== undefined);
            return after.flatMap((element) => {
              const box = element.getBoundingClientRect();
              const overlap = rtl ? box.right - text.left : text.right - box.left;
              return overlap > 0.5 ? [`step ${String(index + 1)} "${words.textContent ?? ""}": ${String(Math.round(overlap))} px`] : [];
            });
          });
        });
      await page.goto(flowPath(lang));
      expect(await overruns(), `${lang} step 1: labels over the line or the next circle`).toEqual([]);
      await page.locator(`main a[href*="service="]`).first().click();
      await hydrated(page, "[data-booking-times]");
      expect(await overruns(), `${lang} step 2: labels over the line or the next circle`).toEqual([]);
      await page.locator("[data-booking-times] label").first().click();
      await page.locator("[data-booking-bar]").getByRole("button").click();
      await expect(page.locator("[data-booking-preview-end]")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${lang}: no sideways scrolling`).toBe(true);
      expect(await overruns(), `${lang} step 3: labels over the line or the next circle`).toEqual([]);
      // Every step's name is still read out, the third one the business's own site on every step (TRUTH-5).
      await expect(page.locator("main ol[aria-label] > li"), lang).toHaveCount(3);
      await expect(page.locator("main ol[aria-label] > li").last(), lang).toContainText(WORDS[lang].booking.preview.step3.replace("{site}", "yipi"));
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

/** The sizes the walk is read at: the narrowest phone, a common one, and a computer. */
const WALK_SIZES = [
  { width: 320, height: 700 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;
/** Words that would claim to know his calendar: a time "free", a day "booked out". */
const CALENDAR_CLAIMS = /\bfrei|ausgebucht|\bfree\b|fully booked|متاح|محجوز/iu;
/** Words that would say he is closed on a day (the preview knows only the hours his listing gives), or state a notice rule he never gave. */
const CLOSED_CLAIMS = /geschlossen|\bclosed\b|مغلق|zu kurzfristig|too soon|لم يعد ممكنًا/iu;
/** A page's words and the names of its parts (aria-label, as a screen reader announces a day), as one text. */
const announced = (page: Page) =>
  page.locator("main").evaluate((main) => [main.textContent, ...[...main.querySelectorAll("[aria-label]")].map((element) => element.getAttribute("aria-label") ?? "")].join(" "));
/** Arabic-Indic and Persian digits: the flow writes Latin digits in every language. */
const NATIVE_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/u;
/** Text as read: without no-break spaces, direction marks and isolates. */
const plain = (text: string) => text.replaceAll("\u00A0", " ").replace(/[\u200E\u200F\u2066-\u2069]/gu, "").replace(/\s+/gu, " ");

/** The next such weekday at least two days ahead (inside the preview's 60 days, past its two hours' notice), in Hamburg. */
function nextDay(weekday: "Sat" | "Sun"): string {
  const day = new Date(Date.now() + 2 * 86_400_000);
  for (let step = 0; step < 7; step += 1) {
    const at = new Date(day.getTime() + step * 86_400_000);
    if (new Intl.DateTimeFormat("en", { timeZone: "Europe/Berlin", weekday: "short" }).format(at) === weekday) return new Intl.DateTimeFormat("sv", { timeZone: "Europe/Berlin" }).format(at);
  }
  throw new Error(`no ${weekday}`);
}

/** What the steps must say and must not, from the flow's own data in each language. */
function expected(lang: Lang) {
  const flow = previewFlow(SLUG, lang, "Chili Massage", null);
  if (!flow) throw new Error(`no preview flow in ${lang}`);
  const services = (flow.offer as { services: { title: string }[] }).services;
  return { services: services.map((service) => service.title), unstated: flow.unstated };
}

/** Everything the walk sent and kept: requests other than GET, to the booking API or another host, and Set-Cookie. */
function watch(page: Page, origin: string) {
  const seen = { nonGets: [] as string[], api: [] as string[], foreign: [] as string[], setCookies: [] as string[] };
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!/^https?:$/u.test(url.protocol)) return;
    if (!["GET", "HEAD"].includes(request.method())) seen.nonGets.push(`${request.method()} ${url.pathname}`);
    if (url.pathname.startsWith("/api/bookings")) seen.api.push(url.pathname);
    if (url.origin !== origin) seen.foreign.push(request.url());
  });
  page.on("response", async (response) => {
    const header = await response.headerValue("set-cookie").catch(() => null);
    if (header) seen.setCookies.push(new URL(response.url()).pathname);
  });
  return seen;
}

test.describe("Chili Massage's booking preview, the walk at 320, 390 and 1440 px in de, en and ar", () => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");

  for (const lang of ["de", "en", "ar"] as const) {
    for (const size of WALK_SIZES) {
      const at = `${lang} ${String(size.width)}`;
      test(`${at}: his page's links stay his, the banner on every step, five services and the unstated note, no time on his free Sunday, possible times on a Saturday, an end without a form; nothing sent or kept; axe 0`, async ({ browser, baseURL }, testInfo) => {
        const touch = size.width < 1024 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {};
        const context = await browser.newContext({ viewport: size, ...touch, locale: lang, timezoneId: "Europe/Berlin", reducedMotion: "reduce" });
        const page = await context.newPage();
        const origin = new URL(baseURL ?? "http://localhost:3100").origin;
        const seen = watch(page, origin);
        const words = WORDS[lang].booking.preview;
        const want = expected(lang);
        const shot = async (step: string) => {
          if (size.width !== 390 || lang === "en") return;
          const file = testInfo.outputPath(`booking-${lang}-390-${step}.png`);
          await page.screenshot({ path: file, fullPage: true });
          await testInfo.attach(`${at} ${step}`, { path: file, contentType: "image/png" });
        };
        const sideways = async (where: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${at} ${where}: sideways`).toBeLessThanOrEqual(0);
        const rtl = async (where: string) => {
          await expect(page.locator("html"), `${at} ${where}`).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
          const main = plain((await page.locator("main").textContent()) ?? "");
          expect(main, `${at} ${where}: Latin digits`).not.toMatch(NATIVE_DIGITS);
          // Directional glyphs (chevrons, arrows) point the reading way: mirrored in Arabic, as drawn elsewhere.
          const glyphs = await page.locator('main [data-icon-dir="mirror"]').evaluateAll((icons) => icons.filter((icon) => icon.getClientRects().length > 0).map((icon) => getComputedStyle(icon).scale));
          for (const scale of glyphs) {
            if (lang === "ar") expect(scale, `${at} ${where}: a mirrored glyph`).toMatch(/^-1\b/u);
            else expect(scale, `${at} ${where}: a glyph as drawn`).not.toMatch(/^-1\b/u);
          }
          return glyphs.length;
        };

        // His page: every link of his (hero, bar, blocks) leads to his listing, a map, his phone or Instagram; Linkyo's own
        // chrome (the preview note and badge, the dock, the footer) aside, the preview is linked once, from the note.
        await page.goto(`/${lang}/p/${SLUG}`);
        const hisLinks = await page.locator("a[href]").evaluateAll((links) =>
          links.filter((link) => !link.closest("#preview-info, [data-preview-badge], [data-dock], footer")).map((link) => link.getAttribute("href") ?? "").filter((href) => !href.startsWith("#")),
        );
        expect(hisLinks, at).toContain(CHILI_BOOKING_URL);
        expect(hisLinks.filter((href) => href.startsWith("tel:")).length, `${at}: his phone`).toBeGreaterThan(0);
        expect(hisLinks.length, at).toBeGreaterThanOrEqual(9);
        expect(hisLinks.filter((href) => !HIS.test(href)), `${at}: links on his page that are not his`).toEqual([]);
        expect(await page.locator('a[href*="/termin"]').evaluateAll((links) => links.map((link) => Boolean(link.closest("#preview-info")))), at).toEqual([true]);

        // Step 1: the banner and its yipi link, his five services with a stated length, and the note that names the three
        // prices without one (the 99 € Hot Stone, the Brazilian lymphatic massage, the 99 € lymphatic drainage), never offered here.
        await page.goto(flowPath(lang));
        const banner = page.locator("[data-booking-preview]");
        await expect(banner, at).toContainText(words.banner);
        await expect(banner.locator(`a[href="${CHILI_BOOKING_URL}"]`), at).toBeVisible();
        await expect(page.locator('main a[href*="service="]'), at).toHaveCount(5);
        const step1 = plain((await page.locator("main").textContent()) ?? "");
        expect(want.services, at).toHaveLength(5);
        for (const title of want.services) expect(step1, `${at}: card ${title}`).toContain(plain(title));
        expect(want.unstated.map((item) => item.prices.find((price) => price.place === "studio")?.cents), at).toEqual([9900, 9900, 9900]);
        for (const item of want.unstated) expect(step1, `${at}: unstated ${item.title}`).toContain(`${plain(item.title)} (`);
        expect(step1.match(/99 ?€|€ ?99/gu)?.length ?? 0, `${at}: the three 99 € prices`).toBeGreaterThanOrEqual(3);
        await sideways("step 1");
        await rtl("step 1");
        expect(await axeSettled(page), `${at} step 1`).toEqual([]);
        await shot("step-1");

        // Step 2: his listing has no hours on a Sunday, so that day gives no time and is never called closed; a Saturday
        // gives times; no word claims a time is free or a day booked out.
        await page.locator('main a[href*="service="]').first().click();
        await expect(page.locator("[data-booking-times]"), at).toBeVisible();
        const url = new URL(page.url());
        const sunday = nextDay("Sun");
        const slots = await page.request.get(`${flowPath(lang)}/slots?option=${OPTION}&from=${sunday}&days=1`);
        expect(slots.status(), at).toBe(200);
        expect(JSON.stringify(await slots.json()), `${at}: no time on Sunday ${sunday}`).not.toMatch(/"start":/u);
        url.searchParams.set("day", sunday);
        await page.goto(`${url.pathname}${url.search}`);
        expect(plain(await announced(page)), `${at}: Sunday called closed`).not.toMatch(CLOSED_CLAIMS);
        const saturday = nextDay("Sat");
        url.searchParams.set("day", saturday);
        await page.goto(`${url.pathname}${url.search}`);
        await hydrated(page, "[data-booking-times]");
        await expect(page.locator('[data-booking-times] input[name="day"]'), at).toHaveValue(saturday);
        await expect(page.locator("[data-booking-times] label").first(), `${at}: times on Saturday ${saturday}`).toBeVisible();
        await expect(banner, at).toContainText(words.banner);
        expect(plain((await page.locator("main").textContent()) ?? ""), `${at} step 2`).not.toMatch(CALENDAR_CLAIMS);
        // No day he has hours on is announced as closed, in the strip or the month (TRUTH-1), and the strip draws no day
        // already over: it starts at today or later.
        expect(plain(await announced(page)), `${at} step 2: a day called closed`).not.toMatch(CLOSED_CLAIMS);
        const today = new Intl.DateTimeFormat("sv", { timeZone: "Europe/Berlin" }).format(new Date());
        const drawn = await page.locator("[data-booking-strip] a[data-day]").evaluateAll((links) => links.map((link) => link.getAttribute("data-day") ?? ""));
        expect(drawn.filter((day) => day < today), `${at}: days already over in the strip`).toEqual([]);
        await sideways("step 2");
        await rtl("step 2");
        expect(await axeSettled(page), `${at} step 2`).toEqual([]);
        await shot("step-2");

        // Step 3: no form, no field, nothing that sends; no payment or cancellation line; the way on is the treatment's own yipi page.
        await page.locator("[data-booking-times] label").first().click();
        await page.locator("[data-booking-bar]").getByRole("button").click();
        const end = page.locator("[data-booking-preview-end]");
        await expect(end, at).toBeVisible();
        await expect(banner, at).toContainText(words.banner);
        await expect(page.locator("main form, main input, main textarea, main select, main button[type=submit], main [type=submit]"), at).toHaveCount(0);
        const step3 = plain((await page.locator("main").textContent()) ?? "");
        // (Step 3 may say that yipi shows whether the time is free: that sends the reader to his calendar, claims nothing.)
        for (const absent of ["Bezahlt wird", "Absagen"]) expect(step3, `${at} step 3`).not.toContain(absent);
        await expect(end.locator("[data-booking-outside]"), at).toHaveAttribute("href", HANDOVER);
        await expect(end.locator("[data-booking-outside]"), at).toBeVisible();
        await sideways("step 3");
        expect(await rtl("step 3"), `${at}: step 3's glyphs`).toBeGreaterThan(0);
        expect(await axeSettled(page), `${at} step 3`).toEqual([]);
        await shot("step-3");

        // Nothing sent, nothing kept.
        expect(seen.nonGets, `${at}: requests other than GET`).toEqual([]);
        expect(seen.api, `${at}: the booking API`).toEqual([]);
        expect(seen.foreign, `${at}: other hosts`).toEqual([]);
        expect(seen.setCookies, `${at}: Set-Cookie`).toEqual([]);
        expect(await context.cookies(), at).toEqual([]);
        expect(await page.evaluate(() => ({ cookie: document.cookie, local: window.localStorage.length, session: window.sessionStorage.length })), at).toEqual({ cookie: "", local: 0, session: 0 });
        await context.close();
      });
    }

    test(`${lang} without JavaScript: the same three steps by links and a GET form, nothing sent or kept, the end without a form`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ ...PHONE, javaScriptEnabled: false, locale: lang, timezoneId: "Europe/Berlin" });
      const page = await context.newPage();
      const seen = watch(page, new URL(baseURL ?? "http://localhost:3100").origin);
      const words = WORDS[lang].booking.preview;
      await page.goto(`/${lang}/p/${SLUG}`);
      const hisLinks = await page.locator("a[href]").evaluateAll((links) =>
        links.filter((link) => !link.closest("#preview-info, [data-preview-badge], [data-dock], footer")).map((link) => link.getAttribute("href") ?? "").filter((href) => !href.startsWith("#")),
      );
      expect(hisLinks, lang).toContain(CHILI_BOOKING_URL);
      expect(hisLinks.filter((href) => !HIS.test(href)), lang).toEqual([]);
      await page.goto(flowPath(lang));
      await expect(page.locator("[data-booking-preview]"), lang).toContainText(words.banner);
      await expect(page.locator('main a[href*="service="]'), lang).toHaveCount(5);
      await page.locator('main a[href*="service="]').first().click();
      await expect(page.locator("[data-booking-times]"), lang).toBeVisible();
      expect(plain((await page.locator("main").textContent()) ?? ""), lang).not.toMatch(CALENDAR_CLAIMS);
      // The form of step 2 is a GET: the chosen time travels in the address, as a link would.
      expect(await page.locator("[data-booking-times]").getAttribute("method"), lang).toBe("get");
      await page.locator("[data-booking-times] label").first().click();
      await page.locator('[data-booking-times] button[type="submit"]').click();
      await expect(page.locator("[data-booking-preview-end]"), lang).toBeVisible();
      await expect(page.locator("[data-booking-preview]"), lang).toContainText(words.banner);
      await expect(page.locator("main form, main input, main textarea, main select, main [type=submit]"), lang).toHaveCount(0);
      await expect(page.locator("[data-booking-preview-end] [data-booking-outside]"), lang).toHaveAttribute("href", HANDOVER);
      expect(seen.nonGets, lang).toEqual([]);
      expect(seen.api, lang).toEqual([]);
      expect(seen.foreign, lang).toEqual([]);
      expect(seen.setCookies, lang).toEqual([]);
      expect(await context.cookies(), lang).toEqual([]);
      await context.close();
    });
  }
});

test.describe("Chili Massage's booking preview with bookings off", () => {
  test.skip(bookingsOn, "Checks a build without NEXT_PUBLIC_BOOKINGS.");

  test("no preview, no slots, and no link to it in the preview note", async ({ page, request }) => {
    for (const lang of ["de", "en", "ar"] as const) expect((await request.get(flowPath(lang))).status(), `${lang} preview`).toBe(404);
    expect((await request.get(`${flowPath("de")}/slots?option=${OPTION}&from=2027-01-04&days=7`)).status(), "slots").toBe(404);
    for (const lang of ["de", "en", "ar"] as const) {
      expect((await request.get(`${flowPath(lang)}/slots?option=${OPTION}&from=2027-01-04&days=7`)).status(), `${lang} slots`).toBe(404);
      await page.goto(`/${lang}/p/${SLUG}`);
      await expect(page.locator("#preview-info"), lang).toBeAttached();
      await expect(page.locator('a[href*="/termin"]'), lang).toHaveCount(0);
    }
  });
});
