import type { Page, Request } from "@playwright/test";
import { expect, test } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { bookingsOn } from "./bookings";
import { axe } from "./matrix";

/**
 * The example flows (ADR 0110 §16; plan B4 item 3 and its acceptance lines): `/<locale>/p/<slug>/termin` for the four
 * example pages with a booking link. From the example page to its last screen in at most three steps; a "Beispiel"
 * banner on every step; step 3 filled with example data and the button "Beispiel-Buchung ansehen"; the last screen
 * says nothing was booked. Nothing reaches the booking routes, no POST leaves the browser with JavaScript (without it,
 * only the example's own address answers the form), no cookie, no storage, no other host. In de, en and ar, at 320,
 * 360×640 (and with the keyboard open), 390, 768, 1024 and 1440 px; focus never under the step-2 bar; the chevrons
 * mirror once in Arabic. With bookings off (SA-7) the flows and their slots are "not found" and the example pages keep
 * their outside links, with no booking action and no booking block.
 *
 * Needs no database: an example reads nothing and stores nothing (features/bookings/examples.ts).
 */

const WORDS = { de, en, ar } as const;
type Lang = keyof typeof WORDS;

/** The four examples in their own language (examples exist in one). */
const EXAMPLES = [
  { slug: "moritz-albrecht", own: "de" },
  { slug: "coach-yara", own: "en" },
  { slug: "mira-sol", own: "en" },
  { slug: "sarah-neumann", own: "de" },
] as const satisfies readonly { slug: string; own: Lang }[];

/** Each example's own booking link before bookings, under https://example.com/<slug>/ (features/examples/catalog-*.ts). */
const OUTSIDE: Record<(typeof EXAMPLES)[number]["slug"], string> = {
  "moritz-albrecht": "termin",
  "coach-yara": "coaching",
  "mira-sol": "book",
  "sarah-neumann": "termin",
};

const flowPath = (slug: string, lang: Lang) => `/${lang}/p/${slug}/termin`;

const title = (page: Page) => page.locator("#flow-title");
const banner = (page: Page) => page.locator("[data-booking-example]");
const times = (page: Page) => page.locator("[data-booking-times] label");
const bar = (page: Page) => page.locator("[data-booking-bar]");
const details = (page: Page) => page.locator("form#booking-details");
const submitDetails = (page: Page) => details(page).locator("button[type=submit]:not([name])");
const success = (page: Page) => page.locator("[data-booking-success]");

/** Waits until React has hydrated the element (it carries React's fiber): before that, a click is the browser's alone. */
async function hydrated(page: Page, selector = "[data-booking-times]"): Promise<void> {
  await page.waitForFunction((which) => {
    const element = document.querySelector(which);
    return element !== null && Object.keys(element).some((key) => key.startsWith("__reactFiber"));
  }, selector);
}

interface Watch {
  requests: Request[];
  foreign: string[];
  writes: string[];
}

/** Every request, the ones to another host, and every cookie or storage write the page tries. */
async function watch(page: Page, baseURL: string | undefined): Promise<Watch> {
  const origin = new URL(baseURL ?? "http://localhost:3100").origin;
  const seen: Watch = { requests: [], foreign: [], writes: [] };
  page.on("request", (request) => {
    seen.requests.push(request);
    const url = request.url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin) seen.foreign.push(url);
  });
  await page.exposeFunction("__exampleWrite", (what: string) => {
    seen.writes.push(what);
  });
  await page.addInitScript(() => {
    const write = (what: string) => {
      void (window as unknown as { __exampleWrite: (what: string) => Promise<void> }).__exampleWrite(what);
    };
    const setItem = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")?.value as (this: Storage, key: string, value: string) => void;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      write(`storage ${key}`);
      setItem.call(this, key, value);
    };
    const cookie = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
    Object.defineProperty(Document.prototype, "cookie", {
      configurable: true,
      get(this: Document) {
        return cookie?.get?.call(this) as string;
      },
      set(this: Document, value: string) {
        write(`cookie ${value.split("=")[0] ?? ""}`);
        cookie?.set?.call(this, value);
      },
    });
  });
  return seen;
}

/** Requests to B3's booking routes, and every request that is not a GET (or a HEAD). */
const bookingCalls = (seen: Watch) => seen.requests.filter((request) => new URL(request.url()).pathname.startsWith("/api/bookings")).map((request) => `${request.method()} ${request.url()}`);
// The development server's own overlay requests (`/__nextjs_*`) are left out: a production build has none.
const nonGets = (seen: Watch) =>
  seen.requests.filter((request) => !["GET", "HEAD"].includes(request.method()) && !new URL(request.url()).pathname.startsWith("/__nextjs")).map((request) => `${request.method()} ${new URL(request.url()).pathname}`);

