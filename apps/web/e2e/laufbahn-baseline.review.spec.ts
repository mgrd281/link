import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

/**
 * Laufbahn's own picture baseline (programme phase L, "pixel diff"): every Laufbahn page at five widths, at the top of
 * the page and after scrolling past the name (the app bar's two states), compared byte for byte with a stored set
 * (same machine, same browser, same encoder: equal bytes are equal pixels). Phase L moves Laufbahn's blocks and body
 * from client to server components; nothing a visitor sees may change.
 *
 *   V8_BASELINE_DIR=<folder>                    compare with the PNGs stored there
 *   V8_BASELINE=write V8_BASELINE_DIR=<folder>  store new PNGs there (a new folder, from an integrated tree)
 *
 * Without V8_BASELINE_DIR every capture is skipped. On a difference the new capture is written beside the stored one as
 * `<name>.actual.png`. Run on the demo build (no Supabase variables, no flags), from apps/web, on a port of your own:
 *   PORT=<port> V8_BASELINE_DIR=<copy of the set> npx playwright test e2e/laufbahn-baseline.review.spec.ts --project review
 *
 * Each capture is taken at rest twice, on two loads of the page, and both must be the same picture (an
 * IntersectionObserver may fire during a full-page capture, as the s2 and s3 sets found): the top is a full-page
 * capture with the page's observers held once it is at rest at the top (the app bar away); after the name it is the
 * window's capture once the bar has come in and the observers are held again.
 *
 * The set holds one date: the letter's miniature (the pages that offer a cover letter: Jonas Brandt de and en, Sevag and
 * the German and English application samples) greeks the letter's date line, which is today in Berlin
 * (features/documents/layout/letter.ts, `labels.longDate(now)`). On another calendar day those 35 top captures differ by
 * a bar a pixel or two longer or shorter. Compare on the day the set was written (its README), or build and serve under
 * that day's clock: `FAKETIME_DONT_FAKE_MONOTONIC=1 faketime -f "@<day> 12:00:00"` before `next build` (the /p pages
 * are prerendered) and before `next start` on your port, then this spec with PW_REUSE_SERVER=1 against that server.
 *
 * The set holds one address too: from 1024 px the example pages (Jonas Brandt de and en, Karim Nasser, Sevag) show a
 * QR code of their own address, which `siteUrl()` takes from NEXT_PUBLIC_SITE_URL or, without it, from the port
 * (lib/site-url.ts). The set was written on port 3100. On another port give the build and the server
 * NEXT_PUBLIC_SITE_URL=http://localhost:3100, or those 8 top captures differ by the code alone.
 */
const DIR = process.env.V8_BASELINE_DIR ? path.resolve(process.env.V8_BASELINE_DIR) : null;
const WRITE = process.env.V8_BASELINE === "write";

const SAMPLE = (locale: string, page: string) => `/${locale}/directions/poster?chrome=0&template=laufbahn&page=${page}`;
/** Every Laufbahn page: the three example pages, the prepared page, and the portfolio and application samples. */
const PAGES: readonly { name: string; url: string }[] = [
  { name: "de-p-jonas-brandt", url: "/de/p/jonas-brandt" },
  { name: "en-p-jonas-brandt", url: "/en/p/jonas-brandt" },
  { name: "ar-p-karim-nasser", url: "/ar/p/karim-nasser" },
  { name: "de-p-sevag-ghazarian", url: "/de/p/sevag-ghazarian-2131af" },
  ...(["de", "en", "ar"] as const).flatMap((locale) => [
    { name: `${locale}-sample-portfolio`, url: SAMPLE(locale, "portfolio") },
    { name: `${locale}-sample-application`, url: SAMPLE(locale, "application") },
  ]),
  { name: "de-sample-application-no-contact", url: SAMPLE("de", "application-no-contact") },
  { name: "de-sample-application-portrait", url: SAMPLE("de", "application-portrait") },
];
const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
] as const;
const STATES = ["top", "past-name"] as const;
type State = (typeof STATES)[number];

const MASKS = ["[data-events] time", "[data-event-time]", "[data-events] div:has(> [role=tablist])"];

test.skip(!DIR, "Set V8_BASELINE_DIR to compare with (or, with V8_BASELINE=write, to store) the Laufbahn baseline.");
test.describe.configure({ mode: "parallel" });
test.use({
  deviceScaleFactor: 1,
  colorScheme: "light",
  locale: "de-DE",
  timezoneId: "Europe/Berlin",
  // Whole tiles are painted, so anti-aliased edges never depend on what a tile held before (see the portfolio baseline).
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, args: [...(launchOptions.args ?? []), "--disable-partial-raster"] });
  },
});

/** Runs before the page's own scripts: IntersectionObserver callbacks stop while `linkyoHoldObservers` is set. */
function observerHold() {
  const Native = window.IntersectionObserver;
  window.IntersectionObserver = class extends Native {
    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      super((entries, observer) => {
        if (!(window as unknown as { linkyoHoldObservers?: boolean }).linkyoHoldObservers) callback(entries, observer);
      }, options);
    }
  };
}

