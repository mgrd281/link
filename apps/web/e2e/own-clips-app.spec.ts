import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * BUCHAN's own clips in Elijah Buchan's Shop (ADR 0094): three shop videos in a row under the rain card, served by
 * Linkyo from /media/motion. Each loops silently once it is in view, over its first frame, with a button that pauses
 * it; visitors who prefer less motion get the still. On a phone's window each plays its smaller file (H1). Each one's
 * words lead to the product it shows. Nothing loads from elsewhere, so no privacy notice is needed for them. In de, en
 * and ar; on the canvas the clips stand on the products' four columns.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const PATH = (locale: Locale) => `/${locale}/p/elijahbuchan`;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const CLIPS = ["buchan-rain", "buchan-puffer", "buchan-fleece"] as const;
const PRODUCTS = ["water-reactive-cheetah-rain-jacket-pink", "water-reactive-cheetah-puffer-brown", "reversible-buchan-fleece-brown-black"] as const;
/** `pause` and `play` name the first clip's button: each one is named for its place in the row (creator.clipPause). */
const WORDS: Record<Locale, { row: string; pause: string; play: string; titles: string[] }> = {
  en: { row: "Clips, scrollable row", pause: "Pause video 1", play: "Play video 1", titles: ["Pink Rain Jacket in the rain", "Brown Puffer in the rain", "Reversible Fleece, both sides"] },
  de: { row: "Clips, scrollbare Reihe", pause: "Video 1 anhalten", play: "Video 1 abspielen", titles: ["Rosa Regenjacke im Regen", "Braune Pufferjacke im Regen", "Wende-Fleece, beide Seiten"] },
  ar: { row: "مقاطع، صف قابل للتمرير", pause: "إيقاف الفيديو 1", play: "تشغيل الفيديو 1", titles: ["سترة المطر الوردية تحت المطر", "البافر البني تحت المطر", "فليس بوجهين: وجه مقاوم للماء"] },
};

/** Each clip's video: its address, whether it plays, and how far it is. */
const videos = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLVideoElement>("[data-own-clip] video")].map((video) => ({ src: video.getAttribute("src"), paused: video.paused, muted: video.muted, loop: video.loop, time: video.currentTime })),
  );

for (const locale of LOCALES) {
  test(`${locale}: three clips under the rain card, from our own server, playing silently once in view`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const outside = new Set<string>();
    page.on("request", (request) => {
      const host = new URL(request.url()).hostname;
      if (host !== "localhost" && host !== "127.0.0.1") outside.add(host);
    });
    await page.goto(PATH(locale));
    const row = page.getByRole("region", { name: WORDS[locale].row, exact: true });
    await expect(row).toHaveCount(1);
    // Under the rain card, before the products.
    const order = await page.evaluate(() => {
      const top = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().top ?? -1;
      return { card: top("[data-block='rain-test']"), clips: top("[data-own-clip]"), products: top("[data-block='product-rain-jacket']") };
    });
    expect(order.card).toBeLessThan(order.clips);
    expect(order.clips).toBeLessThan(order.products);
    // Nothing plays before it is in view.
    expect((await videos(page)).every((video) => video.paused)).toBe(true);
    await row.scrollIntoViewIfNeeded();
    await expect.poll(async () => (await videos(page)).filter((video) => !video.paused).length).toBeGreaterThanOrEqual(2);
    const shown = await videos(page);
    expect(shown.map((video) => video.src)).toEqual(CLIPS.map((key) => `/media/motion/${key}-phone.mp4`));
    expect(shown.every((video) => video.muted && video.loop)).toBe(true);
    // Each file answers from our own server as a video.
    for (const file of CLIPS.flatMap((key) => [key, `${key}-phone`])) {
      const response = await page.request.get(`/media/motion/${file}.mp4`);
      expect(response.status(), file).toBe(200);
      expect(response.headers()["content-type"], file).toContain("video/mp4");
    }
    // The words lead to the product each shows.
    const links = row.locator("a");
    await expect(links).toHaveCount(3);
    for (const [index, product] of PRODUCTS.entries()) {
      await expect(links.nth(index)).toHaveAttribute("href", `https://buchan.store/products/${product}`);
      await expect(links.nth(index)).toContainText(WORDS[locale].titles[index] ?? "");
    }
    // Nothing from elsewhere, and no privacy notice for them.
    expect([...outside]).toEqual([]);
    await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
    const results = await new AxeBuilder({ page }).include("[data-block='shop-clips']").withTags(WCAG).analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });

  test(`${locale}: a button pauses a clip and plays it again, and less motion keeps the still`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PATH(locale));
    const row = page.getByRole("region", { name: WORDS[locale].row, exact: true });
    await row.scrollIntoViewIfNeeded();
    const first = page.locator("[data-own-clip]").first();
    await expect.poll(async () => (await videos(page))[0]?.paused).toBe(false);
    await first.getByRole("button", { name: WORDS[locale].pause, exact: true }).click();
    await expect.poll(async () => (await videos(page))[0]?.paused).toBe(true);
    await first.getByRole("button", { name: WORDS[locale].play, exact: true }).click();
    await expect.poll(async () => (await videos(page))[0]?.paused).toBe(false);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(PATH(locale));
    await page.getByRole("region", { name: WORDS[locale].row, exact: true }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    expect((await videos(page)).every((video) => video.paused)).toBe(true);
    // The still (its first frame) is there, described.
    await expect(page.locator("[data-own-clip] img").first()).toHaveAttribute("alt", /.+/);
  });
}

test("on the canvas the clips stand on the products' columns", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH("de"));
  await page.locator("[data-own-clip]").first().scrollIntoViewIfNeeded();
  const boxes = await page.evaluate(() => ({
    clips: [...document.querySelectorAll("[data-own-clip]")].map((element) => element.getBoundingClientRect().toJSON() as DOMRect),
    products: [...document.querySelectorAll("[data-block^='product-'] > a")].map((element) => element.getBoundingClientRect().toJSON() as DOMRect),
  }));
  expect(boxes.clips).toHaveLength(3);
  expect(boxes.products.length).toBeGreaterThanOrEqual(3);
  boxes.clips.forEach((clip, index) => {
    const product = boxes.products[index];
    expect(Math.abs(clip.x - (product?.x ?? 0))).toBeLessThanOrEqual(2);
    expect(Math.abs(clip.width - (product?.width ?? 0))).toBeLessThanOrEqual(3);
  });
});
