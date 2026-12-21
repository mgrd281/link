import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";

import { CHILI_OFFER } from "../src/features/previews/chili";

/**
 * Chili Massage's prepared page (features/previews/chili.ts) on Atelier, like Elijah Buchan's: his portrait opens the
 * page edge to edge on a phone and the booking is its first action. "Massagen & Preise" opens with a film (licensed
 * stock footage, an image block with a moving picture, ADR 0024) without an address, labelled "Symbolvideo" right
 * under it, then the six treatments; no generated documents are offered (a studio, not an application). On a computer
 * the canvas desktop layout (ADR 0093) sets the words beside his photo; Massagen & Preise runs across the canvas under
 * its title, its booking at the end of the title's row, the film and its line in the first five columns and the prices
 * beside them.
 * Every check opens its own context (a phone, or 1440 × 900), so the project's device does not matter; the file's
 * name ends in "-app.spec", so both the desktop and the mobile project run it.
 */

type Locale = "de" | "en" | "ar";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const BOOKING = "https://yipi.life/p/vitaliiquandt";
const FILM = "/media/motion/chili-film.mp4";
const WORDS: Record<Locale, { section: string; alt: string; caption: RegExp; play: string; pause: string }> = {
  de: {
    section: "Massagen & Preise",
    alt: "Kerzen leuchten im Dunkeln, Hände massieren einen geölten Rücken, gerollte Handtücher liegen in einem Holzregal, eine Flamme brennt in einem Glas.",
    caption: /^Symbolvideo: /u,
    play: "Bewegtes Bild abspielen",
    pause: "Bewegtes Bild anhalten",
  },
  en: {
    section: "Massages & prices",
    alt: "Candles glow in the dark, hands massage an oiled back, rolled towels rest in a wooden rack, and a flame burns in a glass.",
    caption: /^Stock footage: /u,
    play: "Play the moving picture",
    pause: "Pause the moving picture",
  },
  ar: {
    section: "أنواع المساج والأسعار",
    alt: "شموع مضاءة في العتمة، ويدان تدلّكان ظهرًا مدهونًا بالزيت، ومناشف ملفوفة على رفّ خشبي، ولهب شمعة داخل كأس زجاجي.",
    caption: /^فيديو تعبيري: /u,
    play: "تشغيل الصورة المتحركة",
    pause: "إيقاف الصورة المتحركة",
  },
};

/** The widths the price list is read at: the narrowest phones, the common ones, and the canvas on a computer. */
const SIZES = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;
/** The words that keep the lymphatic massages from reading as a health claim. */
const WELLNESS: Record<Locale, string> = { de: "Wellness", en: "wellness", ar: "للعناية" };

/** A page at one of SIZES: a phone (touch, 2×) below 1024 px, a computer above. */
async function sized(browser: Browser, size: { width: number; height: number }): Promise<Page> {
  const touch = size.width < 1024 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {};
  const context = await browser.newContext({ viewport: size, reducedMotion: "reduce", ...touch });
  await context.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
  return context.newPage();
}

async function phone(browser: Browser, reducedMotion: "reduce" | "no-preference" = "reduce"): Promise<Page> {
  const context = await browser.newContext({ ...PHONE, reducedMotion });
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

/** The film's frame, its line and the first price row, as the page lays them out (their blocks' wrappers are `contents`). */
const filmBoxes = (page: Page) =>
  page.evaluate(() => {
    const rect = (selector: string) => (document.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null) as DOMRect | null;
    return {
      film: rect('[data-block="film"] [data-picture-clip]'),
      caption: rect('[data-block="film-caption"] p'),
      first: rect('a[data-block="treatment-classic"]'),
      last: rect('a[data-block="treatment-lymph"]'),
      note: rect('[data-block="treatments-note"] p'),
      action: rect('[data-section-action="head"][data-block="treatments"]'),
    };
  });

/** The mean brightness (0 to 255) of an 8 × 8 square of the screen around a point, worked out in the page from a PNG. */
const brightness = async (page: Page, x: number, y: number): Promise<number> => {
  const png = (await page.screenshot({ clip: { x: x - 4, y: y - 4, width: 8, height: 8 } })).toString("base64");
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let sum = 0;
    for (let index = 0; index < pixels.length; index += 4) sum += ((pixels[index] ?? 0) + (pixels[index + 1] ?? 0) + (pixels[index + 2] ?? 0)) / 3;
    return sum / (pixels.length / 4);
  }, png);
};