/** Picks the first service on step 1 (when the flow shows it) and the first free time; answers the screens' titles. */
async function toStep3(page: Page, js: boolean): Promise<string[]> {
  const screens: string[] = [];
  screens.push(await title(page).innerText());
  await expect(banner(page)).toBeVisible();
  const service = page.locator("main a[href*='service=']").first();
  if ((await times(page).count()) === 0) {
    await service.click();
    await expect(times(page).first()).toBeVisible();
    screens.push(await title(page).innerText());
    await expect(banner(page)).toBeVisible();
  }
  if (js) await hydrated(page);
  await times(page).first().click();
  if (js) {
    await expect(bar(page)).toBeVisible();
    await bar(page).getByRole("button").click();
  } else {
    await expect(bar(page)).toHaveCount(0);
    await page.locator("[data-booking-times] button[type=submit]").click();
  }
  await expect(details(page)).toBeVisible();
  screens.push(await title(page).innerText());
  await expect(banner(page)).toBeVisible();
  return screens;
}

/** No digits other than Latin ones (Arabic-Indic and extended Arabic-Indic are not used, ADR 0110 §19). */
async function latinDigitsOnly(page: Page): Promise<void> {
  expect(await page.locator("main").innerText()).not.toMatch(/[\u0660-\u0669\u06F0-\u06F9]/);
}

/** axe once no transition is running (a time's colours change over `duration-micro` when the radio is restored). */
async function axeSettled(page: Page): Promise<string[]> {
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  return await axe(page);
}

