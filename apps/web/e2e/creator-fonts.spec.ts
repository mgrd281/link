import { expect, test } from "@playwright/test";

/**
 * The typefaces of a creator's page (D4 item 4). A page loads the faces of its own look: Geist Mono, 71 KB, used to come
 * for a clip's "1:23", and Geist for every page, asked for by the shared layout.
 *
 * Lou's example stands under Linkyo's own label, which is set in Geist: that one file stays. Her page at an address of
 * her own carries no label and no Geist (e2e/creator-live-real.spec.ts, with the local database).
 */
const PAGE = "/de/p/lou-ferreira";
/** Measured 154,512 B: Geist 69,488, Playfair Display 38,404, Lato 400 and 700 46,620. */
const LIMIT = 160_000;

test(`${PAGE} loads the faces of its look, no Geist Mono, at most ${String(LIMIT)} bytes`, async ({ page }) => {
  const fonts = new Map<string, Promise<number>>();
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.endsWith(".woff2")) fonts.set(pathname.split("/").at(-1) ?? "", response.body().then((body) => body.length));
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(PAGE);
  await page.waitForLoadState("networkidle");
  // To the end and back: a part that is laid out late may bring a face with it.
  await page.evaluate(async () => {
    for (let top = 0; top < document.documentElement.scrollHeight; top += window.innerHeight) {
      window.scrollTo(0, top);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }
  });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);

  const names = [...fonts.keys()].sort();
  expect(names.filter((name) => /geist.?mono/i.test(name)), "no monospace face").toEqual([]);
  expect(names.some((name) => /playfair/i.test(name)), `the look's own face: ${names.join(", ")}`).toBe(true);
  const sizes = await Promise.all(fonts.values());
  const total = sizes.reduce((sum, size) => sum + size, 0);
  expect(total, `${names.join(", ")}: ${sizes.join(" + ")}`).toBeLessThanOrEqual(LIMIT);
  // The page is really drawn with them (no request, no bytes would pass the line above as well).
  const name = page.locator("h1").first();
  expect(await name.evaluate((heading) => document.fonts.check(`700 32px ${getComputedStyle(heading).fontFamily.split(",")[0] ?? ""}`))).toBe(true);
});
