import type { Browser, Locator, Page, Request } from "@playwright/test";
import { expect, test } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { arrowThroughTimes, bookingsOn, chooseWholeDay, inOrder, otherOpenDay } from "./bookings";
import { axe } from "./matrix";

/**
 * The example flows (ADR 0110 §16; plan B4 item 3 and its acceptance lines): `/<locale>/p/<slug>/termin` for three
 * example pages with a booking link. From the example page to its last screen in at most three steps; a "Beispiel"
 * banner on every step; step 3 filled with example data and the button "Beispiel-Buchung ansehen"; the last screen
 * says nothing was booked. Nothing reaches the booking routes, no POST leaves the browser with JavaScript (without it,
 * only the example's own address answers the form), no cookie, no storage, no other host. In de, en and ar, at 320,
 * 360×640 (and with the keyboard open), 390, 768, 1024 and 1440 px; focus never under the step-2 bar; the chevrons
 * mirror once in Arabic. With bookings off (SA-7) the flows and their slots are "not found" and the example pages keep
 * their outside links, with no booking action and no booking block.
 *
 * The review of B4 and B6 added: each step loads its own island and the month grid only on a tap (§19); a time reached
 * by the arrow keys never under the bar; the chosen day across the language switch; rings inside a scrolling row and
 * 44 px targets; a Latin title in its order in Arabic; a visitor in Sydney (`tz=visitor`) and in New York (§6, §8).
 *
 * Needs no database: an example reads nothing and stores nothing (features/bookings/examples.ts).
 */

const WORDS = { de, en, ar } as const;
type Lang = keyof typeof WORDS;

/** The three examples in their own language (examples exist in one). */
const EXAMPLES = [
  { slug: "coach-yara", own: "en", zone: "Europe/London" },
  { slug: "mira-sol", own: "en", zone: "Europe/Lisbon" },
  { slug: "sarah-neumann", own: "de", zone: "Europe/Berlin" },
] as const satisfies readonly { slug: string; own: Lang; zone: string }[];

/** Each example's own booking link before bookings, under https://example.com/<slug>/ (features/examples/catalog-*.ts). */
const OUTSIDE: Record<(typeof EXAMPLES)[number]["slug"], string> = {
  "coach-yara": "coaching",
  "mira-sol": "book",
  "sarah-neumann": "termin",
};

/** A lawyer's example page: its booking button leads to the address of its own tool, in every build (ADR 0142). */
const LAWYER = "moritz-albrecht";
const LAWYER_LINK = `https://example.com/${LAWYER}/termin`;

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

/** Step 2 of an example's first service, the page run (step 1 lists the services first). */
async function toStep2(page: Page, slug: string, lang: Lang): Promise<void> {
  await page.goto(flowPath(slug, lang));
  if ((await times(page).count()) === 0) await page.locator("main a[href*='service=']").first().click();
  await expect(times(page).first()).toBeVisible();
  await hydrated(page);
}

/** A calendar day plus `days`. */
function addDays(day: string, days: number): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

/** Today in Berlin, the zone of Sarah Neumann's example. */
const berlinToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where the first text in `where` that holds `text` is drawn (a Range over just that text), or null. */
const textBox = (where: Locator, text: string) =>
  where.evaluate((element, whole) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(whole) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + whole.length);
      const box = range.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top };
    }
    return null;
  }, text);

/** The woff2 files the page's @font-face rules point at, as absolute addresses. */
const faceFiles = (page: Page) =>
  page.evaluate(() => {
    const files: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of Array.from(rules)) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        for (const match of rule.style.getPropertyValue("src").matchAll(/url\("?([^")]+)"?\)/g)) files.push(new URL(match[1] ?? "", sheet.href ?? location.href).href);
      }
    }
    return [...new Set(files)];
  });

/**
 * CLS of one load of Sarah Neumann's flow in a fresh 1350 x 940 window (Lighthouse's desktop): every shift from the
 * first paint on that no input caused. The control takes the faces' hints out, as before the fix: Next sends each twice,
 * in the response's Link header (which the browser acts on first) and as a `:HL` row of the flight data in the HTML
 * (from which React adds the `<link rel="preload">` while it hydrates).
 */