/** No sideways scrolling of the document. */
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("example flows with bookings on", () => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
  test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

  for (const { slug, own } of EXAMPLES) {
    test(`${slug}: from the example page to the last screen in at most three steps, the banner on every one, step 3 filled, nothing sent; axe 0`, async ({ page, context, baseURL }) => {
      const words = WORDS[own].booking.example;
      await page.setViewportSize({ width: 390, height: 844 });
      const seen = await watch(page, baseURL);
      await page.goto(`/${own}/p/${slug}`);
      // The page's own booking link leads to its example flow: no derived action beside it, no booking block.
      const link = page.locator(`a[href="${flowPath(slug, own)}"]`).locator("visible=true").first();
      await expect(link).toBeVisible();
      await expect(page.locator(`a[href="https://example.com/${slug}/${OUTSIDE[slug]}"]`)).toHaveCount(0);
      await expect(page.locator('[data-block="booking-action"], [data-block="booking"]')).toHaveCount(0);
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${flowPath(slug, own)}(\\?|$)`));
      await expect(banner(page)).toContainText(words.banner);
      await expect(banner(page)).toContainText(words.bannerBody);
      expect(await axeSettled(page)).toEqual([]);

      const screens = await toStep3(page, true);
      expect(screens.length, `the steps shown: ${screens.join(" → ")}`).toBeLessThanOrEqual(3);
      // Step 3: example data in every field it asks for, the example's own button and its note.
      await expect(page.locator("#field-name")).toHaveValue(words.fill.name);
      await expect(page.locator("#field-email")).toHaveValue(words.fill.email);
      if ((await page.locator("#field-phone").count()) > 0) await expect(page.locator("#field-phone")).toHaveValue(words.fill.phone);
      if ((await page.locator("#field-address").count()) > 0) await expect(page.locator("#field-address")).toHaveValue(words.fill.address);
      await expect(submitDetails(page)).toHaveText(words.button);
      await expect(details(page)).toContainText(words.buttonNote);
      await hydrated(page, "form#booking-details");
      expect(await axeSettled(page)).toEqual([]);

      await submitDetails(page).click();
      await expect(page.locator("#success-title")).toHaveText(words.doneTitle);
      await expect(page.locator("#success-title")).toBeFocused();
      await expect(success(page)).toContainText(words.doneNote.replace("{email}", words.fill.email));
      await expect(banner(page)).toBeVisible();
      // An example has no booking number, no calendar file and no correction form.
      expect(await success(page).innerText()).not.toMatch(/LY-[0-9A-Z]{6}/);
      expect(await axeSettled(page)).toEqual([]);

      expect(bookingCalls(seen), "requests to the booking routes").toEqual([]);
      expect(nonGets(seen), "requests other than GET").toEqual([]);
      expect(seen.foreign, "requests to another host").toEqual([]);
      expect(seen.writes, "cookie and storage writes").toEqual([]);
      expect(await context.cookies()).toEqual([]);
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    });
  }

  test("without JavaScript: the same steps, the form answered by the example's own address only, nothing booked", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 }, locale: "de-DE", timezoneId: "Europe/Berlin" });
    try {
      const page = await context.newPage();
      const posts: string[] = [];
      const api: string[] = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (request.method() === "POST") posts.push(url.pathname);
        if (url.pathname.startsWith("/api/bookings")) api.push(`${request.method()} ${url.pathname}`);
      });
      await page.goto("/de/p/moritz-albrecht");
      await page.locator(`a[href="${flowPath("moritz-albrecht", "de")}"]`).locator("visible=true").first().click();
      const screens = await toStep3(page, false);
      expect(screens.length).toBeLessThanOrEqual(3);
      await expect(page.locator("#field-name")).toHaveValue(de.booking.example.fill.name);
      await expect(submitDetails(page)).toHaveText("Beispiel-Buchung ansehen");
      await submitDetails(page).click();
      await expect(page.locator("#success-title")).toHaveText(de.booking.example.doneTitle);
      await expect(success(page)).toContainText("Beispiel: Es wurde nichts gebucht");
      await expect(banner(page)).toBeVisible();
      expect(api).toEqual([]);
      expect(posts.length, "the form's one POST").toBeGreaterThan(0);
      expect(new Set(posts), "a POST only to the example's own address").toEqual(new Set([flowPath("moritz-albrecht", "de")]));
      expect(await context.cookies()).toEqual([]);
    } finally {
      await context.close();
    }
  });

  for (const lang of ["de", "en", "ar"] as const) {
    test(`${lang}: lang and dir follow the address, Latin digits, axe 0 on steps 2 and 3`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(flowPath("moritz-albrecht", lang));
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      await expect(banner(page)).toContainText(WORDS[lang].booking.example.banner);
      await toStep3(page, true);
      await expect(submitDetails(page)).toHaveText(WORDS[lang].booking.example.button);
      await latinDigitsOnly(page);
      expect(await axeSettled(page)).toEqual([]);
      await page.goBack();
      await expect(times(page).first()).toBeVisible();
      await latinDigitsOnly(page);
      expect(await axeSettled(page)).toEqual([]);
    });
  }

  test("widths 320, 360×640, 390, 768, 1024 and 1440 in de and ar: no sideways scrolling on any step; axe 0", async ({ page }) => {
    const sizes = [
      { width: 320, height: 640 },
      { width: 360, height: 640 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ];
    for (const lang of ["de", "ar"] as const) {
      for (const size of sizes) {
        await page.setViewportSize(size);
        await page.goto(flowPath("moritz-albrecht", lang));
        const where = `${lang} ${String(size.width)}×${String(size.height)}`;
        expect(await fits(page), `${where}, step 1`).toBe(true);
        await toStep3(page, true);
        expect(await fits(page), `${where}, step 3`).toBe(true);
        expect(await axeSettled(page), where).toEqual([]);
        await page.goBack();
        await expect(times(page).first()).toBeVisible();
        expect(await fits(page), `${where}, step 2`).toBe(true);
        expect(await axeSettled(page), where).toEqual([]);
      }
    }
  });

  test("360×640 with the keyboard open (360×350 left): every field of step 3 and its button come into view when focused", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(flowPath("sarah-neumann", "de"));
    await toStep3(page, true);
    await hydrated(page, "form#booking-details");
    // An on-screen keyboard takes the lower half of the window: what is left is 350 px high.
    await page.setViewportSize({ width: 360, height: 350 });
    await page.locator("#field-name").focus();
    const seen: string[] = [];
    const hidden: string[] = [];
    for (let press = 0; press < 12; press += 1) {
      const state = await page.evaluate(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || !active.closest("form#booking-details")) return null;
        const box = active.getBoundingClientRect();
        // A field's first line (where the caret is) stays in view; a one-line field and the button stay in view whole.
        const whole = !(active instanceof HTMLTextAreaElement);
        const inView = box.height > 0 && box.top >= 0 && (whole ? box.bottom <= window.innerHeight : box.top + 24 <= window.innerHeight);
        return { name: active.id || active.textContent.trim().slice(0, 30), inView, submit: active.matches("button[type=submit]:not([name])") };
      });
      if (!state) break;
      seen.push(state.name);
      if (!state.inView) hidden.push(state.name);
      if (state.submit) break;
      await page.keyboard.press("Tab");
    }
    expect(seen).toContain("field-name");
    expect(seen).toContain("field-email");
    expect(hidden, `out of view with the keyboard open: ${hidden.join(", ")}`).toEqual([]);
    expect(await fits(page)).toBe(true);
  });

  test("focus is never hidden under the step-2 bar (390 px, a safe area)", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
    await page.goto(flowPath("moritz-albrecht", "de"));
    if ((await times(page).count()) === 0) await page.locator("main a[href*='service=']").first().click();
    await hydrated(page);
    await times(page).first().click();
    await expect(bar(page)).toBeVisible();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      (document.activeElement as HTMLElement | null)?.blur();
    });
    await page.mouse.click(1, 1);
    const hidden: string[] = [];
    let reached = 0;
    for (let press = 0; press < 80; press += 1) {
      await page.keyboard.press("Tab");
      const step = await page.evaluate(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || active === document.body) return null;
        const barElement = document.querySelector("[data-booking-bar]");
        if (!barElement || barElement.contains(active)) return { name: active.tagName, covered: 0 };
        const barBox = barElement.getBoundingClientRect();
        const target = active.closest("label") ?? active;
        const box = target.getBoundingClientRect();
        const overlap = Math.max(0, Math.min(box.bottom, barBox.bottom) - Math.max(box.top, barBox.top));
        return { name: `${target.tagName.toLowerCase()} "${(active.getAttribute("aria-label") ?? target.textContent).trim().slice(0, 30)}"`, covered: box.height > 0 ? overlap / box.height : 0 };
      });
      if (!step) break;
      reached += 1;
      if (step.covered > 0) hidden.push(`${step.name}: ${String(Math.round(step.covered * 100))} % under the bar`);
    }
    expect(reached).toBeGreaterThan(10);
    expect(hidden).toEqual([]);
  });

  test("Arabic: the week's chevrons and the bar's arrow mirror once", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(flowPath("moritz-albrecht", "ar"));
    if ((await times(page).count()) === 0) await page.locator("main a[href*='service=']").first().click();
    await hydrated(page);
    await times(page).first().click();
    await expect(bar(page)).toBeVisible();
    const flips = await page.evaluate(() => {
      const mirrors = (element: Element) => {
        const style = getComputedStyle(element);
        let matrix = new DOMMatrix();
        if (style.scale && style.scale !== "none") {
          const [sx = 1, sy = sx] = style.scale.split(" ").map(Number);
          matrix = matrix.scale(sx, sy);
        }
        if (style.transform && style.transform !== "none") matrix = matrix.multiply(new DOMMatrix(style.transform));
        return matrix.a * matrix.d - matrix.b * matrix.c < 0;
      };
      return [...document.querySelectorAll("[data-booking-strip] svg[data-icon-dir], [data-booking-bar] svg[data-icon-dir]")].map((svg) => {
        let count = 0;
        for (let element: Element | null = svg; element; element = element.parentElement) if (mirrors(element)) count += 1;
        return { dir: svg.getAttribute("data-icon-dir"), count };
      });
    });
    expect(flips.length).toBeGreaterThanOrEqual(2);
    for (const glyph of flips) expect(glyph.count, String(glyph.dir)).toBe(glyph.dir === "fixed" ? 0 : 1);
  });

  test("the example's slots route answers GET only, no-store; any other page has no example flow", async ({ request }) => {
    const page = await request.get(flowPath("moritz-albrecht", "de"));
    expect(page.status()).toBe(200);
    expect(page.headers()["x-robots-tag"] ?? (await page.text())).toMatch(/noindex/);
    expect((await request.get("/de/p/ronja-feldkamp/termin")).status()).toBe(404);
    expect((await request.get("/de/p/elijahbuchan/termin")).status()).toBe(404);
    expect((await request.post(`${flowPath("moritz-albrecht", "de")}/slots`, { data: {} })).status()).toBe(405);
  });
});

test.describe("SA-7: example flows with bookings off", () => {
  test.skip(bookingsOn, "Checks a build without NEXT_PUBLIC_BOOKINGS.");

  for (const { slug, own } of EXAMPLES) {
    test(`${slug}: no example flow, no slots, and the page keeps its outside link with no booking action or block`, async ({ page, request }) => {
      for (const lang of ["de", "en", "ar"] as const) expect((await request.get(flowPath(slug, lang))).status(), `${lang} flow`).toBe(404);
      expect((await request.get(`${flowPath(slug, own)}/slots?option=x&from=2027-01-04&days=7`)).status(), "slots").toBe(404);
      await page.goto(`/${own}/p/${slug}`);
      await expect(page.locator(`a[href="https://example.com/${slug}/${OUTSIDE[slug]}"]`).first()).toBeAttached();
      await expect(page.locator(`a[href$="/p/${slug}/termin"]`)).toHaveCount(0);
      await expect(page.locator('[data-block="booking-action"], [data-block="booking"], [data-booking]')).toHaveCount(0);
    });
  }
});