/** The colour of one CSS pixel of the screen (the mean of its device pixels), worked out in the page from a PNG. */
const pixel = async (page: Page, x: number, y: number): Promise<[number, number, number]> => {
  const png = (await page.screenshot({ clip: { x: Math.floor(x), y: Math.floor(y), width: 1, height: 1 } })).toString("base64");
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    const sum: [number, number, number] = [0, 0, 0];
    for (let index = 0; index < pixels.length; index += 4) for (const channel of [0, 1, 2] as const) sum[channel] += pixels[index + channel] ?? 0;
    const count = pixels.length / 4;
    return [sum[0] / count, sum[1] / count, sum[2] / count] as [number, number, number];
  }, png);
};

/** The WCAG contrast ratio of two sRGB colours (0 to 255 a channel). */
const contrast = (a: readonly number[], b: readonly number[]): number => {
  const luminance = (rgb: readonly number[]) => {
    const [r = 0, g = 0, b = 0] = rgb.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

/** The film's video: whether it plays, what it may load, and how much of it shows over its still. */
const filmVideo = (page: Page) =>
  page.locator('[data-block="film"] video').evaluate((video: HTMLVideoElement) => ({
    paused: video.paused,
    preload: video.getAttribute("preload"),
    muted: video.muted,
    loop: video.loop,
    opacity: getComputedStyle(video).opacity,
  }));

test.describe("Chili Massage's prepared page", () => {
  for (const locale of LOCALES) {
    test(`phones (${locale}): his photo at the top edge to edge, the booking first, the film labelled as stock footage and still with reduced motion, no Lebenslauf, nothing sideways, axe finds nothing`, async ({ browser }) => {
      const page = await phone(browser);
      const hosts = new Set<string>();
      const clips: string[] = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        hosts.add(url.host);
        if (url.pathname.startsWith("/media/motion/")) clips.push(url.pathname);
      });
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
      // The closing band's action is the same booking, so the hero does not repeat it under the links.
      await expect(page.locator("[data-hero-actions]")).toHaveCount(0);
      await expect(page.locator('[data-block="contact"] a').first()).toHaveAttribute("href", BOOKING);

      // Massagen & Preise opens with the film: its still described, its clip from our own server, never fetched
      // before it plays. It is no link (the booking stands in the hero, the bar and every row), and its button is a
      // control of its own, named in the page's language.
      const film = page.locator('[data-block="film"]');
      await expect(film.locator("img")).toHaveAttribute("alt", WORDS[locale].alt);
      await expect(film.locator("img")).toHaveAttribute("src", /ex-film-chili/u);
      await expect(film.locator("video")).toHaveAttribute("src", FILM);
      await expect(film.locator("video")).toHaveAttribute("preload", "none");
      await expect(film.locator("a")).toHaveCount(0);
      const button = film.getByRole("button", { name: WORDS[locale].play, exact: true });
      await expect(button).toHaveCount(1);
      expect(await button.evaluate((element) => element.closest("a") === null)).toBe(true);
      // No drawn card and no row of drawn clips any more.
      await expect(page.locator('[data-block="hot-stone-feature"], [data-own-clip]')).toHaveCount(0);

      // Its line right under it, labelled as stock footage, before the first price row.
      const caption = page.locator('[data-block="film-caption"] p');
      await expect(caption).toHaveText(WORDS[locale].caption);
      const boxes = await filmBoxes(page);
      expect(boxes.film && boxes.caption && boxes.caption.top - boxes.film.bottom).toBeGreaterThanOrEqual(0);
      expect(boxes.film && boxes.caption && boxes.caption.top - boxes.film.bottom).toBeLessThanOrEqual(16);
      expect(boxes.caption && boxes.first && boxes.first.top > boxes.caption.bottom).toBe(true);
      // The film takes the column's width, inside the phone's.
      expect(boxes.film && boxes.film.left >= 0 && boxes.film.right <= 390).toBe(true);
      expect(boxes.film && Math.round(boxes.film.height / boxes.film.width * 100)).toBe(125);

      // In view, with reduced motion it never starts: the still shows and the clip is never asked for.
      await film.locator("[data-picture-clip]").scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      expect(await filmVideo(page)).toMatchObject({ paused: true, preload: "none", opacity: "0" });
      await expect(film.locator("img")).toBeVisible();
      await expect(button).toBeVisible();

      // No icon row under the actions: Instagram is linked twice, each account by its handle in the closing band.
      await expect(page.locator('main a[href^="https://www.instagram.com/"]')).toHaveCount(2);
      // The map's credit stands in words under the map's links, not in the map's own link.
      await expect(page.locator('[data-block="map-credit"]')).toContainText("OpenStreetMap");
      await expect(page.locator('[data-block="map"] a')).not.toContainText("OpenStreetMap");
      // A studio, not an application: no generated Lebenslauf or Anschreiben anywhere on the page.
      await expect(page.locator('a[href$="/cv"], a[href$="/letter"], a[href$="/application"]')).toHaveCount(0);
      // His face opens the page and is not repeated in About.
      await expect(page.locator("main img[src*='chili-portrait']")).toHaveCount(1);

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await page.waitForLoadState("networkidle");
      // Nothing from a third party (GDPR): every request goes to the app itself; the film was never loaded.
      expect([...hosts]).toEqual([new URL(page.url()).host]);
      expect(clips).toEqual([]);
      expect(await axe(page)).toEqual([]);
      await page.context().close();
    });

    test(`phones (${locale}): the film waits until it is in view, then plays silently from our own server, and its button pauses it`, async ({ browser }) => {
      const page = await phone(browser, "no-preference");
      const clips: string[] = [];
      const hosts = new Set<string>();
      page.on("request", (request) => {
        const url = new URL(request.url());
        hosts.add(url.host);
        if (url.pathname.startsWith("/media/motion/")) clips.push(url.pathname);
      });
      await page.goto(`/${locale}/p/chilimassage`);
      await page.waitForLoadState("networkidle");
      // Below the first view it waits: nothing loads, nothing plays.
      expect(await filmVideo(page)).toMatchObject({ paused: true, preload: "none" });
      expect(clips).toEqual([]);

      const film = page.locator('[data-block="film"]');
      await film.locator("[data-picture-clip]").scrollIntoViewIfNeeded();
      await expect.poll(async () => (await filmVideo(page)).paused, { timeout: 15_000 }).toBe(false);
      // Over its still, which it fades into on its first frame.
      await expect.poll(async () => (await filmVideo(page)).opacity).toBe("1");
      expect(await filmVideo(page)).toMatchObject({ muted: true, loop: true });
      expect(clips[0]).toBe(FILM);
      expect([...hosts]).toEqual([new URL(page.url()).host]);

      // WCAG 2.2.2: the visitor can stop it, and start it again.
      await film.getByRole("button", { name: WORDS[locale].pause, exact: true }).click();
      await expect.poll(async () => (await filmVideo(page)).paused).toBe(true);
      await film.getByRole("button", { name: WORDS[locale].play, exact: true }).click();
      await expect.poll(async () => (await filmVideo(page)).paused).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await page.context().close();
    });
  }

  test("the canvas on a computer (de and ar): his photo beside the words, the booking among them, the film with its line under it beside the prices across the canvas, axe finds nothing", async ({ browser }) => {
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

      // Massagen & Preise runs across the canvas under its title (1120 px, x 160-1280), its booking at the end of the
      // title's row; under them the film (4:5) and its line in the first five columns (at the reading start, mirrored
      // in Arabic), and beside them, from the film's top, the six prices in one column over the other seven, the note
      // under them.
      const title = await page.getByRole("heading", { level: 2, name: WORDS[locale].section }).boundingBox();
      const boxes = await filmBoxes(page);
      if (!title || !boxes.film || !boxes.caption || !boxes.first || !boxes.last || !boxes.note || !boxes.action) throw new Error(locale);
      const [start, end] = locale === "ar" ? [1280, 160] : [160, 1280];
      const near = (value: number, target: number) => Math.abs(value - target) <= 1;
      expect(Math.abs(boxes.action.top + boxes.action.height / 2 - (title.y + title.height / 2))).toBeLessThanOrEqual(8);
      expect(near(locale === "ar" ? boxes.action.left : boxes.action.right, end)).toBe(true);
      await expect(page.locator('[data-section-action="foot"][data-block="treatments"]')).toBeHidden();
      expect(boxes.film.top).toBeGreaterThan(title.y + title.height);
      expect(near(locale === "ar" ? boxes.film.right : boxes.film.left, start)).toBe(true);
      expect(Math.round(boxes.film.width)).toBe(453);
      expect(Math.round((boxes.film.height / boxes.film.width) * 100)).toBe(125);
      expect(boxes.caption.top - boxes.film.bottom).toBeGreaterThanOrEqual(0);
      expect(boxes.caption.top - boxes.film.bottom).toBeLessThanOrEqual(16);
      expect(Math.abs(boxes.caption.left - boxes.film.left) <= 1 || Math.abs(boxes.caption.right - boxes.film.right) <= 1).toBe(true);
      expect(boxes.caption.width).toBeLessThanOrEqual(boxes.film.width + 1);
      // Beside the film, level with its top, as far as the canvas's end.
      expect(near(boxes.first.top, boxes.film.top)).toBe(true);
      if (locale === "ar") expect(boxes.first.right).toBeLessThanOrEqual(boxes.film.left - 23);
      else expect(boxes.first.left).toBeGreaterThanOrEqual(boxes.film.right + 23);
      expect(near(locale === "ar" ? boxes.first.left : boxes.first.right, end)).toBe(true);
      expect(near(boxes.last.left, boxes.first.left) && near(boxes.last.width, boxes.first.width)).toBe(true);
      expect(boxes.note.top).toBeGreaterThan(boxes.last.bottom);
      // The column beside the film is no taller than the film and its line by more than a row's height.
      expect(boxes.note.bottom - boxes.caption.bottom).toBeLessThanOrEqual(80);
      await expect(page.locator('[data-block="film-caption"] p')).toHaveText(WORDS[locale].caption);
      await expect(page.locator('[data-block="film"] a')).toHaveCount(0);

      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
      await page.waitForLoadState("networkidle");
      expect(await axe(page)).toEqual([]);
      await context.close();
    }
  });

  test("his photo fades only in its last band on a phone (his crossed arms show, the name overlaps that band), and never on a computer", async ({ browser }) => {
    for (const locale of ["de", "ar"] as const) {
      const page = await phone(browser, "no-preference");
      await page.goto(`/${locale}/p/chilimassage`);
      await expect(page.locator("header img").first()).toHaveJSProperty("complete", true);
      await page.evaluate(() => document.fonts.ready);
      const { photo, name } = await heroBoxes(page);
      if (!photo || !name) throw new Error(locale);
      // The name overlaps the photo's last spacing-6 band (24 px), no more.
      expect(Math.abs(photo.bottom - name.top - 24), locale).toBeLessThanOrEqual(2);
      // His crossed arms, about three quarters down, are drawn whole: his dark shirt and arms, not the page's light colour
      // (the long fade from 45 % left them at about 150 of 255 there).
      expect(await brightness(page, photo.left + photo.width / 2, photo.top + photo.height * 0.72), locale).toBeLessThan(80);
      // The first view still holds the photo, the name and the booking.
      const booking = await page.locator("[data-hero-links] a").first().boundingBox();
      expect(booking && booking.y + booking.height, locale).toBeLessThanOrEqual(844);
      await page.context().close();
    }
    // On a computer the photo stands beside the words and does not fade as the page scrolls.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
    const page = await context.newPage();
    await page.goto("/de/p/chilimassage");
    await page.evaluate(() => window.scrollTo(0, 500));
    await page.waitForTimeout(600);
    expect(await page.locator("[data-desk-hero] header > div").first().evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
    await context.close();
  });

  test("the price list at 320, 360, 375, 390 and 1440 px (de, en, ar): six rows that book him, every line whole, the wellness words visible, each row named with all its prices", async ({ browser }) => {
    for (const locale of LOCALES) {
      for (const size of SIZES) {
        const at = `${locale} ${String(size.width)}`;
        const page = await sized(browser, size);
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        const rows = page.locator('a[data-block^="treatment-"]');
        await expect(rows, at).toHaveCount(6);
        for (const href of await rows.evaluateAll((links) => links.map((link) => link.getAttribute("href")))) expect(href, at).toBe(BOOKING);
        const read = await page.evaluate((wellness) => {
          const inside = (inner: DOMRect, outer: DOMRect) =>
            inner.width > 0 && inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
          return [...document.querySelectorAll<HTMLAnchorElement>('a[data-block^="treatment-"]')].map((row) => {
            const spans = [...row.querySelectorAll("span")];
            // The wellness words: drawn whole, inside the row, the screen and every box on the way that clips.
            let qualifier: boolean | null = null;
            const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const at = node.textContent?.indexOf(wellness) ?? -1;
              if (at < 0) continue;
              const range = document.createRange();
              range.setStart(node, at);
              range.setEnd(node, at + wellness.length);
              const box = range.getBoundingClientRect();
              qualifier = inside(box, new DOMRect(0, 0, window.innerWidth, Number.MAX_SAFE_INTEGER)) && inside(box, row.getBoundingClientRect());
              for (let element = node.parentElement; element && element !== row; element = element.parentElement) {
                const style = getComputedStyle(element);
                if (style.overflowX !== "visible" || style.overflowY !== "visible") qualifier = qualifier && inside(box, element.getBoundingClientRect());
              }
            }
            return {
              id: row.dataset.block ?? "",
              clamped: [row, ...row.querySelectorAll("*")].some((element) => /(^|\s)(\S+:)?line-clamp-/u.test(element.getAttribute("class") ?? "")),
              cut: spans.filter((span) => span.scrollHeight > span.clientHeight + 1 || span.scrollWidth > span.clientWidth + 1).map((span) => span.textContent),
              qualifier,
            };
          });
        }, WELLNESS[locale]);
        for (const row of read) {
          expect(row.clamped, `${at} ${row.id}`).toBe(false);
          expect(row.cut, `${at} ${row.id}`).toEqual([]);
          if (row.id.includes("lymph")) expect(row.qualifier, `${at} ${row.id}`).toBe(true);
        }
        // Nothing runs sideways out of the page.
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), at).toBe(true);
        if (size.width === 390) {
          // Each row is named with every price his listing gives for it (the figures, in any language's setting).
          for (const [id, offer] of Object.entries(CHILI_OFFER)) {
            const euros = [...offer.stated.map(([, , price]) => price), ...Object.values(offer.unstated ?? {})];
            expect(euros.length, id).toBeGreaterThan(0);
            for (const price of euros) await expect(page.locator(`a[data-block="treatment-${id}"]`), `${at} ${id} ${String(price)}`).toHaveAccessibleName(new RegExp(`(^|\\D)${String(price)}(\\D|$)`, "u"));
          }
        }
        await page.context().close();
      }
    }
  });

  test("the price column on the canvas (1440): every row's lines end at the row's end, its right edge in German and its left in Arabic", async ({ browser }) => {
    for (const locale of ["de", "ar"] as const) {
      const page = await sized(browser, { width: 1440, height: 900 });
      await page.goto(`/${locale}/p/chilimassage`);
      await page.evaluate(() => document.fonts.ready);
      const rows = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLAnchorElement>('a[data-block^="treatment-"]')].map((row) => {
          // The row's words (the icon stands after them): the title, then the box of its lines.
          const words = row.querySelector(":scope > span")?.getBoundingClientRect();
          const lines = [...row.querySelectorAll(":scope > span > span:nth-child(2) > span")].map((line) => {
            const range = document.createRange();
            range.selectNodeContents(line);
            const box = range.getBoundingClientRect();
            return { left: box.left, right: box.right };
          });
          return { id: row.dataset.block ?? "", left: words?.left ?? Number.NaN, right: words?.right ?? Number.NaN, lines };
        }),
      );
      expect(rows, locale).toHaveLength(6);
      for (const row of rows) {
        expect(row.lines.length, `${locale} ${row.id}`).toBeGreaterThan(0);
        for (const line of row.lines) {
          const gap = locale === "ar" ? line.left - row.left : row.right - line.right;
          expect(Math.abs(gap), `${locale} ${row.id}`).toBeLessThanOrEqual(2);
        }
      }
      await page.context().close();
    }
  });

  test("the hero's quiet pair: calling him and the way there side by side from 360 px, each at least 44 px, inside the first view at 390 × 844, after the booking", async ({ browser }) => {
    for (const locale of LOCALES) {
      for (const size of SIZES.filter((each) => each.width >= 360)) {
        const at = `${locale} ${String(size.width)}`;
        const page = await sized(browser, size);
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        const pair = page.locator("[data-hero-pair] a");
        await expect(pair, at).toHaveCount(2);
        await expect(pair.first(), at).toHaveAttribute("href", /^tel:\+49/u);
        await expect(pair.nth(1), at).toHaveAttribute("href", /google\.com\/maps\/dir/u);
        const [call, route] = await pair.evaluateAll((links) => links.map((link) => link.getBoundingClientRect().toJSON() as DOMRect));
        if (!call || !route) throw new Error(at);
        expect(Math.abs(call.top - route.top), at).toBeLessThanOrEqual(1);
        expect(Math.min(call.height, route.height), at).toBeGreaterThanOrEqual(44);
        if (size.width === 390) {
          for (const box of [call, route]) expect(box.left >= 0 && box.right <= 390 && box.top >= 0 && box.bottom <= 844, at).toBe(true);
        }
        // The booking is the first link after the preview's badge: the pair follows it.
        const first = await page.evaluate(() => {
          const badge = document.querySelector("[data-preview-badge]");
          if (!badge) return "no badge";
          const after = [...document.querySelectorAll("a[href]")].find((link) => !badge.contains(link) && badge.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING);
          return after?.getAttribute("href") ?? null;
        });
        expect(first, at).toBe(BOOKING);
        await page.context().close();
      }
    }
  });

  test("the film: a 720 × 900 file of at most 1.2 MB, a frame with a fill before its still arrives, and a white focus ring on its button, at least 3 : 1 against the film beside it", async ({ browser, request }) => {
    const file = await request.get(FILM);
    expect(file.status()).toBe(200);
    expect((await file.body()).length).toBeLessThanOrEqual(1_200_000);
    for (const locale of ["de", "ar"] as const) {
      const page = await phone(browser);
      await page.goto(`/${locale}/p/chilimassage`);
      const film = page.locator('[data-block="film"]');
      const frame = film.locator("[data-picture-clip]");
      // Until the still arrives, the frame is a picture's place in a fill of its own, not a hole in the page.
      expect(await frame.evaluate((element) => getComputedStyle(element).backgroundColor), locale).not.toBe("rgba(0, 0, 0, 0)");
      await frame.scrollIntoViewIfNeeded();
      await expect(film.locator("img")).toHaveJSProperty("complete", true);
      expect(await film.locator("video").evaluate((video: HTMLVideoElement) => [video.videoWidth, video.readyState]), locale).toEqual([0, 0]);
      // Reached by the keyboard, the button shows its ring: white, on the dark film (the page's pine ring was 2.9 : 1).
      const button = film.getByRole("button", { name: WORDS[locale].play, exact: true });
      for (let step = 0; step < 80 && !(await button.evaluate((element) => element === document.activeElement)); step += 1) await page.keyboard.press("Tab");
      expect(await button.evaluate((element) => element.matches(":focus-visible")), locale).toBe(true);
      await frame.evaluate((element) => element.scrollIntoView({ block: "center" }));
      const ring = await button.evaluate((element) => {
        const style = getComputedStyle(element);
        return { color: style.outlineColor, width: parseFloat(style.outlineWidth), offset: parseFloat(style.outlineOffset), box: element.getBoundingClientRect().toJSON() as DOMRect };
      });
      expect(ring.color, locale).toBe("rgb(255, 255, 255)");
      // Sampled on the screen: the ring's middle above the button, and the film 3 px beyond the ring.
      const x = ring.box.left + ring.box.width / 2;
      const onRing = await pixel(page, x, ring.box.top - ring.offset - ring.width / 2);
      const beside = await pixel(page, x, ring.box.top - ring.offset - ring.width - 3);
      expect(contrast(onRing, beside), `${locale}: ${onRing.join(",")} on ${beside.join(",")}`).toBeGreaterThanOrEqual(3);
      await page.context().close();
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