async function flowCls(browser: Browser, baseURL: string, withPreload: boolean): Promise<number> {
  const context = await browser.newContext({ baseURL, viewport: { width: 1350, height: 940 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, locale: "de-DE", timezoneId: "Europe/Berlin" });
  const page = await context.newPage();
  if (!withPreload) {
    await page.route("**/de/p/sarah-neumann/termin", async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      const face = /lato|playfair/;
      const rows = html.match(/:HL\[\\"[^"\\]*\\"[^\]]*\]\\n/g)?.filter((row) => face.test(row)) ?? [];
      expect(rows, "the control finds the faces' three rows in the flight data").toHaveLength(3);
      const headers = response.headers();
      const entries = (headers.link ?? "").split(/,\s*(?=<)|\n(?=<)/).filter(Boolean);
      expect(entries.filter((entry) => face.test(entry)), "the control finds the faces' three hints in the Link header").toHaveLength(3);
      const { "content-length": _length, "content-encoding": _encoding, "transfer-encoding": _chunked, link: _link, ...kept } = headers;
      const link = entries.filter((entry) => !face.test(entry)).join(", ");
      await route.fulfill({ status: response.status(), headers: { ...kept, ...(link ? { link } : {}) }, body: rows.reduce((text, row) => text.replace(row, ""), html) });
    });
  }
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(flowPath("sarah-neumann", "de"));
  await page.waitForLoadState("load");
  await page.evaluate(() => document.fonts.ready);
  // Two frames after the faces are in, so a shift they cause has been reported.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  await context.close();
  return cls;
}

/** The scripts the page has fetched (run or preloaded), by path, once its network is quiet. */
async function scriptsOf(page: Page): Promise<string[]> {
  await page.waitForLoadState("networkidle");
  const paths = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => new URL(entry.name).pathname));
  return [...new Set(paths.filter((path) => path.endsWith(".js")))].sort();
}

