import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Chili Massage's prepared page (features/previews/chili.ts) on Laufbahn, like Sevag's: the ink head with his
 * figures, the drawn hot-stone clip in the plate (page-only, its first frame as the still), his portrait in About,
 * and no generated documents (a studio, not an application). Runs in the desktop project; phone checks open their
 * own phone-sized context. With reduced motion the clip never starts and its still stays.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const LOCALES = ["de", "en", "ar"] as const;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

async function phone(browser: Browser, reducedMotion: "reduce" | "no-preference" = "reduce"): Promise<Page> {
  const context = await browser.newContext({ ...PHONE, reducedMotion });
  await context.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
  return context.newPage();
}

const axe = async (page: Page) => (await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`);

test.describe("Chili Massage's prepared page", () => {
  for (const locale of LOCALES) {
    test(`phones (${locale}): the drawn clip's still in an edge-to-edge plate, the clip waits with reduced motion, figures as numbers, no Lebenslauf, nothing sideways, axe finds nothing`, async ({ browser }) => {
      const page = await phone(browser);
      const hosts = new Set<string>();
      page.on("request", (request) => hosts.add(new URL(request.url()).host));
      await page.goto(`/${locale}/p/chilimassage`);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chili Massage");

      const plate = page.locator("[data-hero-plate]");
      const box = await plate.boundingBox();
      expect(box?.x).toBe(0);
      expect(box?.width).toBe(390);
      expect(await plate.locator("img").first().getAttribute("src")).toMatch(/ex-clip-chili-massage/u);
      // The clip is his page's own, never fetched before it plays, and with reduced motion it never starts.
      const video = plate.locator("video");
      await expect(video).toHaveAttribute("src", "/media/motion/chili-massage.mp4");
      await expect(video).toHaveAttribute("preload", "none");
      expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
      await expect(plate.getByRole("button")).toBeVisible();

      // "ab 39 €", "bis 20 km", "6 Sprachen": three numbers standing level.
      const figures = page.locator("[data-lb-head] dl");
      await expect(figures).toContainText("39");
      await expect(figures).toContainText("20");
      await expect(figures).toContainText("6");

      // A studio, not an application: no generated Lebenslauf or Anschreiben anywhere on the page.
      await expect(page.locator('a[href$="/cv"], a[href$="/letter"], a[href$="/application"]')).toHaveCount(0);
      // His portrait beside his facts in About.
      expect(await page.locator("[data-about-portrait] img").first().getAttribute("src")).toMatch(/chili-portrait/u);

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await page.waitForLoadState("networkidle");
      // Nothing from a third party (GDPR): every request goes to the app itself.
      expect([...hosts]).toEqual([new URL(page.url()).host]);
      expect(await axe(page)).toEqual([]);
      await page.context().close();
    });
  }

  test("the wide canvas (de and ar): the plate beside the name, axe finds nothing", async ({ browser }) => {
    for (const locale of ["de", "ar"] as const) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      await page.goto(`/${locale}/p/chilimassage`);
      const plate = await page.locator("[data-hero-plate]").boundingBox();
      const name = await page.getByRole("heading", { level: 1 }).boundingBox();
      expect(plate && name && plate.y < name.y + name.height).toBe(true);
      expect(await page.locator("[data-hero-plate] img").first().getAttribute("src")).toMatch(/ex-clip-chili-massage/u);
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
