import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Chili Massage's prepared page (features/previews/chili.ts) on Atelier, like Elijah Buchan's: his portrait opens the
 * page edge to edge on a phone, the booking is its first action, a feature card with the drawn scene opens the prices
 * and three drawn clips follow it, and no generated documents are offered (a studio, not an application). On a
 * computer the canvas desktop layout (ADR 0093) sets the words beside his photo and the price list in two columns.
 * Every check opens its own context (a phone, or 1440 × 900), so the project's device does not matter: the file's
 * name ends in "review.spec", so the config runs it in the review project, not in desktop (`--project review`). With
 * reduced motion the clips never start and their stills stay.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const LOCALES = ["de", "en", "ar"] as const;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const BOOKING = "https://yipi.life/p/vitaliiquandt";
const CLIPS = ["chili-stones", "chili-candles", "chili-bowl"] as const;

async function phone(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ...PHONE, reducedMotion: "reduce" });
  await context.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
  return context.newPage();
}

const axe = async (page: Page) => (await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`);

/** The hero's photo (its frame) and the h1, as the page lays them out. */
const heroBoxes = (page: Page) =>
  page.evaluate(() => {
    const rect = (element: Element | null | undefined) => (element ? element.getBoundingClientRect().toJSON() : null) as DOMRect | null;
    const photo = document.querySelector("[data-desk-hero] header > div");
    return { photo: rect(photo), src: photo?.querySelector("img")?.getAttribute("src") ?? null, name: rect(document.querySelector("h1")) };
  });

test.describe("Chili Massage's prepared page", () => {
  for (const locale of LOCALES) {
    test(`phones (${locale}): his photo at the top edge to edge, the booking first, three drawn clips that wait with reduced motion, no Lebenslauf, nothing sideways, axe finds nothing`, async ({ browser }) => {
      const page = await phone(browser);
      const hosts = new Set<string>();
      page.on("request", (request) => hosts.add(new URL(request.url()).host));
      await page.goto(`/${locale}/p/chilimassage`);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chili Massage");

      // His portrait opens the page: from the top edge, the phone's whole width, above the name.
      const hero = await heroBoxes(page);
      expect(hero.photo?.x).toBe(0);
      expect(hero.photo?.y).toBe(0);
      expect(hero.photo?.width).toBe(390);
      expect(hero.src).toMatch(/chili-portrait/u);
      expect(hero.photo && hero.name && hero.photo.top < hero.name.top).toBe(true);

      // The booking is the page's first action under his words, filled, then calling him and the way there.
      const actions = page.locator("[data-hero-links] a");
      await expect(actions.first()).toHaveAttribute("href", BOOKING);
      await expect(actions.nth(1)).toHaveAttribute("href", /^tel:\+49/u);
      await expect(actions.nth(2)).toHaveAttribute("href", /google\.com\/maps\/dir/u);
      const booking = await actions.first().boundingBox();
      expect(booking && booking.y + booking.height).toBeLessThanOrEqual(844);

      // Massagen & Preise opens with the feature card: the drawn scene, to the booking, before the clips.
      const feature = page.locator('[data-block="hot-stone-feature"] a');
      await expect(feature).toHaveAttribute("href", BOOKING);
      await expect(feature.locator("img")).toHaveAttribute("src", /ex-chili-scene/u);
      expect(await feature.evaluate((card) => Boolean(card.compareDocumentPosition(document.querySelector("[data-own-clip]") as Node) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
      // No icon row under the actions: Instagram is linked twice, each account by its handle in Kontakt & mehr.
      await expect(page.locator('main a[href^="https://www.instagram.com/"]')).toHaveCount(2);
      // The map's credit stands in words under the map's links, not in the map's own link.
      await expect(page.locator('[data-block="map-credit"]')).toContainText("OpenStreetMap");
      await expect(page.locator('[data-block="map"] a')).not.toContainText("OpenStreetMap");

      // The three drawn clips, his page's own: never fetched before they play, and with reduced motion they never start.
      const clips = page.locator("[data-own-clip] video");
      await expect(clips).toHaveCount(3);
      for (const [index, key] of CLIPS.entries()) {
        const video = clips.nth(index);
        await expect(video).toHaveAttribute("src", `/media/motion/${key}.mp4`);
        await expect(video).toHaveAttribute("preload", "none");
      }
      await page.locator("[data-own-clip]").first().scrollIntoViewIfNeeded();
      expect(await clips.evaluateAll((videos) => videos.every((video) => (video as HTMLVideoElement).paused))).toBe(true);
      // Each clip's words lead to the booking.
      for (const index of [0, 1, 2]) await expect(page.locator("[data-own-clip] + a").nth(index)).toHaveAttribute("href", BOOKING);

      // A studio, not an application: no generated Lebenslauf or Anschreiben anywhere on the page.
      await expect(page.locator('a[href$="/cv"], a[href$="/letter"], a[href$="/application"]')).toHaveCount(0);
      // His face opens the page and is not repeated in About.
      await expect(page.locator("main img[src*='chili-portrait']")).toHaveCount(1);

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await page.waitForLoadState("networkidle");
      // Nothing from a third party (GDPR): every request goes to the app itself.
      expect([...hosts]).toEqual([new URL(page.url()).host]);
      expect(await axe(page)).toEqual([]);
      await page.context().close();
    });
  }

  test("the canvas on a computer (de and ar): his photo beside the words, the booking among them, axe finds nothing", async ({ browser }) => {
    for (const locale of ["de", "ar"] as const) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      await context.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
      const page = await context.newPage();
      await page.goto(`/${locale}/p/chilimassage`);
      const hero = await heroBoxes(page);
      expect(hero.src).toMatch(/chili-portrait/u);
      // Side by side: the photo level with the name, at the far side of it (the end side, mirrored in Arabic).
      expect(hero.photo && hero.name && hero.photo.top < hero.name.bottom && hero.photo.bottom > hero.name.top).toBe(true);
      if (locale === "ar") expect(hero.photo && hero.name && hero.photo.right <= hero.name.left).toBe(true);
      else expect(hero.photo && hero.name && hero.photo.left >= hero.name.right).toBe(true);
      // The whole photo and the booking in the first view.
      expect(hero.photo?.bottom ?? Infinity).toBeLessThanOrEqual(900);
      const booking = await page.locator("[data-hero-links] a").first().boundingBox();
      expect(booking && booking.y + booking.height).toBeLessThanOrEqual(900);
      // The price list takes the canvas in two columns: the first two rows side by side (mirrored in Arabic), the
      // note under them.
      const classic = await page.locator('[data-block="treatment-classic"] a').boundingBox();
      const back = await page.locator('[data-block="treatment-back"] a').boundingBox();
      expect(classic && back && Math.abs(classic.y - back.y)).toBe(0);
      if (locale === "ar") expect(classic && back && back.x + back.width <= classic.x).toBe(true);
      else expect(classic && back && classic.x + classic.width <= back.x).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
      await page.waitForLoadState("networkidle");
      expect(await axe(page)).toEqual([]);
      await context.close();
    }
  });

  test("its document addresses answer 404, in German and English", async ({ request }) => {
    for (const locale of ["de", "en"] as const) {
      for (const kind of ["cv", "letter", "application"] as const) {
        expect((await request.get(`/${locale}/p/chilimassage/${kind}`)).status(), `${locale}/${kind}`).toBe(404);
      }
    }
  });
});