test.describe("example flows with bookings on", () => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
  test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

  for (const { slug, own, zone } of EXAMPLES) {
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
      // An example has no booking number, no calendar file and no correction form. The visitor, in Berlin, gets a second
      // time only where the creator's zone is another one: London's and Lisbon's clocks are an hour behind all year.
      expect(await success(page).innerText()).not.toMatch(/LY-[0-9A-Z]{6}/);
      const mine = success(page).locator("[data-your-time]");
      if (zone === "Europe/Berlin") await expect(mine).toHaveCount(0);
      else {
        const minutes = async (where: Locator) => {
          const [, hours = "", rest = ""] = /(\d{2}):(\d{2})/.exec(await where.innerText()) ?? [];
          return Number(hours) * 60 + Number(rest);
        };
        await expect(mine).toContainText(WORDS[own].booking.flow.success.yourTime.replace(" {time}", ""));
        expect((await minutes(mine)) - (await minutes(success(page).locator("dd:has(+ [data-your-time])")))).toBe(60);
      }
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
      await page.goto("/de/p/sarah-neumann");
      await page.locator(`a[href="${flowPath("sarah-neumann", "de")}"]`).locator("visible=true").first().click();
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
      expect(new Set(posts), "a POST only to the example's own address").toEqual(new Set([flowPath("sarah-neumann", "de")]));
      expect(await context.cookies()).toEqual([]);
    } finally {
      await context.close();
    }
  });

  for (const lang of ["de", "en", "ar"] as const) {
    test(`${lang}: lang and dir follow the address, Latin digits, axe 0 on steps 2 and 3`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(flowPath("sarah-neumann", lang));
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

  test("back on step 2, no time is chosen: a browser ticks by the place in the list, and the list may have changed", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await toStep2(page, "sarah-neumann", "de");
    await chooseWholeDay(page);
    await hydrated(page);
    await times(page).nth(1).click();
    await bar(page).getByRole("button").click();
    await expect(details(page)).toBeVisible();
    await page.goBack();
    await expect(times(page).nth(1)).toBeVisible();
    await hydrated(page);
    await expect(page.locator("[data-booking-times] input[name=start]:checked")).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
    await times(page).first().click();
    await expect(bar(page)).toBeVisible();
  });

  // Widths 320, 360×640, 390, 768, 1024 and 1440 in de and ar, a test each: twelve sizes with two pages and two axe
  // runs each did not fit one test's 60 s while another worker was busy.
  for (const lang of ["de", "ar"] as const) {
    for (const size of [
      { width: 320, height: 640 },
      { width: 360, height: 640 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      const where = `${lang} ${String(size.width)}×${String(size.height)}`;
      test(`${where}: no sideways scrolling on any step; axe 0`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.goto(flowPath("sarah-neumann", lang));
        expect(await fits(page), `${where}, step 1`).toBe(true);
        await toStep3(page, true);
        expect(await fits(page), `${where}, step 3`).toBe(true);
        expect(await axeSettled(page), where).toEqual([]);
        await page.goBack();
        await expect(times(page).first()).toBeVisible();
        expect(await fits(page), `${where}, step 2`).toBe(true);
        expect(await axeSettled(page), where).toEqual([]);
      });
    }
  }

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
    await page.goto(flowPath("sarah-neumann", "de"));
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

  test("each step loads its own island, the same scripts at 390 and 1440 before any tap; from md the month is the server's table until a tap, and a key's Enter keeps its day focused in the grid (§19)", async ({ page }) => {
    const texts = new Map<string, string>();
    /** The scripts among `paths` whose code holds `marker` (an attribute only one step's island draws). */
    const holding = async (paths: string[], marker: string) => {
      const found: string[] = [];
      for (const path of paths) {
        if (!texts.has(path)) texts.set(path, await (await page.request.get(path)).text());
        if (texts.get(path)?.includes(marker)) found.push(path);
      }
      return found;
    };
    const month = page.locator("[data-booking-month]");

    await page.setViewportSize({ width: 1440, height: 900 });
    await toStep2(page, "sarah-neumann", "de");
    const step2 = page.url();
    const wide = await scriptsOf(page);
    await expect(month.locator("table")).toBeVisible();
    await expect(month.getByRole("grid"), "no kit grid before a tap").toHaveCount(0);
    expect(await holding(wide, "data-booking-strip"), "step 2's island").not.toEqual([]);
    expect(await holding(wide, "data-booking-success"), "step 3's island, on step 2").toEqual([]);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(step2);
    await hydrated(page);
    expect(await scriptsOf(page), "the same scripts before any tap at 390 and at 1440").toEqual(wide);

    // Enter on a day of the table: the day is chosen, and the kit grid takes the table's place with that day focused.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(step2);
    await hydrated(page);
    const day = month.locator("table a[data-day]:not([aria-current])").first();
    const picked = (await day.getAttribute("data-day")) ?? "";
    await day.focus();
    await page.keyboard.press("Enter");
    await expect(month.getByRole("grid")).toBeVisible();
    await expect(month.locator(`[role=grid] [data-day="${picked}"]`)).toBeFocused();
    await expect(month.locator("table:not([role=grid])"), "the server's table, replaced").toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`[?&]day=${picked}(&|$)`));
    await expect(times(page).first()).toBeVisible();

    // Step 3 loads its own island and none of step 2's.
    await hydrated(page);
    await times(page).first().click();
    await bar(page).getByRole("button").click();
    await expect(details(page)).toBeVisible();
    const third = await scriptsOf(page);
    expect(await holding(third, "data-booking-success"), "step 3's island").not.toEqual([]);
    expect(await holding(third, "data-booking-strip"), "step 2's island, on step 3").toEqual([]);
  });

  // Forced mutation (checked when written): with flow.css's `scroll-padding-bottom` set to 0 both walks fail.
  for (const { slug, width, height } of [
    { slug: "sarah-neumann", width: 360, height: 640 },
    { slug: "mira-sol", width: 390, height: 844 },
  ]) {
    test(`${slug} at ${String(width)}×${String(height)}: the arrow keys through a day's times never leave the focused time under the bar (a safe area)`, async ({ page, context }) => {
      await page.setViewportSize({ width, height });
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
      await toStep2(page, slug, "de");
      // A whole day: today's times end at the clock, and an afternoon's few fit the window.
      await chooseWholeDay(page);
      await hydrated(page);
      await times(page).first().click();
      await expect(bar(page)).toBeVisible();
      const walk = await arrowThroughTimes(page);
      expect(walk.below, "the day is longer than the window: the walk has to scroll").toBe(true);
      expect(walk.reached).toBe((await times(page).count()) - 1);
      expect(walk.hidden).toEqual([]);
    });
  }

  test("a day picked in the strip stays across the language switch (DG1)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await toStep2(page, "sarah-neumann", "de");
    const { link: other, day } = await otherOpenDay(page);
    await other.click();
    await expect(page.locator("[data-booking-strip] a[aria-current=date]")).toHaveAttribute("data-day", day);
    // Below 640 px the languages sit behind their summary.
    await page.locator("nav[data-booking-hide-after] summary").click();
    await page.locator("a[hreflang=en]").locator("visible=true").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("[data-booking-strip] a[aria-current=date]")).toHaveAttribute("data-day", day);
    await expect(page).toHaveURL(new RegExp(`[?&]day=${day}(&|$)`));
  });

  test("a day picked in the strip stays when the place, the duration or the clock shown changes afterwards", async ({ page }) => {
    // The strip: from 768 px the month stands in its place.
    await page.setViewportSize({ width: 390, height: 844 });
    const chosen = page.locator("[data-booking-strip] a[aria-current=date]");
    /** Picks another open day than the page came with; every link that keeps the rest of the choice names it from then on. */
    const pick = async () => {
      await hydrated(page);
      const { link: other, day } = await otherOpenDay(page);
      await other.click();
      await expect(chosen).toHaveAttribute("data-day", day);
      const kept = await page.locator("a[data-keeps-day]").evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get("day")));
      expect(kept.length).toBeGreaterThan(0);
      expect(kept).toEqual(kept.map(() => day));
      return day;
    };
    for (const [slug, service, others] of [
      // A studio or online (from Lisbon, for a visitor in Berlin); two places and 60 or 90 minutes.
      ["mira-sol", 0, ["Online", "In meiner Zeitzone anzeigen"]],
      ["sarah-neumann", 1, ["90 Min."]],
    ] as const) {
      await page.goto(flowPath(slug, "de"));
      await page.locator("main a[href*='service=']").nth(service).click();
      for (const other of others) {
        const day = await pick();
        await page.getByRole("link", { name: other, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`[?&]day=${day}(&|$)`));
        await expect(chosen, `${slug}, ${other}`).toHaveAttribute("data-day", day);
      }
    }
  });

  test("rings and fingers: a place's or a duration's ring stays inside its scrolling row, 44 px high on touch; at 320 the strip's ring is never cut", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL: baseURL ?? "http://localhost:3100", viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, locale: "de-DE", timezoneId: "Europe/Berlin" });
    const page = await context.newPage();
    try {
      /** The focused element's ring (outline, offset) as a box, and the box of the nearest list that clips it. */
      const ringIn = () =>
        page.evaluate(() => {
          const active = document.activeElement as HTMLElement;
          const style = getComputedStyle(active);
          const out = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
          const box = active.getBoundingClientRect();
          const list = active.closest("ul")?.getBoundingClientRect();
          const within = list !== undefined && box.left - out >= list.left - 0.5 && box.right + out <= list.right + 0.5 && box.top - out >= list.top - 0.5 && box.bottom + out <= list.bottom + 0.5;
          return { name: active.textContent.trim().replace(/\s+/g, " ").slice(0, 20), visible: active.matches(":focus-visible"), outline: style.outlineStyle, inside: out === 0, within };
        });
      /**
       * Where a finger lands on the focused element, down its middle in the middle of the screen: its own box and what
       * it reaches beyond (a `::before`, as far as the scrolling row lets it). Not while the pages cross-fade
       * (creator-motion.css): a finger then meets the fading picture of the page, not the link.
       */
      const fingerOn = () =>
        page.evaluate(async () => {
          const active = document.activeElement as HTMLElement;
          // The fade's own end: its pseudo-elements stay over the page a frame after their animations end.
          await (document as Document & { activeViewTransition?: ViewTransition | null }).activeViewTransition?.finished.catch(() => undefined);
          active.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
          const box = active.getBoundingClientRect();
          let height = 0;
          for (let y = box.top - 8; y <= box.bottom + 8; y += 0.5) if (active.contains(document.elementFromPoint(box.left + box.width / 2, y))) height += 0.5;
          return { height, width: box.width };
        });

      for (const [slug, chosen, other] of [
        ["mira-sol", "Estrela Studio", "Online"],
        ["sarah-neumann", "60 Min.", "90 Min."],
      ] as const) {
        await page.goto(flowPath(slug, "de"));
        // The service with a choice: mira-sol's first (a studio or online), sarah-neumann's second (60 or 90 minutes).
        await page.locator("main a[href*='service=']").nth(slug === "mira-sol" ? 0 : 1).click();
        await hydrated(page);
        expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
        await page.getByRole("link", { name: chosen, exact: true }).focus();
        await page.keyboard.press("Tab");
        const ring = await ringIn();
        expect(ring.name, slug).toBe(other);
        expect(ring.visible && ring.outline === "solid", `${slug}: the ring shows`).toBe(true);
        expect(ring.inside, `${slug}: the ring inside the edge`).toBe(true);
        expect(ring.within, `${slug}: the ring within its row`).toBe(true);
        // 40 px drawn in the 44 px row, 44 px to a finger through the row's padding (so the two rows leave Chili's first
        // time on a 360 × 640 screen, booking-flow-app.spec.ts).
        const finger = await fingerOn();
        expect(finger.height, `${slug}: a finger's height`).toBeGreaterThanOrEqual(44);
        expect(finger.width, `${slug}: a finger's width`).toBeGreaterThanOrEqual(44);
      }

      // The strip at 320 px scrolls: every day's ring stays whole, forwards and back (a day snapped to the row's start too).
      await toStep2(page, "sarah-neumann", "de");
      // A key brings the focus to the first day (a ring shows for a key, not for a script's focus alone).
      await page.locator("[data-booking-strip] li a").first().focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      const cut: string[] = [];
      for (const key of ["Tab", "Tab", "Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
        const ring = await ringIn();
        if (!ring.visible || !ring.within) cut.push(`${ring.name} (before ${key})`);
        await page.keyboard.press(key);
      }
      const last = await ringIn();
      if (!last.visible || !last.within) cut.push(`${last.name} (last)`);
      expect(cut).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("Arabic: what the creator wrote in Latin keeps its order on the card, in the progress, the summary and the success view", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(flowPath("mira-sol", "ar"));
    const service = "1:1 breathwork session";
    const card = page.locator("main a[href*='service=']").first();
    expect(await inOrder(card, service, "1:1", "session"), "the card's title").toBe(true);
    // The line's full stop stays after its last word (unisolated, an Arabic page draws it before the first).
    expect(await inOrder(card, "A guided session for your nervous system, at the studio or online.", "online", "."), "the card's line").toBe(true);
    await card.click();
    await hydrated(page);
    const progress = page.locator("div[data-booking-hide-after]");
    expect(await inOrder(progress, service, "1:1", "session"), "the progress, step 2").toBe(true);
    await times(page).first().click();
    await bar(page).getByRole("button").click();
    await expect(details(page)).toBeVisible();
    expect(await inOrder(progress, service, "1:1", "session"), "the progress, step 3").toBe(true);
    const summary = page.locator("main dl").first();
    expect(await inOrder(summary, service, "1:1", "session"), "step 3's summary: the service").toBe(true);
    // The place and its line ("Rua do Exemplo 10, Lisbon"), each isolated, follow the page's direction: the place first,
    // on the right, its line's first word to its left. (Unisolated, the Latin of both runs into one left-to-right line.)
    const [place, line] = [await textBox(summary, "Estrela Studio"), await textBox(summary, "Rua")];
    expect(place && line && Math.abs(place.top - line.top) < 1, "step 3's summary: the place and its line's start on one line").toBe(true);
    expect((place?.left ?? 0) >= (line?.right ?? 0), "step 3's summary: the place right of its line").toBe(true);
    await hydrated(page, "form#booking-details");
    await submitDetails(page).click();
    await expect(success(page)).toBeVisible();
    expect(await inOrder(success(page), service, "1:1", "session"), "the success view").toBe(true);
  });

  test("44 px to hit: the language summary and the foot's links in de and ar, the month table's arrows around their 40 px", async ({ page }) => {
    for (const lang of ["de", "ar"] as const) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(flowPath("mira-sol", lang));
      const summary = await page.locator("nav[data-booking-hide-after] summary").boundingBox();
      expect(Math.min(summary?.width ?? 0, summary?.height ?? 0), `${lang}: the language summary`).toBeGreaterThanOrEqual(44);
      const foot = await page.locator("footer ul a").evaluateAll((links) => links.map((link) => ({ name: link.textContent.trim(), width: link.getBoundingClientRect().width, height: link.getBoundingClientRect().height })));
      expect(foot.length, `${lang}: the foot's links`).toBeGreaterThan(1);
      for (const link of foot) expect(Math.min(link.width, link.height), `${lang}: ${link.name}`).toBeGreaterThanOrEqual(44);
    }
    // From md, before a tap: the server's table, its arrows 40 px drawn and hit 2 px around (4 px on touch).
    await page.setViewportSize({ width: 1440, height: 900 });
    await toStep2(page, "sarah-neumann", "de");
    const next = page.locator("[data-booking-month]").getByRole("link", { name: de.booking.flow.nextMonth });
    // The step's cross-document view transition draws over the page while it runs: the arrow takes a hit once it ends.
    const centre = (link: Element) => {
      const box = link.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest("a") === link;
    };
    await expect.poll(() => next.evaluate(centre)).toBe(true);
    const reach = await next.evaluate((link) => {
      const box = link.getBoundingClientRect();
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
      const hits = (left: number, top: number) => document.elementFromPoint(left, top)?.closest("a") === link;
      return { size: [box.width, box.height], hits: [hits(box.left - 1.5, y), hits(box.right + 1.5, y), hits(x, box.top - 1.5), hits(x, box.bottom + 1.5)] };
    });
    expect(reach).toEqual({ size: [40, 40], hits: [true, true, true, true] });
  });

  test.describe("a visitor in Sydney", () => {
    test.use({ timezoneId: "Australia/Sydney" });

    test("tz=visitor: Berlin's afternoon, past midnight in Sydney, comes last under its own date, and the bar names that date (§6)", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await toStep2(page, "sarah-neumann", "de");
      const address = new URL(page.url());
      address.searchParams.set("tz", "visitor");
      const closed = ["12-24", "12-25", "12-26", "12-31", "01-01"];
      const weekdays = Array.from({ length: 21 }, (_, index) => addDays(berlinToday(), index + 1)).filter(
        (day) => ![0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()) && !closed.includes(day.slice(5)),
      );
      let found = "";
      for (const day of weekdays) {
        address.searchParams.set("day", day);
        await page.goto(`${address.pathname}${address.search}`);
        await hydrated(page);
        const groups = page.locator("[data-booking-times] [role=group]");
        const heads = (await groups.locator(":scope > p").allTextContents()).map((head) => head.trim());
        const dated = heads.findIndex((head) => head.includes(" · "));
        if (dated < 0) continue;
        found = day;
        // From there on, every group is the next date's (Sydney is eight to ten hours ahead), last in the list.
        const next = new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", day: "numeric", month: "long" }).format(new Date(`${addDays(day, 1)}T12:00:00Z`));
        expect(dated, `${day}: the evening before`).toBeGreaterThan(0);
        for (const head of heads.slice(dated)) expect(head, day).toMatch(new RegExp(` · \\S+ ${escape(next)}$`));
        const first = groups.nth(dated).locator("label").first();
        await expect(first).toHaveText(/^0\d:\d{2}$/);
        await first.click();
        const date = heads[dated]?.split(" · ")[1] ?? "";
        await expect(bar(page).locator("p").first()).toHaveText(new RegExp(`^${escape(date)} · 0\\d:\\d{2}$`));
        break;
      }
      expect(found, "a weekday with free times in Berlin that Sydney has after midnight").not.toBe("");
    });
  });

  test.describe("a visitor in New York", () => {
    test.use({ timezoneId: "America/New_York" });

    test("the success view adds the visitor's own time under the creator's (§8)", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await toStep2(page, "sarah-neumann", "de");
      await times(page).first().click();
      const start = (await page.locator("[data-booking-times] input[name=start]:checked").getAttribute("value")) ?? "";
      await bar(page).getByRole("button").click();
      await expect(details(page)).toBeVisible();
      await hydrated(page, "form#booking-details");
      await submitDetails(page).click();
      await expect(page.locator("#success-title")).toBeVisible();
      const clock = (at: number) => new Intl.DateTimeFormat("de-DE", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
      // Her day (09:00 to 17:00 in Berlin at the latest) is the same date in New York: the time alone.
      await expect(success(page).locator("[data-your-time]")).toHaveText(`In deiner Zeitzone: ${clock(Date.parse(start))}–${clock(Date.parse(start) + 30 * 60_000)}`);
    });
  });

  // Review of B4 and B6: Lighthouse measured CLS 0.0025 (phone) and 0.0009 (desktop) here, the pairing's faces swapping
  // in after the first paint (src/creator-font-preload.ts).
  test("the flow preloads its pairing's faces, the very files of its @font-face rules, each fetched once; it loads without a layout shift, and without the hints it shifts (§19)", async ({ browser, page, browserName }, testInfo) => {
    test.skip(browserName !== "chromium", "Layout-shift entries are a Chromium API.");
    const requested: string[] = [];
    page.on("request", (request) => {
      if (/\.woff2(\?|$)/.test(request.url())) requested.push(request.url());
    });
    await page.goto(flowPath("sarah-neumann", "de"));
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    const preloads = await page.locator('link[rel="preload"][as="font"]').evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
    // Sarah Neumann's pairing (elegant): Playfair Display for titles, Lato 400 and 700 for text.
    const faces = preloads.filter((href) => /lato|playfair/.test(href));
    expect(faces.map((href) => href.slice(href.lastIndexOf("/") + 1).split(".")[0]).sort()).toEqual(["lato_latin_400_normal-s", "lato_latin_700_normal-s", "playfair_display_latin_wght_normal-s"]);
    const ruled = await faceFiles(page);
    for (const href of faces) {
      expect(ruled, `${href} is a file of the page's @font-face rules`).toContain(href);
      expect(requested.filter((url) => url === href), `${href} fetched once`).toHaveLength(1);
    }
    // No second copy under the bundler's own name of the same file.
    expect(requested.filter((url) => /lato-latin|playfair-display-latin/.test(url))).toEqual([]);

    const baseURL = testInfo.project.use.baseURL ?? "";
    expect(await flowCls(browser, baseURL, true)).toBe(0);
    // Proof that the measurement sees the swap: the same load without the hints moves the page (0.00094 in each of
    // three loads, 2026-12-21). On localhost a face can win the race to the first paint even so; one of three must shift.
    const control: number[] = [];
    while (control.length < 3 && !control.some((cls) => cls > 0)) control.push(await flowCls(browser, baseURL, false));
    expect(Math.max(...control), `CLS without the hints: ${control.join(", ")}`).toBeGreaterThan(0);
  });

  test("Arabic: the week's chevrons and the bar's arrow mirror once", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(flowPath("sarah-neumann", "ar"));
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

  test("a lawyer's example page keeps the link of its own tool: no flow, no booking action, no booking block", async ({ page }) => {
    await page.goto(`/de/p/${LAWYER}`);
    await expect(page.locator(`a[href="${LAWYER_LINK}"]`).first()).toBeAttached();
    await expect(page.locator(`a[href$="/p/${LAWYER}/termin"]`)).toHaveCount(0);
    await expect(page.locator('[data-block="booking-action"], [data-block="booking"]')).toHaveCount(0);
  });

  test("the example's slots route answers GET only, no-store; any other page has no example flow", async ({ request }) => {
    const page = await request.get(flowPath("sarah-neumann", "de"));
    expect(page.status()).toBe(200);
    expect(page.headers()["x-robots-tag"] ?? (await page.text())).toMatch(/noindex/);
    for (const lang of ["de", "en", "ar"] as const) expect((await request.get(flowPath(LAWYER, lang))).status(), `${LAWYER}, ${lang}`).toBe(404);
    expect((await request.get("/de/p/ronja-feldkamp/termin")).status()).toBe(404);
    expect((await request.get("/de/p/elijahbuchan/termin")).status()).toBe(404);
    expect((await request.post(`${flowPath("sarah-neumann", "de")}/slots`, { data: {} })).status()).toBe(405);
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