/** Lets the page's observers answer the current scroll position, then holds them. */
async function hold(page: Page, held: boolean) {
  await page.evaluate(async (on) => {
    const state = window as unknown as { linkyoHoldObservers: boolean };
    if (!on) {
      state.linkyoHoldObservers = false;
      return;
    }
    // Observers are notified in the order they were made: once a new one has had its first callback, the page's own
    // have had theirs for this scroll position.
    await new Promise<void>((resolve) => {
      const probe = new IntersectionObserver(() => {
        probe.disconnect();
        resolve();
      });
      probe.observe(document.body);
    });
    state.linkyoHoldObservers = true;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, held);
}

/** Fonts in, every picture that shows loaded and decoded (scrolled to the end and back), videos on their first frame. */
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(async () => {
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 60)));
    const step = Math.max(200, Math.round(window.innerHeight / 2));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo({ top: y, behavior: "instant" });
      await frame();
    }
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
    await frame();
  });
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    const loaded = (image: HTMLImageElement) =>
      image.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            image.addEventListener("load", () => resolve(), { once: true });
            image.addEventListener("error", () => resolve(), { once: true });
          });
    for (const image of [...document.images].filter((image) => image.getBoundingClientRect().width > 0)) {
      await loaded(image);
      await image.decode().catch(() => undefined);
    }
    for (const video of document.querySelectorAll("video")) {
      video.pause();
      if (video.currentTime !== 0) {
        const seeked = new Promise<void>((resolve) => video.addEventListener("seeked", () => resolve(), { once: true }));
        video.currentTime = 0;
        await seeked;
      }
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await page.waitForFunction(() => window.scrollY === 0);
}

/** Scrolls until the name's foot is just past the top of the window, and waits for the app bar to come in. */
async function pastName(page: Page) {
  const target = await page.evaluate(() => {
    const name = document.querySelector("[data-lb-name]") ?? document.querySelector("h1");
    if (!name) throw new Error("no name on the page");
    return Math.ceil(name.getBoundingClientRect().bottom + window.scrollY) + 1;
  });
  await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), target);
  await page.waitForFunction((top) => Math.abs(window.scrollY - Math.min(top, document.documentElement.scrollHeight - window.innerHeight)) < 1, target);
  // The Laufbahn app bar comes in once the name has passed under it (BarReveal).
  await expect(page.locator(".poster-bar.lb-bar[data-lb-shown]")).toHaveCount(1);
  await page.evaluate(async () => {
    for (const image of [...document.images].filter((image) => {
      const box = image.getBoundingClientRect();
      return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;
    })) {
      if (!image.complete) await new Promise<void>((resolve) => image.addEventListener("load", () => resolve(), { once: true }));
      await image.decode().catch(() => undefined);
    }
  });
}

const shoot = (page: Page, state: State) =>
  page.screenshot({ fullPage: state === "top", animations: "disabled", caret: "hide", scale: "css", type: "png", mask: MASKS.map((selector) => page.locator(selector)) });

/** A capture counts once two in a row are the same picture. */
async function stableShot(page: Page, state: State): Promise<Buffer> {
  let before = await shoot(page, state);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const after = await shoot(page, state);
    if (after.equals(before)) return after;
    before = after;
  }
  throw new Error("The page never came to rest: six captures in a row all differ.");
}

async function capture(page: Page, url: string, state: State): Promise<Buffer> {
  const response = await page.goto(url, { waitUntil: "load" });
  expect(response?.status(), url).toBe(200);
  await hold(page, false);
  await settle(page);
  if (state === "past-name") await pastName(page);
  await hold(page, true);
  return stableShot(page, state);
}

const CAPTURES = PAGES.flatMap((target) => VIEWPORTS.flatMap((viewport) => STATES.map((state) => ({ name: `${target.name}-${String(viewport.width)}-${state}`, url: target.url, viewport, state }))));

test("the set has every Laufbahn page at every width in both states", () => {
  expect(CAPTURES).toHaveLength(PAGES.length * VIEWPORTS.length * STATES.length);
  expect(new Set(CAPTURES.map((entry) => entry.name)).size).toBe(CAPTURES.length);
});

for (const entry of CAPTURES) {
  test(entry.name, async ({ page }) => {
    test.setTimeout(240_000);
    const dir = DIR ?? "";
    const stored = path.join(dir, `${entry.name}.png`);
    const actual = path.join(dir, `${entry.name}.actual.png`);
    mkdirSync(dir, { recursive: true });
    await page.setViewportSize(entry.viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    // "Necessary only", answered on an earlier visit: the privacy notice stays away.
    await page.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
    await page.addInitScript(observerHold);
    const first = await capture(page, entry.url, entry.state);
    const second = await capture(page, entry.url, entry.state);
    if (!first.equals(second)) writeFileSync(path.join(dir, `${entry.name}.second.png`), second);
    expect(first.equals(second), `${entry.name}: two loads at rest gave two pictures`).toBe(true);

    if (WRITE) {
      writeFileSync(stored, first);
      rmSync(actual, { force: true });
      return;
    }
    expect(existsSync(stored), `the baseline has ${entry.name}.png`).toBe(true);
    const same = readFileSync(stored).equals(first);
    if (same) rmSync(actual, { force: true });
    else writeFileSync(actual, first);
    expect(same, `${entry.name} differs from the baseline: compare ${stored} with ${actual}`).toBe(true);
  });
}
