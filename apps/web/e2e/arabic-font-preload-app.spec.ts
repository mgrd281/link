import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * IBM Plex Sans Arabic preloaded on Arabic pages only (src/arabic-font-preload.ts; live check of 2026-12-20,
 * PERF-P1-01: CLS 0.037 on /ar/p/elijahbuchan, the bio re-wrapped when Plex swapped in and moved the links below it).
 *
 * - An Arabic page names Plex 400, 500, 600 and 700 in `<link rel="preload" as="font">`, each the very file of the page's
 *   `@font-face` rules (else the browser would fetch the face twice), and fetches each file once.
 * - A German or English page preloads nothing Arabic and fetches no Arabic file (no cost to them). Linkyo's own pages
 *   there preload one face, Geist, by the very file of its `@font-face` rule, and fetch it once (D4 item 4: the layouts
 *   ask for it themselves, so a creator's page does not carry it; e2e/creator-fonts.spec.ts).
 * - A look with an Arabic display face of its own hints that one file too, in the weight the name is drawn in.
 * - The Arabic example page loads without a layout shift (CLS 0) on a fast connection, the case Lighthouse measures
 *   (it loads unthrottled and simulates the slow network afterwards). The same load with the preload links taken out
 *   shifts, so the test would see the fix go. Measured on 2026-12-21 against `next start`, 5 loads each: 0 with the
 *   preload, 0.0076-0.0088 without; Lighthouse 3 runs per preset: CLS 0 with it (mobile and desktop), 0.0022 (mobile)
 *   and 0.0006 (desktop) without.
 * - Not covered: on a throttled connection (slow 4G, 150 ms, 1.6 Mbit/s) the four files (178 kB) still arrive after the
 *   first paint and swap in, so the page shifts a little with or without the preload (0.0053 with it, 0.0057 without at
 *   390 x 844; 0.0007 and 0.0011 on a Pixel 7). Only `font-display: optional` or a metric-matched fallback per platform
 *   would take that to 0, and either costs the brand face on a first slow visit; recorded in docs/PROGRAMME.md.
 */

/** The woff2 files the page's @font-face rules for the Arabic block point at. */
const arabicFaceFiles = (page: Page) =>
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
        if (!/(^|,\s*)U\+600-6FF\b/i.test(rule.style.getPropertyValue("unicode-range").trim())) continue;
        for (const match of rule.style.getPropertyValue("src").matchAll(/url\("?([^")]+)"?\)/g)) files.push(new URL(match[1] ?? "", sheet.href ?? location.href).href);
      }
    }
    return [...new Set(files)];
  });

/** The woff2 files of the page's @font-face rules for Geist (not Geist Mono, a family of its own). */
const geistFaceFiles = (page: Page) =>
  page.evaluate(() => {
    const files: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      for (const rule of Array.from(sheet.cssRules)) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        for (const match of rule.style.getPropertyValue("src").matchAll(/url\("?([^")]+)"?\)/g)) {
          const href = new URL(match[1] ?? "", sheet.href ?? location.href).href;
          if (/\/Geist_Variable[^/]*\.woff2/.test(href)) files.push(href);
        }
      }
    }
    return [...new Set(files)];
  });

/** The fonts the page preloads, as absolute addresses. */
const fontPreloads = (page: Page) => page.locator('link[rel="preload"][as="font"]').evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));

/** Every woff2 the page asks for, from the first request on. */
function watchFonts(page: Page) {
  const requested: string[] = [];
  page.on("request", (request) => {
    if (/\.woff2(\?|$)/.test(request.url())) requested.push(request.url());
  });
  return requested;
}

for (const path of ["/ar", "/ar/p/elijahbuchan"]) {
  test(`${path} preloads Plex 400 to 700, the files its @font-face rules name, and fetches each once`, async ({ page }) => {
    const requested = watchFonts(page);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    const preloads = (await fontPreloads(page)).filter((href) => href.includes("ibm_plex_sans_arabic"));
    expect(preloads.map((href) => /_(\d00)_normal\./.exec(href)?.[1]).sort()).toEqual(["400", "500", "600", "700"]);
    const faces = await arabicFaceFiles(page);
    for (const href of preloads) {
      expect(faces, `${href} is a file of the page's Arabic @font-face rules`).toContain(href);
      expect(requested.filter((url) => url === href), `${href} fetched once`).toHaveLength(1);
    }
    // No second copy under the bundler's own name of the same file.
    expect(requested.filter((url) => url.includes("ibm-plex-sans-arabic"))).toEqual([]);
  });
}

