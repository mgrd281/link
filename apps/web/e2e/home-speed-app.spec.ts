import { expect, test, type Page } from "@playwright/test";

import { installInteractionProbe, interactions, recordScripts, report, scriptsWithin } from "./perf";

/**
 * The home page loads fast on phones (WP4.3b, E-03, ADR 0008): its HTML stays under its budget
 * (scripts/check-route-budgets.mjs), its first screen's largest picture paints with the first screen,
 * and what lies further down (the playground's other panels, the looks' typefaces) comes when it
 * comes near. Nothing changes what the page shows once it has loaded.
 */

const LOCALES = ["de", "ar"] as const;

/** The typefaces of creator pages (the playground's looks and the story picture), not the website's. */
const CREATOR_FACES = /\/(anton|playfair_display|instrument_serif|bricolage_grotesque|inter|lato|space_grotesk)_/;

/** The font files the page has fetched so far. */
const fontsFetched = (page: Page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => /\.woff2?($|\?)/.test(name)),
  );

for (const locale of LOCALES) {
  test(`/${locale}: the page in front paints with the first screen and is its largest picture`, async ({ page }, info) => {
    await page.addInitScript(() => {
      const largest: { tag: string; slide: string }[] = [];
      Object.assign(window, { __largest: largest });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { element?: Element | null })[]) {
          largest.push({ tag: entry.element?.tagName ?? "", slide: entry.element?.closest('[data-deck] [role="tabpanel"]')?.id.replace(/^.*-slide-/, "slide-") ?? "" });
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    await page.goto(`/${locale}`);
    // The first page of the deck, in front when the page opens (the deck turns by itself later on).
    const front = page.locator('[data-deck] [role="tabpanel"]').first().locator("img");
    await expect(front).toHaveCount(1);
    // Server-rendered, preloaded, fetched first: the browser finds it in the HTML.
    await expect(front).toHaveAttribute("fetchpriority", "high");
    await expect(front).toHaveAttribute("loading", "eager");
    // No animation on the picture or around it starts it transparent: a picture that starts
    // transparent only counts as painted once it shows (the deck used to fade in after 320 ms).
    const fades = await front.evaluate((picture) => {
      const found: string[] = [];
      for (let node: Element | null = picture; node; node = node.parentElement) {
        // Entrances are CSS animations (the deck's own turns are transitions between its places).
        for (const animation of node.getAnimations()) {
          if (!(animation instanceof CSSAnimation)) continue;
          const frames = animation.effect instanceof KeyframeEffect ? animation.effect.getKeyframes() : [];
          if (frames.some((frame) => frame.opacity !== undefined && Number(frame.opacity) < 1)) {
            found.push(`${animation.animationName} on <${node.tagName.toLowerCase()} class="${node.getAttribute("class") ?? ""}">`);
          }
        }
      }
      return found;
    });
    expect(fades).toEqual([]);
    // On a phone (where Lighthouse measures) it is the Largest Contentful Paint.
    if (info.project.name === "mobile") {
      await expect.poll(() => page.evaluate(() => (window as unknown as { __largest: { tag: string; slide: string }[] }).__largest.at(-1))).toEqual({ tag: "IMG", slide: "slide-0" });
    }
  });
}

test("no blurred preview travels in the home page, and no picture is listed under two addresses", async ({ page, request }) => {
  const html = await (await request.get("/de")).text();
  // A bundled picture's blurred preview (its props and next/image's placeholder style).
  expect(html).not.toContain("blurDataURL");
  expect(html).not.toMatch(/data:image\/(jpeg|png|webp|avif);base64/);
  expect(html).not.toContain("data:image/svg+xml");

  await page.goto("/de");
  // One picture of each kind: the page in front, a face under the deck, a card of the strip, a phone
  // of the Portfolio band and the link preview in the sharing tile.
  const kinds = {
    deck: '[data-deck] [data-slot="front"] img',
    face: '[data-deck] [role="tab"] img',
    strip: "#templates img",
    band: "#portfolio-band img",
    share: 'img[src*="opengraph-image"]',
  };
  for (const [kind, selector] of Object.entries(kinds)) {
    const srcset = await page.locator(selector).first().getAttribute("srcset");
    expect(srcset, kind).toBeTruthy();
    const entries = (srcset ?? "").split(", ").map((entry) => entry.slice(0, entry.lastIndexOf(" ")));
    expect(entries.length, kind).toBeGreaterThan(1);
    // The optimizer never enlarges: two entries at or above a picture's own width are the very same
    // bytes. The last two differ, so only the last reaches the picture's own width.
    const [before, last] = await Promise.all(entries.slice(-2).map(async (address) => (await request.get(address, { headers: { accept: "image/webp" } })).body()));
    expect(before?.length, kind).toBeGreaterThan(0);
    expect(Buffer.compare(before ?? Buffer.alloc(0), last ?? Buffer.alloc(0)), `${kind}: the last two widths are one picture`).not.toBe(0);
  }
});

test("the playground's other panels and the looks' typefaces come when the playground comes near", async ({ page }) => {
  await page.goto("/en");
  await page.waitForLoadState("networkidle");
  const playground = page.locator("#try");
  // The first screen fetches the website's own typeface only (and no creator page's).
  expect((await fontsFetched(page)).filter((name) => CREATOR_FACES.test(name))).toEqual([]);
  // The panels out of sight hold nothing yet; the one in front is whole.
  await expect(playground.getByLabel("Your name", { exact: true })).toHaveCount(1);
  await expect(playground.getByRole("radio", { includeHidden: true })).toHaveCount(0);
  await expect(playground.getByRole("textbox", { name: "Paste or type a link", includeHidden: true })).toHaveCount(0);

  await playground.scrollIntoViewIfNeeded();
  // Five looks and a colour of one's own, in the looks' own typefaces; the links panel with its examples.
  await expect(playground.getByRole("radio", { includeHidden: true })).toHaveCount(5);
  await expect(playground.getByRole("textbox", { name: "Paste or type a link", includeHidden: true })).toHaveCount(1);
  await expect.poll(async () => (await fontsFetched(page)).filter((name) => CREATOR_FACES.test(name)).length, { timeout: 15_000 }).toBeGreaterThan(0);
});

/**
 * Programme phase G.1: the JavaScript the home page fetches in its first 5 s, prefetches included, gzip, and the
 * interaction probe (e2e/perf.ts) on the first screen's controls. Both values are reported in the test's annotations.
 *
 * The limit is the programme's: 300,000 B (ADR 0137). On 2026-12-19 it was 568,304 B on a laptop and 552,687 on a phone:
 * the try-out phone's code and the pages behind five links came with it, for clicks nobody had made. Lower a number when
 * a change makes the page lighter; never raise one without an ADR that says why.
 */
const HOME_JS_5S = { desktop: 300_000, mobile: 300_000 } as const;
/** "Good" Interaction to Next Paint (web.dev): the probe measured 48–144 ms on 2026-12-19. */
const INP_GOOD = 200;

test("/de: the JavaScript of the first 5 s, prefetches included, stays within its ratchet", async ({ page }, info) => {
  const records = recordScripts(page);
  await page.goto("/de");
  // The window is the measure itself: what a visitor's phone fetches while the first screen settles.
  await page.waitForTimeout(5_000);
  const within = scriptsWithin(records, 5_000);
  report(info, "home-js-5s", `${String(within.count)} scripts, ${String(within.gzip)} B gzip`);
  const ratchet = HOME_JS_5S[info.project.name === "mobile" ? "mobile" : "desktop"];
  expect(within.gzip, `${String(within.count)} scripts`).toBeLessThanOrEqual(ratchet);
});

/** The pages Next has fetched ahead of a click so far, by their path. */
function pagesFetchedAhead(page: Page): string[] {
  const paths: string[] = [];
  page.on("request", (request) => {
    if (request.headers()["next-router-prefetch"] !== undefined) paths.push(new URL(request.url()).pathname);
  });
  return paths;
}

test("/de: no page is fetched for a click nobody made; sign-up comes once somebody is about to open it", async ({ page }, info) => {
  const ahead = pagesFetchedAhead(page);
  await page.goto("/de");
  // The window is the measure itself, as above.
  await page.waitForTimeout(5_000);
  expect(ahead).toEqual([]);

  if (info.project.name === "mobile") {
    // The phone's button waits for the hero's own sign-up to go up under the header.
    await page.locator("#hero-cta").evaluate((element) => {
      window.scrollTo({ top: element.getBoundingClientRect().bottom + window.scrollY, behavior: "instant" });
    });
    const button = page.locator("[data-header-signup]");
    await expect(button).toBeVisible();
    expect(ahead.filter((path) => path === "/de/signup")).toEqual([]);
    await button.focus();
  } else await page.locator("[data-signup]").hover();
  await expect.poll(() => ahead.includes("/de/signup")).toBe(true);
  // One link meant is one page: its neighbour "Anmelden" stays where it is.
  expect(ahead).not.toContain("/de/login");
});

test("/de: the try-out phone's code comes with the first scroll", async ({ page }) => {
  let phone = false;
  page.on("response", (response) => {
    if (!new URL(response.url()).pathname.endsWith(".js")) return;
    // An attribute only the phone writes (features/marketing/try-phone.tsx).
    void response.text().then((code) => (phone ||= code.includes("data-try-sample")), () => undefined);
  });
  await page.goto("/de");
  await page.waitForTimeout(5_000);
  expect(phone).toBe(false);
  // A few pixels: far from the playground, which loads it one screen ahead wherever the scroll came from.
  await page.mouse.move(200, 300);
  await page.mouse.wheel(0, 40);
  await expect.poll(() => phone).toBe(true);
});

test("/de: the first screen answers a tap within 200 ms (interaction probe)", async ({ page }, info) => {
  await installInteractionProbe(page);
  await page.goto("/de");
  await page.waitForLoadState("load");
  // The deck's second page by a click, then two presses of Tab: what a visitor does first.
  const tab = page.locator('[data-deck] [role="tab"]').nth(1);
  await tab.click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const measured = await interactions(page);
  report(info, "interactions", `${String(measured.count)}, worst ${measured.worst.toFixed(0)} ms`);
  expect(measured.count).toBeGreaterThan(0);
  expect(measured.worst).toBeLessThanOrEqual(INP_GOOD);
});
