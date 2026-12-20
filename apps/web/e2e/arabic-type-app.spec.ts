import { expect, test, type Page } from "@playwright/test";

/**
 * Arabic product type (programme B1.6, D2.1, ADR 0127). IBM Plex Sans Arabic is declared once (400, 500, 600, 700,
 * the Arabic block only) and leads the stack on an Arabic page: `html:lang(ar)` points `--font-sans` and
 * `--font-display` at the Arabic stacks, and `:lang(ar)` sets every tracking step to 0em. A German page asks for no
 * Arabic file: the language names and the greeting tile use the system's Arabic face (`font-arabic-island`).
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

/** Every woff2 the page asks for, from the first request on. */
function watchFonts(page: Page) {
  const requested: string[] = [];
  page.on("request", (request) => {
    if (/\.woff2(\?|$)/.test(request.url())) requested.push(request.url());
  });
  return requested;
}

async function scrollThrough(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
}

test.describe("Arabic type (B1.6)", () => {
  test("/de asks for no Arabic file, though it shows Arabic words", async ({ page }) => {
    const requested = watchFonts(page);
    await page.goto("/de");
    await page.waitForLoadState("networkidle");
    await scrollThrough(page);
    // The Languages tile's greeting (and, in the header, the language name) is Arabic text on a German page.
    await expect(page.locator('[lang="ar"]').first()).toBeAttached();
    const arabic = await arabicFaceFiles(page);
    expect(arabic.length).toBeGreaterThan(0);
    expect(requested.filter((url) => arabic.includes(url))).toEqual([]);
  });

  test("/ar's stack starts with Plex, Plex is what draws the words, and the tracking is 0", async ({ page }) => {
    const requested = watchFonts(page);
    await page.goto("/ar");
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState("networkidle");

    const read = await page.evaluate(() => {
      const h1 = document.querySelector("h1");
      const body = getComputedStyle(document.body);
      const heading = h1 ? getComputedStyle(h1) : null;
      return {
        body: body.fontFamily,
        h1: heading?.fontFamily ?? "",
        letterSpacing: heading?.letterSpacing ?? "",
        plexLoaded: [...document.fonts].filter((face) => face.family.includes("arabicPlex") && face.status === "loaded").map((face) => face.weight),
      };
    });
    expect(read.body.split(",")[0]?.trim().replace(/["']/g, "")).toMatch(/^arabicPlex$/);
    expect(read.h1.split(",")[0]?.trim().replace(/["']/g, "")).toMatch(/^arabicPlex$/);
    // `letter-spacing: 0em` computes to "normal" or "0px".
    expect(["normal", "0px"]).toContain(read.letterSpacing);
    expect(read.plexLoaded.length).toBeGreaterThan(0);

    // The renderer agrees: the heading's glyphs come from Plex.
    const client = await page.context().newCDPSession(page);
    await client.send("DOM.enable");
    await client.send("CSS.enable");
    const { root } = await client.send("DOM.getDocument");
    const { nodeId } = await client.send("DOM.querySelector", { nodeId: root.nodeId, selector: "h1" });
    const { fonts } = await client.send("CSS.getPlatformFontsForNode", { nodeId });
    expect(fonts.map((font) => font.familyName).join(", ")).toMatch(/IBM Plex Sans Arabic|arabicPlex/i);

    // Each Arabic file the page asked for is listed once (one declaration per file).
    const arabic = await arabicFaceFiles(page);
    const asked = requested.filter((url) => arabic.includes(url));
    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked).size).toBe(asked.length);
  });

  test("a German page keeps its Latin tracking", async ({ page }) => {
    await page.goto("/de");
    const spacing = await page.evaluate(() => {
      const h1 = document.querySelector("h1");
      return h1 ? Number.parseFloat(getComputedStyle(h1).letterSpacing) : Number.NaN;
    });
    expect(spacing).toBeLessThan(0);
  });
});