// A look whose Arabic name has a face of its own (creator-font-preload.ts, ARABIC_FILES): asked for with Plex, or the
// lines re-wrap when it arrives. On a slow phone Amiri still comes after the first paint (108 KB).
for (const [path, faces] of [
  ["/ar/p/elena-novak", ["amiri_arabic_400_normal"]],
  // Its text is set in Readex Pro as well.
  ["/ar/p/freya-nilsen", ["readex_pro_arabic_700_normal", "readex_pro_arabic_400_normal"]],
] as const) {
  test(`${path} preloads the face its name is drawn in, the file its @font-face rule names, and fetches it once`, async ({ page }) => {
    const requested = watchFonts(page);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const hints = (await fontPreloads(page)).filter((address) => address.includes("_arabic_") && !address.includes("ibm_plex_sans_arabic"));
    expect(hints.map((href) => /([a-z_]+_\d00_normal)\./.exec(href)?.[1])).toEqual(faces);
    const rules = await arabicFaceFiles(page);
    for (const href of hints) {
      expect(rules).toContain(href);
      expect(requested.filter((url) => url === href), href).toHaveLength(1);
    }
  });
}

for (const path of ["/de", "/en", "/de/p/elijahbuchan"]) {
  test(`${path} preloads nothing Arabic and fetches no Arabic file`, async ({ page }) => {
    const requested = watchFonts(page);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect((await fontPreloads(page)).filter((href) => href.includes("arabic"))).toEqual([]);
    const arabic = await arabicFaceFiles(page);
    expect(arabic.length).toBeGreaterThan(0);
    expect(requested.filter((url) => arabic.includes(url))).toEqual([]);
  });
}

for (const path of ["/de", "/en", "/de/login", "/nirgendwo/hier"]) {
  test(`${path} preloads Geist and nothing else, the file its @font-face rule names, and fetches it once`, async ({ page }) => {
    const requested = watchFonts(page);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const faces = await geistFaceFiles(page);
    expect(faces).toHaveLength(1);
    expect(await fontPreloads(page)).toEqual(faces);
    expect(requested.filter((url) => url === faces[0])).toHaveLength(1);
    // No second copy under another name of the same file.
    expect(requested.filter((url) => /geist_variable/i.test(url))).toEqual(faces);
  });
}

/**
 * CLS of one load of /ar/p/elijahbuchan in a fresh 390 x 844 window: every shift from the first paint on that no input
 * caused. The window is the same in both projects (the runner would hand the mobile project's phone settings to a new
 * context, and a phone-emulated load reflows the bio without a measurable shift, so the control would see nothing).
 */
async function arabicExampleCls(browser: Browser, baseURL: string, withPreload: boolean) {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  const page = await context.newPage();
  if (!withPreload) {
    // The control: the same page with its Plex preload links taken out of the HTML, as before the fix.
    await page.route("**/ar/p/elijahbuchan", async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      const stripped = html.replaceAll(/<link rel="preload" href="[^"]*ibm_plex_sans_arabic[^"]*"[^>]*>/g, "");
      expect(stripped.length, "the control found preload links to take out").toBeLessThan(html.length);
      await route.fulfill({ response, body: stripped });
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
  await page.goto("/ar/p/elijahbuchan");
  await page.waitForLoadState("load");
  await page.evaluate(() => document.fonts.ready);
  // Two frames after the faces are in, so a shift they cause has been reported.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  await context.close();
  return cls;
}

test("/ar/p/elijahbuchan loads without a layout shift (CLS 0); without the preload it shifts", async ({ browser, browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Layout-shift entries are a Chromium API.");
  const baseURL = testInfo.project.use.baseURL ?? "";
  expect(await arabicExampleCls(browser, baseURL, true)).toBe(0);
  // Proof that the measurement sees the swap: the same load without the preload moves the page (about 0.008 here).
  // On localhost the font can win the race to the first paint even so; one of three loads must shift.
  const control: number[] = [];
  while (control.length < 3 && !control.some((cls) => cls > 0)) control.push(await arabicExampleCls(browser, baseURL, false));
  expect(Math.max(...control), `CLS without the preload: ${control.join(", ")}`).toBeGreaterThan(0);
});
