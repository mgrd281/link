import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

/**
 * An image block's moving picture (ADR 0024) in a browser: the Poster sample with one after its tour
 * (`/<locale>/directions/poster?chrome=0&page=picture-clip`, features/directions/poster/sample-picture-clip.ts), the
 * only page in the repository that carries one since Chili Massage's film gave way to his row of clips. On a phone in
 * German and Arabic: below the first view it loads nothing; in view it plays muted and looped from our own server over
 * its still; its button pauses and plays it (WCAG 2.2.2); with reduced motion it keeps its still and loads nothing; its
 * button's focus ring has two tones, white outside and ink inside, one of them 3 : 1 against the clip all round (WCAG
 * 1.4.11, technique C40). Demo build, desktop and mobile.
 */

const LOCALES = ["de", "ar"] as const;
type Locale = (typeof LOCALES)[number];
const MESSAGES = { de, ar } as const;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
/** The clip's smaller file: every window here is a phone's. */
const CLIP = "/media/motion/lina-phone.mp4";
const PAGE = (locale: Locale) => `/${locale}/directions/poster?chrome=0&page=picture-clip`;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function phone(browser: Browser, reducedMotion: "reduce" | "no-preference"): Promise<Page> {
  const context = await browser.newContext({ ...PHONE, reducedMotion });
  await context.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
  return context.newPage();
}

/** The block's video: whether it plays, what it may load, and how much of it shows over its still. */
const video = (page: Page) =>
  page.locator('[data-block="picture-clip"] video').evaluate((element: HTMLVideoElement) => ({
    paused: element.paused,
    muted: element.muted,
    loop: element.loop,
    preload: element.preload,
    opacity: getComputedStyle(element).opacity,
  }));

/** WCAG contrast of two sRGB colours. */
const contrast = (a: readonly number[], b: readonly number[]): number => {
  const luminance = (rgb: readonly number[]) => {
    const [r = 0, g = 0, bl = 0] = rgb.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
};

test.describe("an image block's moving picture", () => {
  for (const locale of LOCALES) {
    const words = MESSAGES[locale].creator;

    test(`phones (${locale}): it waits until it is in view, then plays silently from our own server over its still, and its button pauses it`, async ({ browser }) => {
      const page = await phone(browser, "no-preference");
      const clips: string[] = [];
      const hosts = new Set<string>();
      page.on("request", (request) => {
        const url = new URL(request.url());
        hosts.add(url.host);
        if (url.pathname.startsWith("/media/motion/")) clips.push(url.pathname);
      });
      await page.goto(PAGE(locale));
      await page.waitForLoadState("networkidle");
      const block = page.locator('[data-block="picture-clip"]');
      await expect(block.locator("[data-picture-clip]")).toHaveCount(1);
      // Below the first view it waits: nothing loads, nothing plays.
      expect(await block.locator("[data-picture-clip]").evaluate((element) => element.getBoundingClientRect().top), locale).toBeGreaterThan(844);
      expect(await video(page)).toMatchObject({ paused: true, preload: "none" });
      expect(clips).toEqual([]);

      await block.locator("[data-picture-clip]").scrollIntoViewIfNeeded();
      await expect.poll(async () => (await video(page)).paused, { timeout: 15_000 }).toBe(false);
      // Over its still, which it fades into on its first frame.
      await expect.poll(async () => (await video(page)).opacity).toBe("1");
      expect(await video(page)).toMatchObject({ muted: true, loop: true });
      await expect(block.locator("img")).toHaveJSProperty("complete", true);
      expect(clips[0]).toBe(CLIP);
      expect([...hosts]).toEqual([new URL(page.url()).host]);

      // WCAG 2.2.2: the visitor can stop it, and start it again.
      await block.getByRole("button", { name: words.motionPause, exact: true }).click();
      await expect.poll(async () => (await video(page)).paused).toBe(true);
      await block.getByRole("button", { name: words.motionPlay, exact: true }).click();
      await expect.poll(async () => (await video(page)).paused).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
      await page.context().close();
    });

    test(`phones (${locale}): with reduced motion it keeps its still, loads nothing, and its button's two-tone focus ring stands 3 : 1 against the clip all round`, async ({ browser }) => {
      const page = await phone(browser, "reduce");
      const clips: string[] = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname.startsWith("/media/motion/")) clips.push(url.pathname);
      });
      await page.goto(PAGE(locale));
      const block = page.locator('[data-block="picture-clip"]');
      const frame = block.locator("[data-picture-clip]");
      await frame.scrollIntoViewIfNeeded();
      await expect(block.locator("img")).toHaveJSProperty("complete", true);
      await page.waitForTimeout(1_000);
      expect(await video(page)).toMatchObject({ paused: true, opacity: "0" });
      expect(clips).toEqual([]);
      // The still carries the description.
      await expect(block.locator("img")).toHaveAttribute("alt", /^(Video: |فيديو: )/u);

      const button = block.getByRole("button", { name: words.motionPlay, exact: true });
      for (let step = 0; step < 80 && !(await button.evaluate((element) => element === document.activeElement)); step += 1) await page.keyboard.press("Tab");
      expect(await button.evaluate((element) => element.matches(":focus-visible")), locale).toBe(true);
      await frame.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(300);
      const ring = await button.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          outline: style.outlineColor,
          width: parseFloat(style.outlineWidth),
          offset: parseFloat(style.outlineOffset),
          border: style.borderTopColor,
          borderWidth: parseFloat(style.borderTopWidth),
          box: element.getBoundingClientRect().toJSON() as DOMRect,
        };
      });
      // White outside, ink inside, each the focus width, the outline right on the border (focus-ring-duo).
      expect(ring.outline, locale).toBe("rgb(255, 255, 255)");
      expect(ring.border, locale).toBe("rgb(10, 10, 11)");
      expect([ring.width, ring.borderWidth, ring.offset], locale).toEqual([2, 2, 0]);
      // Sampled on a 2× screenshot at every 10°: the outline's middle, the border's middle, and the clip 4 px beyond.
      const margin = 14;
      const origin = { x: Math.floor(ring.box.left) - margin, y: Math.floor(ring.box.top) - margin };
      const size = Math.ceil(ring.box.width) + 2 * margin + 1;
      const png = (await page.screenshot({ clip: { ...origin, width: size, height: size } })).toString("base64");
      const radius = ring.box.width / 2;
      const samples = await page.evaluate(
        async ({ data, centre, size, radii }) => {
          const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("no canvas");
          context.drawImage(bitmap, 0, 0);
          const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
          const scale = bitmap.width / size;
          const at = (r: number, degrees: number): [number, number, number] => {
            const angle = (degrees * Math.PI) / 180;
            const index = (Math.floor((centre.y + r * Math.sin(angle)) * scale) * bitmap.width + Math.floor((centre.x + r * Math.cos(angle)) * scale)) * 4;
            return [pixels[index] ?? 0, pixels[index + 1] ?? 0, pixels[index + 2] ?? 0];
          };
          return Array.from({ length: 36 }, (_, step) => ({ angle: step * 10, outer: at(radii.outer, step * 10), inner: at(radii.inner, step * 10), beside: at(radii.beside, step * 10) }));
        },
        {
          data: png,
          centre: { x: ring.box.left + radius - origin.x, y: ring.box.top + radius - origin.y },
          size,
          radii: { outer: radius + ring.offset + ring.width / 2, inner: radius - ring.borderWidth / 2, beside: radius + ring.offset + ring.width + 4 },
        },
      );
      for (const sample of samples) {
        const where = `${locale} ${String(sample.angle)}°: ${sample.outer.join(",")} | ${sample.inner.join(",")} on ${sample.beside.join(",")}`;
        // Both tones drawn all round, 9 : 1 apart, and one of them at least 3 : 1 against the clip beside the ring.
        expect(contrast(sample.outer, sample.inner), where).toBeGreaterThanOrEqual(9);
        expect(Math.max(contrast(sample.outer, sample.beside), contrast(sample.inner, sample.beside)), where).toBeGreaterThanOrEqual(3);
      }
      await page.context().close();
    });
  }
});
