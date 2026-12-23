import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

import { CHILI_CLIPS, CHILI_OFFER, chiliAbout, chiliAr, chiliDe, chiliEn, chiliHours } from "../src/features/previews/chili";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

/**
 * Chili Massage's prepared page (features/previews/chili.ts) on Atelier, like Elijah Buchan's: his portrait opens the
 * page edge to edge on a phone and the booking is its first link. On desktop the three section links precede
 * the preview badge. "Massagen & Preise" starts with the venue selector and the six treatments.
 * Three clips close the section with a shared "Symbolvideos" caption (ADR 0094). No generated documents
 * are offered (a studio, not an application). On a computer the canvas desktop layout (ADR 0093) sets the words beside
 * his photo; Massagen & Preise runs across the canvas under its title, its booking at the end of the title's row, the
 * prices in two columns, then three clips in thirds of the canvas with their caption under them.
 * Every check opens its own context (a phone, or 1440 × 900), so the project's device does not matter; the file's
 * name ends in "-app.spec", so both the desktop and the mobile project run it.
 */

type Locale = "de" | "en" | "ar";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const BOOKING = "https://yipi.life/p/vitaliiquandt";
const BOOKING_LABELS = {
  de: { hero: "Termin online buchen", short: "Online buchen" },
  en: { hero: "Book online", short: "Book online" },
  ar: { hero: "احجز موعدًا عبر الإنترنت", short: "احجز موعدًا" },
};
const REVIEWS_URL = "https://www.google.com/maps/place//data=!4m4!3m3!1s0x47b18f4a4080cc39:0x57962bcd2d9e1bb8!9m1!1b1";
const RATING_COUNT = {
  de: "58 Rezensionen auf Google Maps",
  en: "58 reviews on Google Maps",
  ar: "58 تقييمًا على خرائط Google",
};
const MONTHLY = {
  de: { title: "Monatsabo", details: "1 Massage pro Monat · 60 Min. im Studio", price: "62,10 €", regular: "69 €", saving: "6,90 €", action: "Abo anfragen" },
  en: { title: "Monthly plan", details: "1 massage per month · 60 min in the studio", price: "€62.10", regular: "€69", saving: "€6.90", action: "Ask about the plan" },
  ar: { title: "اشتراك شهري", details: "جلسة مساج واحدة شهريًا · 60 دقيقة في الاستوديو", price: "62.10 €", regular: "69 €", saving: "6.90 €", action: "استفسر عن الاشتراك" },
};
/** Yipi's entries in display order. A home visit uses the same service as the corresponding studio length. */
const SERVICES = [
  ["classic", 60, "f5bdf699ac3b4399b63f8a6ed590731b"],
  ["classic", 90, "77486b5261cc4514af9032829c997d71"],
  ["back", 30, "069f65e3a58c4ecd867b9c432716a0e9"],
  ["back", 60, "3976ba4801cb46f7ae10c043d57e08e1"],
  ["hot-stone", null, "b18b985efbc243508433461cff87a10a"],
  ["lomi-lomi", 60, "06f7d6d4e8b1412f81183307166610bd"],
  ["lomi-lomi", 90, "72c4fb429ed34a069786af35a8c9203d"],
  ["brazilian-lymph", null, "9f718d98e03c42d89b8af25fc68c0055"],
  ["lymph", null, "88180dad66b54b5aa49fc363040ed60d"],
  ["lymph", 90, "ee39d1c4f58e438ea397ddd54c18df4c"],
] as const;
const RATES = SERVICES.flatMap(([id, minutes, service]) =>
  (["studio", "visit"] as const).flatMap((place) => {
    const offer = CHILI_OFFER[id];
    const euros = minutes === null ? offer.unstated?.[place] : offer.stated.find(([length, where]) => length === minutes && where === place)?.[2];
    if (euros === undefined) return [];
    const step = place === "studio" ? `date?serviceId=${service}&serviceLocationType=STUDIO` : `location?serviceId=${service}`;
    return [{ block: `treatment-${id}`, minutes, place, euros, href: `${BOOKING}/booking/${step}` }];
  }),
);

/** The three clips' files, in the row's order (oil, stones, calm). */
const CLIPS = CHILI_CLIPS.map((clip) => `/media/motion/${clip.key}.mp4`);
const WORDS: Record<Locale, { section: string; row: string; caption: RegExp }> = {
  de: { section: "Massagen & Preise", row: "Clips, scrollbare Reihe", caption: /^Symbolvideos: /u },
  en: { section: "Massages & prices", row: "Clips, scrollable row", caption: /^Stock footage: /u },
  ar: { section: "أنواع المساج والأسعار", row: "مقاطع، صف قابل للتمرير", caption: /^فيديوهات تعبيرية: /u },
};
/** Each clip's button, named for its place in the row (1 to 3): "Video 2 abspielen", "Pause video 2". */
const BUTTON = (locale: Locale, verb: "play" | "pause", position: number) =>
  ({ de, en, ar })[locale].creator[verb === "play" ? "clipPlay" : "clipPause"].replace("{position}", String(position));
/** Each still's description and the shared stock-footage caption, from the prepared page. */
const ITEMS = Object.fromEntries(
  (
    [
      ["de", chiliDe],
      ["en", chiliEn],
      ["ar", chiliAr],
    ] as const
  ).map(([locale, page]) => {
    const row = page.blocks.find((block) => block.id === "clips");
    const caption = page.blocks.find((block) => block.id === "clips-caption");
    if (row?.type !== "shorts" || caption?.type !== "text") throw new Error(locale);
    return [locale, { alts: row.items.map((item) => item.poster.alt), caption: caption.text }];
  }),
) as Record<Locale, { alts: string[]; caption: string }>;
/** An MP4 request: what loading a clip asks for (its still comes through the image optimizer). */
const isClip = (url: URL) => url.pathname.startsWith("/media/motion/") && url.pathname.endsWith(".mp4");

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

/** The clips' frames, their shared caption, the price rows and the next section, as the page lays them out (their blocks' wrappers are `contents`). */
const clipBoxes = (page: Page) =>
  page.evaluate(() => {
    const box = (element: Element) => element.getBoundingClientRect().toJSON() as DOMRect;
    const rect = (selector: string) => {
      const element = document.querySelector(selector);
      return element ? box(element) : null;
    };
    return {
      clips: [...document.querySelectorAll('[data-block="clips"] [data-own-clip]')].map(box),
      caption: rect('[data-block="clips-caption"] p'),
      first: rect('li[data-block="treatment-classic"]'),
      second: rect('li[data-block="treatment-back"]'),
      last: rect('li[data-block="treatment-lymph"]'),
      plan: rect("#studio-abo"),
      foot: rect('[data-section-action="foot"][data-block="treatments"]'),
      about: rect("#studio-about"),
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

/** The WCAG contrast ratio of two sRGB colours (0 to 255 a channel). */
const contrast = (a: readonly number[], b: readonly number[]): number => {
  const luminance = (rgb: readonly number[]) => {
    const [r = 0, g = 0, b = 0] = rgb.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

/** The most a clip's file may weigh: a phone rendition of a motion clip (docs/PROGRAMME.md H1 item 6). */
const CLIP_CAP = 250_000;

/**
 * A round button's focus ring read all round it on a 2× screenshot: at every 10° its outer tone (the outline, at the
 * middle of its band), its inner tone (the button's border, at the middle of its band) and what lies 4 px beyond the
 * ring (the clip).
 */
const ringAround = async (page: Page, button: Locator) => {
  const ring = await button.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      outline: style.outlineColor,
      outlineWidth: parseFloat(style.outlineWidth),
      offset: parseFloat(style.outlineOffset),
      border: style.borderTopColor,
      borderWidth: parseFloat(style.borderTopWidth),
      box: element.getBoundingClientRect().toJSON() as DOMRect,
    };
  });
  const margin = 12;
  const origin = { x: Math.floor(ring.box.left) - margin, y: Math.floor(ring.box.top) - margin };
  const size = Math.ceil(ring.box.width) + 2 * margin + 1;
  const png = (await page.screenshot({ clip: { ...origin, width: size, height: size } })).toString("base64");
  const radius = ring.box.width / 2;
  const centre = { x: ring.box.left + radius - origin.x, y: ring.box.top + radius - origin.y };
  const radii = { outer: radius + ring.offset + ring.outlineWidth / 2, inner: radius - ring.borderWidth / 2, beside: radius + ring.offset + ring.outlineWidth + 4 };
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
        const x = Math.floor((centre.x + r * Math.cos(angle)) * scale);
        const y = Math.floor((centre.y + r * Math.sin(angle)) * scale);
        const index = (y * bitmap.width + x) * 4;
        return [pixels[index] ?? 0, pixels[index + 1] ?? 0, pixels[index + 2] ?? 0];
      };
      return Array.from({ length: 36 }, (_, step) => ({ angle: step * 10, outer: at(radii.outer, step * 10), inner: at(radii.inner, step * 10), beside: at(radii.beside, step * 10) }));
    },
    { data: png, centre, size, radii },
  );
  return { ...ring, samples };
};

/** The clips' videos, in the row's order: whether each plays, what it may load, and how much of it shows over its still. */
const clipVideos = (page: Page) =>
  page.locator('[data-block="clips"] video').evaluateAll((videos: HTMLVideoElement[]) =>
    videos.map((video) => ({ src: video.getAttribute("src"), paused: video.paused, preload: video.getAttribute("preload"), muted: video.muted, loop: video.loop, opacity: getComputedStyle(video).opacity })),
  );

test.describe("Chili Massage's prepared page", () => {
  for (const locale of LOCALES) {
    test(`phones (${locale}): his photo at the top edge to edge, the booking first, three own clips labelled as stock footage and still with reduced motion, no Lebenslauf, nothing sideways, axe finds nothing`, async ({ browser }) => {
      const page = await phone(browser);
      const hosts = new Set<string>();
      const clips: string[] = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        hosts.add(url.host);
        if (isClip(url)) clips.push(url.pathname);
      });
      await page.goto(`/${locale}/p/chilimassage`);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chili Massage");

      // Only the language and a short preview label sit above the portrait. The full title opens on tap.
      const badge = page.locator("[data-preview-badge]");
      const note = badge.locator('button[popovertarget="preview-info"]');
      await expect(badge.locator('button[popovertarget="preview-language"]')).toHaveText(locale.toUpperCase());
      await expect(note).toHaveText(MESSAGES[locale].preview.previewBadge);
      await expect(badge.getByText(/Chili Massage/u).first()).toBeHidden();
      await note.tap();
      await expect(page.locator("#preview-info")).toBeVisible();
      await expect(page.locator("#preview-info")).toContainText("Chili Massage");
      await page.keyboard.press("Escape");

      // His portrait opens the page: from the top edge, the phone's whole width, above the name.
      const hero = await heroBoxes(page);
      expect(hero.photo?.x).toBe(0);
      expect(hero.photo?.y).toBe(0);
      expect(hero.photo?.width).toBe(390);
      // The taller phone portrait shows more of his arms while keeping the booking in view.
      expect(Math.round(hero.photo?.height ?? 0)).toBe(480);
      expect(hero.src).toMatch(/chili-portrait/u);
      expect(hero.photo && hero.name && hero.photo.top < hero.name.top).toBe(true);

      // The booking stays first. The phone's price shortcut precedes calling him and the way there.
      const actions = page.locator("[data-hero-links] a");
      await expect(actions.first()).toHaveAttribute("href", BOOKING);
      await expect(actions.nth(1)).toHaveAttribute("href", "#studio-treatments");
      await expect(actions.nth(2)).toHaveAttribute("href", /^tel:\+49/u);
      await expect(actions.nth(3)).toHaveAttribute("href", /google\.com\/maps\/dir/u);
      const booking = await actions.first().boundingBox();
      expect(booking && booking.y + booking.height).toBeLessThanOrEqual(844);
      // The closing band's action is the same booking, so the hero does not repeat it under the links.
      await expect(page.locator("[data-hero-actions]")).toHaveCount(0);
      await expect(page.locator('[data-block="contact"] a').first()).toHaveAttribute("href", BOOKING);

      // Massagen & Preise closes with a row of three own clips, a scrollable row named in the page's language: each
      // one's still described, its clip from our own server and never fetched before it plays, its button a control of
      // its own. Only playback controls belong in this row.
      const row = page.getByRole("region", { name: WORDS[locale].row, exact: true });
      await expect(row).toHaveCount(1);
      const own = page.locator('[data-block="clips"] [data-own-clip]');
      await expect(own).toHaveCount(3);
      await expect(row.getByRole("button")).toHaveCount(3);
      await expect(row.locator("a")).toHaveCount(0);
      for (const [index, alt] of ITEMS[locale].alts.entries()) {
        const clip = own.nth(index);
        await expect(clip.locator("img")).toHaveAttribute("alt", alt);
        await expect(clip.locator("img")).toHaveAttribute("src", new RegExp(`${CHILI_CLIPS[index]?.key ?? "-"}\\.[0-9a-f]{8}\\.jpg`, "u"));
        await expect(clip.locator("video")).toHaveAttribute("src", CLIPS[index] ?? "");
        await expect(clip.locator("video")).toHaveAttribute("preload", "none");
        // Its button is named for its place in the row and described by its still, so the three are told apart.
        const button = clip.getByRole("button", { name: BUTTON(locale, "play", index + 1), exact: true });
        await expect(button).toHaveCount(1);
        await expect(button).toHaveAccessibleDescription(alt);
      }
      // The film and the drawn card are gone.
      await expect(page.locator('[data-block="film"], [data-block="hot-stone-feature"], [data-picture-clip]')).toHaveCount(0);

      // A single stock-footage line follows the clips, below the monthly plan and the booking action.
      const caption = page.locator('[data-block="clips-caption"] p');
      await expect(caption).toHaveText(WORDS[locale].caption);
      const boxes = await clipBoxes(page);
      const bottom = Math.max(...boxes.clips.map((clip) => clip.bottom));
      expect(boxes.caption && boxes.caption.top - bottom).toBeGreaterThanOrEqual(0);
      expect(boxes.caption && boxes.caption.top - bottom).toBeLessThanOrEqual(24);
      if (!boxes.last || !boxes.plan || !boxes.foot || !boxes.caption || !boxes.about) throw new Error(locale);
      expect(boxes.plan.top).toBeGreaterThan(boxes.last.bottom);
      expect(boxes.foot.top).toBeGreaterThan(boxes.plan.bottom);
      expect(Math.min(...boxes.clips.map((clip) => clip.top))).toBeGreaterThan(boxes.foot.bottom);
      expect(boxes.about.top).toBeGreaterThan(boxes.caption.bottom);
      // 9:16, two fifths of the column each, so the third shows in part and says the row goes on; from the reading
      // start (the right in Arabic).
      for (const clip of boxes.clips) expect(Math.round((clip.height / clip.width) * 100)).toBe(178);
      const [one, two, three] = boxes.clips;
      if (!one || !two || !three) throw new Error(locale);
      if (locale === "ar") {
        expect(Math.round(one.right)).toBe(370);
        expect(one.left > two.right && two.left > three.right).toBe(true);
        expect(three.left).toBeLessThan(0);
      } else {
        expect(Math.round(one.left)).toBe(20);
        expect(one.right < two.left && two.right < three.left).toBe(true);
        expect(three.right).toBeGreaterThan(390);
      }

      // In view, with reduced motion none starts: the stills show and no clip is ever asked for.
      await row.scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      for (const video of await clipVideos(page)) expect(video).toMatchObject({ paused: true, preload: "none", opacity: "0" });
      for (const index of [0, 1]) await expect(own.nth(index).locator("img")).toBeVisible();

      // No icon row under the actions: Instagram is linked twice, each account by its handle in the closing band.
      await expect(page.locator('main a[href^="https://www.instagram.com/"]')).toHaveCount(2);
      // The credit links to the licence inside the diagram, independently of the directions link.
      const credit = page.locator('[data-block="map"] a[data-block="map-credit"]');
      await expect(credit).toHaveAccessibleName("© OpenStreetMap");
      await expect(credit).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
      await expect(page.locator("#studio-directions")).not.toContainText("openstreetmap.org/copyright");
      // A studio, not an application: no generated Lebenslauf or Anschreiben anywhere on the page.
      await expect(page.locator('a[href$="/cv"], a[href$="/letter"], a[href$="/application"]')).toHaveCount(0);
      // His face opens the page and is not repeated in About.
      await expect(page.locator("main img[src*='chili-portrait']")).toHaveCount(1);

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await page.waitForLoadState("networkidle");
      // Nothing from a third party (GDPR): every request goes to the app itself; no clip was loaded.
      expect([...hosts]).toEqual([new URL(page.url()).host]);
      expect(clips).toEqual([]);
      expect(await axe(page)).toEqual([]);
      await page.context().close();
    });

    test(`phones (${locale}): the clips wait until their row is in view, then play silently from our own server, and each one's button pauses it`, async ({ browser }) => {
      const page = await phone(browser, "no-preference");
      const clips: string[] = [];
      const hosts = new Set<string>();
      page.on("request", (request) => {
        const url = new URL(request.url());
        hosts.add(url.host);
        if (isClip(url)) clips.push(url.pathname);
      });
      await page.goto(`/${locale}/p/chilimassage`);
      await page.waitForLoadState("networkidle");
      // Below the first view they wait: nothing loads, nothing plays.
      for (const video of await clipVideos(page)) expect(video).toMatchObject({ paused: true, preload: "none" });
      expect(clips).toEqual([]);

      const own = page.locator('[data-block="clips"] [data-own-clip]');
      await page.getByRole("region", { name: WORDS[locale].row, exact: true }).scrollIntoViewIfNeeded();
      for (const index of [0, 1, 2]) {
        await own.nth(index).scrollIntoViewIfNeeded();
        await expect.poll(async () => (await clipVideos(page))[index]?.paused, { timeout: 15_000 }).toBe(false);
        // Over its still, which it fades into on its first frame.
        await expect.poll(async () => (await clipVideos(page))[index]?.opacity).toBe("1");
      }
      for (const video of await clipVideos(page)) expect(video).toMatchObject({ muted: true, loop: true });
      // Each from our own server, and only these three.
      expect([...new Set(clips)].sort()).toEqual([...CLIPS].sort());
      expect([...hosts]).toEqual([new URL(page.url()).host]);

      // WCAG 2.2.2: the visitor can stop each one, and start it again; the others go on.
      for (const index of [0, 1, 2]) {
        await own.nth(index).scrollIntoViewIfNeeded();
        await own.nth(index).getByRole("button", { name: BUTTON(locale, "pause", index + 1), exact: true }).click();
        await expect.poll(async () => (await clipVideos(page))[index]?.paused).toBe(true);
        const others = (await clipVideos(page)).filter((_, other) => other !== index);
        for (const video of others) expect(video.paused, `${locale}: another clip after pausing ${String(index)}`).toBe(false);
        await own.nth(index).getByRole("button", { name: BUTTON(locale, "play", index + 1), exact: true }).click();
        await expect.poll(async () => (await clipVideos(page))[index]?.paused).toBe(false);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await page.context().close();
    });
  }

  test("the canvas on a computer (de and ar): his photo beside the words, the booking among them, two columns of prices followed by three clips in thirds of the canvas and their shared caption, axe finds nothing", async ({ browser }) => {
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
      // title's row. The three clips fill the canvas after the six treatments and the monthly plan.
      const title = await page.getByRole("heading", { level: 2, name: WORDS[locale].section }).boundingBox();
      const boxes = await clipBoxes(page);
      const [one, two, three] = boxes.clips;
      if (!title || !one || !two || !three || !boxes.caption || !boxes.first || !boxes.second || !boxes.last || !boxes.plan || !boxes.about || !boxes.action) throw new Error(locale);
      const [start, end] = locale === "ar" ? [1280, 160] : [160, 1280];
      const near = (value: number, target: number) => Math.abs(value - target) <= 1;
      expect(Math.abs(boxes.action.top + boxes.action.height / 2 - (title.y + title.height / 2))).toBeLessThanOrEqual(8);
      expect(near(locale === "ar" ? boxes.action.left : boxes.action.right, end)).toBe(true);
      await expect(page.locator('[data-section-action="foot"][data-block="treatments"]')).toBeHidden();
      expect(boxes.first.top).toBeGreaterThan(title.y + title.height);
      expect(boxes.plan.top).toBeGreaterThan(boxes.last.bottom);
      for (const clip of boxes.clips) {
        expect(clip.top, locale).toBeGreaterThan(boxes.plan.bottom);
        expect(near(clip.top, one.top), locale).toBe(true);
        expect(Math.round(clip.width), locale).toBe(357);
        expect(Math.round((clip.height / clip.width) * 100), locale).toBe(178);
      }
      if (locale === "ar") {
        expect(near(one.right, start) && near(three.left, end)).toBe(true);
        expect(near(one.left - two.right, 24) && near(two.left - three.right, 24)).toBe(true);
      } else {
        expect(near(one.left, start) && near(three.right, end)).toBe(true);
        expect(near(two.left - one.right, 24) && near(three.left - two.right, 24)).toBe(true);
      }
      // One shared line immediately below the clips, before About.
      await expect(page.locator('[data-block="clips"] a')).toHaveCount(0);
      await expect(page.locator('[data-block="clips"] [data-own-clip] button')).toHaveCount(3);
      const bottom = Math.max(...boxes.clips.map((clip) => clip.bottom));
      expect(boxes.caption.top).toBeGreaterThan(bottom);
      expect(boxes.caption.top - bottom).toBeLessThanOrEqual(40);
      expect(near(locale === "ar" ? boxes.caption.right : boxes.caption.left, start)).toBe(true);
      expect(boxes.about.top).toBeGreaterThan(boxes.caption.bottom);
      // Two columns across the canvas, level with each other, from the reading start to the end.
      expect(near(boxes.first.top, boxes.second.top)).toBe(true);
      expect(near(locale === "ar" ? boxes.first.right : boxes.first.left, start)).toBe(true);
      expect(near(locale === "ar" ? boxes.second.left : boxes.second.right, end)).toBe(true);
      await expect(page.locator('[data-block="clips-caption"] p')).toHaveText(WORDS[locale].caption);
      // Three clips stand whole across the canvas: the row is no scroll region once the page has measured it.
      await page.waitForFunction(() => {
        const rail = document.querySelector('[data-block="clips"] [data-scroll-track]')?.parentElement;
        return rail !== null && rail !== undefined && Object.keys(rail).some((key) => key.startsWith("__reactFiber"));
      });
      await expect(page.getByRole("region", { name: WORDS[locale].row, exact: true })).toHaveCount(0);

      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
      await page.waitForLoadState("networkidle");
      expect(await axe(page)).toEqual([]);
      await context.close();
    }
  });

  test("the canvas's first widths (1120 and 1024 px, de and ar): after the prices the clips fill their row whole or show they go on", async ({ browser }) => {
    for (const locale of ["de", "ar"] as const) {
      for (const size of [
        { width: 1120, height: 800 },
        { width: 1024, height: 768 },
      ]) {
        const at = `${locale} ${String(size.width)}`;
        const page = await bare(browser, size);
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        const boxes = await clipBoxes(page);
        const [one, two, three] = boxes.clips;
        if (!one || !two || !three || !boxes.caption || !boxes.first || !boxes.second || !boxes.plan) throw new Error(at);
        const column = await page.locator('[data-block="clips-caption"] p').evaluate((element) => element.closest("section")?.getBoundingClientRect().toJSON() as DOMRect);
        if (size.width >= 1120) {
          // The canvas from its first width: thirds, edge to edge, the prices in two columns.
          expect(Math.round(one.width), at).toBe(Math.round((column.width - 48) / 3));
          const [left, right] = locale === "ar" ? [three.left, one.right] : [one.left, three.right];
          expect(Math.abs(left - column.left), at).toBeLessThanOrEqual(1);
          expect(Math.abs(right - column.right), at).toBeLessThanOrEqual(1);
          expect(Math.abs(boxes.first.top - boxes.second.top), at).toBeLessThanOrEqual(1);
        } else {
          // Below the canvas, the column: two fifths each, the third in part at the row's end (it scrolls), the prices
          // one under the other.
          expect(Math.round(one.width), at).toBe(Math.round(column.width * 0.4));
          if (locale === "ar") expect(three.left, at).toBeLessThan(column.left);
          else expect(three.right, at).toBeGreaterThan(column.right);
          expect(boxes.second.top, at).toBeGreaterThan(boxes.first.bottom - 1);
        }
        expect(boxes.caption.top, at).toBeGreaterThan(Math.max(...boxes.clips.map((clip) => clip.bottom)));
        expect(one.top, at).toBeGreaterThan(boxes.plan.bottom);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), at).toBe(0);
        await page.context().close();
      }
    }
  });

  test("the portrait keeps his fingers and watch clear on short phones and stays opaque on scroll", async ({ browser }) => {
    for (const locale of ["de", "ar"] as const) {
      const page = await phone(browser, "no-preference");
      await page.goto(`/${locale}/p/chilimassage`);
      const image = page.locator("header img").first();
      await page.evaluate(() => document.fonts.ready);
      for (const viewport of [PHONE.viewport, { width: 402, height: 658 }, { width: 320, height: 568 }]) {
        const at = `${locale} ${String(viewport.width)}`;
        await page.setViewportSize(viewport);
        await page.evaluate(() => window.scrollTo(0, 0));
        await image.evaluate((img: HTMLImageElement) => img.decode());
        const { photo, name } = await heroBoxes(page);
        if (!photo || !name) throw new Error(at);
        await expect(image, at).toHaveCSS("object-fit", "contain");
        await expect(image, at).toHaveCSS("object-position", "50% 100%");
        expect(Math.abs(photo.bottom - name.top - 8), at).toBeLessThanOrEqual(2);
        // A 4:5 image, centred in a wider frame. The watch face is 44% across
        // and 83% down the original. Neither it nor the shirt should wash out.
        const center = photo.left + photo.width / 2;
        const watch = center - 0.06 * photo.height * 0.8;
        expect(await brightness(page, center, photo.top + photo.height * 0.72), at).toBeLessThan(80);
        expect(await brightness(page, watch, photo.top + photo.height * 0.83), at).toBeLessThan(145);
        // The seal moves to the right in Arabic, above the fingertips at 67%.
        const inset = await image.evaluate((img) => Number.parseFloat(getComputedStyle(img.parentElement ?? img, "::after").bottom));
        expect(inset, at).toBeGreaterThan(photo.height * 0.33);
        const booking = await page.locator("[data-hero-links] a").first().boundingBox();
        const rating = await page.locator("[data-chili-rating]").boundingBox();
        if (!booking || !rating) throw new Error(at);
        expect(rating.y, at).toBeGreaterThanOrEqual(name.bottom);
        expect(rating.y + rating.height, at).toBeLessThanOrEqual(booking.y);
        expect(booking.y + booking.height, at).toBeLessThanOrEqual(viewport.height);
      }
      await page.evaluate(() => window.scrollTo(0, 75));
      await expect(page.locator("[data-desk-hero] header > div").first()).toHaveCSS("animation-name", "none");
      await expect(page.locator("[data-desk-hero] header > div").first()).toHaveCSS("opacity", "1");
      // While scrolling, the bar covers the page immediately. Only its contents transition.
      const bar = page.locator("[data-poster-bar]");
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
      await expect(bar).toHaveAttribute("data-bar-shown", "");
      await expect(bar).toHaveCSS("transition-duration", "0s");
      await expect(bar).toHaveCSS("opacity", "1");
      await expect(bar.locator(":scope > div")).toHaveCSS("transition-property", "opacity");
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(bar).toBeHidden();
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

  test("the first studio price and the full list fit the reading distances on a 402 × 658 phone", async ({ browser }) => {
    const page = await sized(browser, { width: 402, height: 658 });
    await page.goto("/de/p/chilimassage");
    await page.evaluate(() => document.fonts.ready);
    const menu = page.locator("#studio-prices");
    const selector = await menu.locator("fieldset").boundingBox();
    const first = await menu.locator('li a[data-place="studio"]').first().boundingBox();
    const last = await menu.locator("li").last().boundingBox();
    if (!selector || !first || !last) throw new Error("Missing studio prices");
    expect(first.y).toBeGreaterThan(selector.y);
    expect(first.y).toBeLessThanOrEqual(1120);
    expect(last.y + last.height - selector.y).toBeLessThanOrEqual(1100);
    await page.context().close();
  });

  test("the price list at 320, 360, 375, 390 and 1440 px (de, en, ar): six cards, every line whole, the wellness words visible, 15 direct booking links and one monthly plan enquiry", async ({ browser }) => {
    for (const locale of LOCALES) {
      for (const size of SIZES) {
        const at = `${locale} ${String(size.width)}`;
        const page = await sized(browser, size);
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        const rows = page.locator('li[data-block^="treatment-"]');
        await expect(rows, at).toHaveCount(6);
        await expect(page.locator('[data-block="treatments-note"]'), at).toHaveCount(0);
        const plan = MONTHLY[locale];
        const offer = page.locator('[data-treatment-menu] > ul + section#studio-abo[data-block="monthly-offer"][data-studio-only]');
        await expect(offer, at).toBeVisible();
        await expect(offer.getByRole("heading", { level: 3, name: plan.title, exact: true }), at).toBeVisible();
        expect(plain(await offer.locator("strong").innerText()), at).toBe(plan.price);
        expect(plain(await offer.locator("s").innerText()), at).toBe(plan.regular);
        const terms = plain(await offer.innerText());
        expect(terms, at).toContain(plan.details);
        expect(terms, at).toMatch(/10\s*[%٪]/u);
        expect(terms, at).toContain(plan.saving);
        const enquiry = offer.getByRole("link");
        await expect(enquiry, at).toHaveAccessibleName(plan.action);
        await expect(enquiry, at).toHaveAttribute("href", "tel:+49%20176%2041412161");
        const enquiryBox = await enquiry.boundingBox();
        if (!enquiryBox) throw new Error(at);
        expect(Math.min(enquiryBox.width, enquiryBox.height), at).toBeGreaterThanOrEqual(44);
        // One outlined booking link, by the heading on a computer or below the plan on a phone.
        const book = page.locator('[data-section-action][data-block="treatments"]:visible');
        await expect(book, at).toHaveAttribute("data-section-action", size.width < 1120 ? "foot" : "head");
        await expect(book, at).toHaveAttribute("href", BOOKING);
        await expect(book, at).toHaveText(BOOKING_LABELS[locale].short);
        await expect(book, at).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(book, at).toHaveCSS("background-image", "none");
        await expect(book, at).toHaveCSS("border-top-style", "solid");
        await expect(book, at).not.toHaveCSS("border-top-width", "0px");
        await expect(book, at).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
        const action = await book.boundingBox();
        if (!action) throw new Error(at);
        expect(action.height, at).toBeGreaterThanOrEqual(44);
        if (size.width < 1120) {
          const last = await rows.last().boundingBox();
          const monthly = await offer.boundingBox();
          if (!last || !monthly) throw new Error(at);
          for (const gap of [monthly.y - last.y - last.height, action.y - monthly.y - monthly.height]) {
            expect(gap, at).toBeGreaterThan(0);
            expect(gap, at).toBeLessThanOrEqual(32);
          }
        }
        await expect(rows.locator("table, a svg"), at).toHaveCount(0);
        await expect(rows.locator("a[data-place]"), at).toHaveCount(15);
        const read = await page.evaluate((wellness) => {
          const inside = (inner: DOMRect, outer: DOMRect) =>
            inner.width > 0 && inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
          return [...document.querySelectorAll<HTMLLIElement>('li[data-block^="treatment-"]')].map((row) => {
            const spans = [...row.querySelectorAll("h3, span, a, strong, [data-link-lead]")];
            // The wellness words: drawn whole, inside the row, the screen and every box on the way that clips.
            let qualifier: boolean | null = null;
            const walker = document.createTreeWalker(row.querySelector("h3") ?? row, NodeFilter.SHOW_TEXT);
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
        // A price opens its own service. Every offered duration stays visible, with two options side by side.
        for (const venue of ["studio", "visit"] as const) {
          const menu = page.locator("[data-treatment-menu]");
          const filter = menu.locator(`input[value="${venue}"]`);
          if (venue === "visit") await filter.check();
          await expect(filter, at).toBeChecked();
          const expected = RATES.filter((rate) => rate.place === venue);
          const links = rows.getByRole("link");
          const targets = await links.evaluateAll((anchors) =>
            anchors.map((link) => {
              if (!(link instanceof HTMLAnchorElement)) throw new Error("Missing price link");
              const { height, width, top, left, right } = link.getBoundingClientRect();
              return {
                block: link.closest("li")?.getAttribute("data-block"),
                place: link.getAttribute("data-place"),
                href: link.getAttribute("href"),
                text: link.innerText,
                height,
                width,
                top,
                left,
                right,
                clipped: link.scrollHeight > link.clientHeight + 1 || link.scrollWidth > link.clientWidth + 1,
              };
            }),
          );
          expect(targets.map(({ block, place, href }) => ({ block, place, href })), at).toEqual(expected.map(({ block, place, href }) => ({ block, place, href })));
          const place = await menu.locator(`label:has(input[value="${venue}"])`).textContent();
          if (!place) throw new Error(at);
          for (const [index, rate] of expected.entries()) {
            const target = targets[index];
            if (!target) throw new Error(at);
            const context = `${at} ${rate.block} ${venue}`;
            expect(Math.min(target.width, target.height), context).toBeGreaterThanOrEqual(48);
            expect(target.clipped, context).toBe(false);
            const previous = targets[index - 1];
            if (previous?.block === rate.block) {
              expect(Math.abs(target.top - previous.top), context).toBeLessThanOrEqual(1);
              expect(locale === "ar" ? previous.left - target.right : target.left - previous.right, context).toBeGreaterThan(0);
            }
            const unit = { de: "Min.", en: "min", ar: "دقيقة" }[locale];
            const duration = rate.minutes === null ? undefined : `${String(rate.minutes)}\u00A0${unit}`;
            const amount = locale === "en" ? `€${String(rate.euros)}` : `${String(rate.euros)}\u00A0€`;
            const price = locale === "ar" ? `\u2066${amount}\u2069` : amount;
            expect(plain(target.text).replaceAll(" ", ""), context).toBe(plain((duration ?? "") + price).replaceAll(" ", ""));
            if (size.width === 390) {
              // A screen reader can tell the treatment, place, duration (when stated) and price from the link alone.
              const title = await page.locator(`li[data-block="${rate.block}"] h3`).textContent();
              if (!title) throw new Error(at);
              const verb = { de: "Buchen", en: "Book", ar: "احجز" }[locale];
              const label = [duration ? `${duration} ${price}` : price, title, place, verb].join(" · ");
              await expect(links.nth(index), context).toHaveAccessibleName(label);
            }
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), at).toBe(true);
        }
        await page.context().close();
      }
    }
  });

  test("the venue selector defaults to the studio and explains which treatments are available on a home visit", async ({ browser }) => {
    for (const locale of LOCALES) {
      const page = await phone(browser);
      await page.goto(`/${locale}/p/chilimassage#studio-prices`);
      const menu = page.locator("[data-treatment-menu]");
      const cards = menu.getByRole("listitem");
      const offer = menu.locator("#studio-abo");
      const note = menu.locator("[data-price-note]");
      const amounts = async () => (await cards.locator("a:visible strong").allInnerTexts()).map((label) => Number(label.replace(/\D/gu, "")));
      await expect(menu.getByRole("radio")).toHaveCount(2);
      await expect(menu.locator('[value="studio"]')).toBeChecked();
      await expect(offer).toBeVisible();
      await expect(menu.getByRole("link")).toHaveCount(11);
      await expect(note).toBeVisible();
      const studioNote = plain(await note.innerText());
      expect(studioNote).toContain("yipi");
      expect(await amounts()).toEqual([69, 89, 39, 69, 99, 79, 109, 99, 99, 109]);
      const studio = await cards.evaluateAll((items) => items.map((card) => card.getAttribute("data-block")));
      expect(studio).toEqual(["treatment-classic", "treatment-back", "treatment-hot-stone", "treatment-lomi-lomi", "treatment-brazilian-lymph", "treatment-lymph"]);
      await menu.locator('[value="visit"]').check();
      await expect(offer).toBeHidden();
      await expect(menu.getByRole("link")).toHaveCount(5);
      const visits = await cards.evaluateAll((items) => items.map((card) => card.getAttribute("data-block")));
      expect(visits).toEqual(["treatment-classic", "treatment-back", "treatment-brazilian-lymph"]);
      await expect(note).toBeVisible();
      const visitNote = plain(await note.innerText());
      expect(visitNote).toContain("20");
      expect(await amounts()).toEqual([99, 119, 99, 99, 120]);
      expect(visitNote).not.toContain("yipi");
      if (locale === "de") {
        expect(studioNote).toBe("Preis antippen, Termin auf yipi wählen.");
        expect(visitNote).toBe("Bis 20 km. Drei weitere Massagen gibt es nur im Studio.");
      }
      await menu.locator('[value="studio"]').check();
      await expect(offer).toBeVisible();
      expect(plain(await note.innerText())).toBe(studioNote);
      await expect(menu.getByRole("link")).toHaveCount(11);
      expect(await cards.evaluateAll((items) => items.map((card) => card.getAttribute("data-block")))).toEqual(studio);
      await page.context().close();
    }
  });

  test("Google Maps supplies one hero rating and a reviews link in its source note, booking stays on yipi", async ({ browser }) => {
    for (const locale of LOCALES) {
      const page = await phone(browser, "reduce");
      await page.goto(`/${locale}/p/chilimassage`);
      await page.evaluate(() => document.fonts.ready);
      // The supplied snapshot has no individual reviews. It must not produce a second rating or an empty rail.
      await expect(page.locator("#studio-reviews, #guest-reviews-title, [data-review], [data-reviews-track]")).toHaveCount(0);
      await expect(page.locator('[data-block="about"] [data-rail-buttons]')).toHaveCount(0);
      await expect(page.locator(`a[href="${REVIEWS_URL}"]`)).toHaveCount(1);
      await expect(page.locator('[data-block="booking"] a').first()).toHaveAttribute("href", BOOKING);
      const rating = page.locator("header button[data-chili-rating]");
      await expect(rating).toBeInViewport({ ratio: 1 });
      await expect(rating).toHaveAttribute("popovertarget", "chili-review-source");
      await expect(rating.locator("bdi")).toHaveText(locale === "de" ? "4,9" : "4.9");
      await expect(rating).toContainText(RATING_COUNT[locale]);
      await expect(rating).toHaveAccessibleName(/4[.,]9.*5.*58.*Google/u);
      const note = page.locator("#chili-review-source[popover]");
      await expect(note).toBeHidden();
      await rating.tap();
      await expect(note).toBeVisible();
      await expect(note).toContainText(/Momentaufnahme|snapshot|محفوظ من لقطة شاشة/u);
      await expect(note).not.toContainText(/yipi|4[.,]8/iu);
      const reviews = note.getByRole("link", { name: chiliAbout(locale).reviews, exact: true });
      await expect(reviews).toHaveAttribute("id", "studio-google-reviews");
      await expect(reviews).toHaveAttribute("href", REVIEWS_URL);
      await expect(reviews).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Escape");
      await expect(note).toBeHidden();
      await rating.press("Enter");
      await expect(note).toBeVisible();
      await note.getByRole("button").tap();
      await expect(note).toBeHidden();
      await page.context().close();
    }
  });

  test("the signature draws once, stays still on return, and needs no animation to be visible", async ({ browser }) => {
    const page = await phone(browser, "no-preference");
    await page.goto("/de/p/chilimassage");
    const ink = page.locator("[data-chili-ink]");
    await expect(ink).toHaveAttribute("data-chili-reveal", "waiting");
    await ink.evaluate((node) => {
      node.addEventListener("animationstart", () => {
        node.setAttribute("data-strokes", String(Number(node.getAttribute("data-strokes")) + 1));
      });
    });
    await page.locator("#studio-about").scrollIntoViewIfNeeded();
    await expect(ink).toHaveAttribute("data-chili-reveal", "shown");
    await expect(ink).toHaveAttribute("data-strokes", "3");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(ink).not.toBeInViewport();
    await page.locator("#studio-about").scrollIntoViewIfNeeded();
    await expect(ink).toBeInViewport();
    await expect(ink).toHaveAttribute("data-strokes", "3");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(ink).toBeVisible();
    await expect(ink.locator("path").first()).toHaveCSS("animation-name", "none");
    await page.context().close();
  });

  test("the map credit folds only after five seconds in view and reopens for keyboard users", async ({ browser }) => {
    const page = await phone(browser);
    await page.goto("/de/p/chilimassage");
    const credit = page.locator('[data-block="map-credit"]');
    const name = credit.locator("span");
    await expect(credit).not.toBeInViewport();
    await credit.scrollIntoViewIfNeeded();
    await expect(credit).toHaveAttribute("data-in-view", "");
    await expect(name).toBeVisible();
    await page.waitForTimeout(4200);
    await expect(name).toBeVisible();
    await expect(name).toBeHidden();
    await expect(credit).toBeVisible();
    await expect(credit).toHaveAccessibleName("© OpenStreetMap");
    await credit.focus();
    await expect(name).toBeVisible();
    await page.context().close();
  });

  test("directions show the walking route, let visitors copy the address and open the detailed map", async ({ browser }) => {
    const address = "Wexstraße 36, 20355 Hamburg";
    const walks = { de: "4 Min.", en: "4 min", ar: "٤ دقائق" };
    for (const locale of LOCALES) {
      const page = await phone(browser);
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.goto(`/${locale}/p/chilimassage#studio-directions`);
      const map = page.locator('[data-block="map"]');
      const walk = map.locator("[data-walking-map]");
      await expect(walk).toBeVisible();
      await expect(walk).toContainText(walks[locale]);
      await expect(walk).toContainText("Stadthausbrücke");
      await expect(walk).toHaveCSS("direction", "ltr");
      // The control sits over an unlabelled corner, even when the page itself runs right to left.
      const control = await map.locator("[data-map-expand]").boundingBox();
      if (!control) throw new Error(locale);
      for (const label of await walk.locator("text").all()) {
        const bounds = await label.boundingBox();
        if (!bounds) throw new Error(locale);
        expect(bounds.x + bounds.width < control.x || bounds.y > control.y + control.height, locale).toBe(true);
      }
      const route = map.locator("a[aria-describedby]");
      await expect(route).toHaveAttribute("href", `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`);
      // The walk is drawn on the map. Its description also conveys the station and duration to screen readers.
      await expect(route).toHaveAccessibleDescription(/Stadthausbrücke.*4|4.*Stadthausbrücke/u);
      await expect(page.locator('[data-block="google-maps"]')).toHaveAttribute("href", "https://maps.app.goo.gl/C9MPUHa6MuaKneYc9");
      await expect(page.locator('[data-block="apple-maps"]')).toHaveAttribute("href", `https://maps.apple.com/?daddr=${encodeURIComponent(address)}`);
      await map.locator("address + button").tap();
      await expect(map.locator("[aria-live]")).not.toHaveText("");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);

      const expand = map.locator("[data-map-expand]");
      await expand.tap();
      const viewer = page.getByRole("dialog", { name: address });
      const pane = viewer.getByRole("region");
      await expect(viewer).toBeVisible();
      await expect.poll(() => pane.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
      const width = () => pane.evaluate((element) => element.scrollWidth);
      const start = await width();
      expect(start).toBeGreaterThan(PHONE.viewport.width);
      await viewer.locator("output + button").tap();
      await expect.poll(width).toBeGreaterThan(start);
      await viewer.locator("button:has(+ output)").tap();
      await expect.poll(width).toBe(start);
      await page.keyboard.press("Escape");
      await expect(viewer).toBeHidden();
      await expect(expand).toBeFocused();
      await page.context().close();
    }
  });

  test("the price cards keep the studio descriptions under their names and beside the drawing in both reading directions", async ({ browser }) => {
    for (const locale of ["de", "ar"] as const) {
      const page = await sized(browser, { width: 1440, height: 900 });
      await page.goto(`/${locale}/p/chilimassage`);
      await page.evaluate(() => document.fonts.ready);
      const rows = page.locator('li[data-block^="treatment-"]:has([data-link-lead])');
      expect(await rows.evaluateAll((items) => items.map((row) => row.getAttribute("data-block"))), locale).toEqual(["treatment-hot-stone", "treatment-lomi-lomi", "treatment-lymph"]);
      for (const row of await rows.all()) {
        const title = await row.locator("h3").boundingBox();
        const lead = await row.locator("[data-link-lead]").boundingBox();
        const price = await row.getByRole("link").first().boundingBox();
        if (!title || !lead || !price) throw new Error(locale);
        expect(lead.y, locale).toBeGreaterThanOrEqual(title.y + title.height - 1);
        expect(lead.y + lead.height, locale).toBeLessThanOrEqual(price.y);
        const gap = locale === "ar" ? title.x + title.width - lead.x - lead.width : title.x - lead.x;
        expect(Math.abs(gap), locale).toBeLessThanOrEqual(2);
      }
      await page.context().close();
    }
  });

  test("the hero's quiet pair: call and directions stay side by side with single-line labels from 320 px, inside the first view at 390 × 844, after the booking", async ({ browser }) => {
    for (const locale of LOCALES) {
      for (const size of SIZES) {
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
        expect(Math.min(call.height, route.height), at).toBeGreaterThanOrEqual(52);
        const lines = await pair.locator("span").evaluateAll((labels) => labels.map((label) => Math.round(label.clientHeight / parseFloat(getComputedStyle(label).lineHeight))));
        expect(lines, at).toEqual([1, 1]);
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

  test("the clips: each a 360 × 640 file of at most 250 KB, and a frame with a fill before its still arrives", async ({ browser, request }) => {
    for (const clip of CLIPS) {
      const file = await request.get(clip);
      expect(file.status(), clip).toBe(200);
      expect(file.headers()["content-type"], clip).toMatch(/^video\/mp4/u);
      expect((await file.body()).length, clip).toBeLessThanOrEqual(CLIP_CAP);
    }
    for (const locale of ["de", "ar"] as const) {
      const page = await phone(browser);
      await page.goto(`/${locale}/p/chilimassage`);
      const own = page.locator('[data-block="clips"] [data-own-clip]');
      for (const index of [0, 1, 2]) {
        const frame = own.nth(index);
        // Until the still arrives, the frame is a picture's place in a fill of its own, not a hole in the page.
        expect(await frame.evaluate((element) => getComputedStyle(element).backgroundColor), `${locale} ${String(index)}`).not.toBe("rgba(0, 0, 0, 0)");
        await frame.scrollIntoViewIfNeeded();
        await expect(frame.locator("img")).toHaveJSProperty("complete", true);
        expect(await frame.locator("video").evaluate((video: HTMLVideoElement) => [video.videoWidth, video.readyState]), locale).toEqual([0, 0]);
      }
      await page.context().close();
    }
  });

  test("the clips' stills: named by their content and kept a year, through the image optimizer too", async ({ request }) => {
    const page = await request.get("/de/p/chilimassage");
    const stills = [...new Set([...(await page.text()).matchAll(/\/_next\/image\?url=(%2Fmedia%2Fmotion%2Fchili-clip-[a-z]+\.[0-9a-f]{8}\.jpg)&amp;/gu)].map((match) => match[1] ?? ""))];
    expect(stills).toHaveLength(3);
    for (const encoded of stills) {
      const file = await request.get(decodeURIComponent(encoded));
      expect(file.status(), encoded).toBe(200);
      expect(file.headers()["cache-control"], encoded).toBe("public, max-age=31536000, immutable");
      const optimized = await request.get(`/_next/image?url=${encoded}&w=384&q=75`);
      const entry = `${encoded} at 384 px`;
      expect(optimized.status(), entry).toBe(200);
      expect(optimized.headers()["cache-control"], entry).toMatch(/^public, max-age=31536000\b/u);
    }
    // A clip keeps the default: its name does not change with its content.
    expect((await request.get(CLIPS[0] ?? "")).headers()["cache-control"]).not.toMatch(/immutable/u);
  });

  test("the clips' buttons: a two-tone focus ring all round each one, on its still and while it plays, at 320 and 390 px (de and ar)", async ({ browser }) => {
    test.setTimeout(300_000);
    for (const locale of ["de", "ar"] as const) {
      for (const width of [320, 390]) {
        for (const reducedMotion of ["reduce", "no-preference"] as const) {
          const context = await browser.newContext({ ...PHONE, viewport: { width, height: 844 }, reducedMotion });
          await context.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
          const page = await context.newPage();
          await page.goto(`/${locale}/p/chilimassage`);
          const own = page.locator('[data-block="clips"] [data-own-clip]');
          for (const index of [0, 1, 2]) {
            const at = `${locale} ${String(width)} ${reducedMotion} clip ${String(index + 1)}`;
            const frame = own.nth(index);
            // The clip's one button, whatever its name: Tab scrolls the row out of view on the way, which stops the clip.
            const button = frame.locator("button");
            await expect(button).toHaveCount(1);
            // Reached by the keyboard, the button shows its ring.
            for (let step = 0; step < 80 && !(await button.evaluate((element) => element === document.activeElement)); step += 1) await page.keyboard.press("Tab");
            expect(await button.evaluate((element) => element.matches(":focus-visible")), at).toBe(true);
            await frame.evaluate((element) => element.scrollIntoView({ block: "center", inline: "center" }));
            if (reducedMotion === "no-preference") await expect.poll(async () => (await clipVideos(page))[index]?.paused, { timeout: 15_000 }).toBe(false);
            await expect(button, at).toHaveAccessibleName(BUTTON(locale, reducedMotion === "reduce" ? "play" : "pause", index + 1));
            expect(await button.evaluate((element) => element.matches(":focus-visible")), at).toBe(true);
            await page.waitForTimeout(300);
            // On the still once; while it plays, at four moments of its loop (the oil clip's flame moves under it).
            for (const moment of reducedMotion === "reduce" ? [0] : [0, 1, 2, 3]) {
              if (moment > 0) await page.waitForTimeout(1_500);
              const ring = await ringAround(page, button);
              // White outside, ink inside, each the focus width, the outline right on the border.
              expect(ring.outline, at).toBe("rgb(255, 255, 255)");
              expect(ring.border, at).toBe("rgb(10, 10, 11)");
              expect([ring.outlineWidth, ring.borderWidth, ring.offset], at).toEqual([2, 2, 0]);
              for (const sample of ring.samples) {
                const where = `${at} at ${String(moment * 1.5)} s, ${String(sample.angle)}°: ${sample.outer.join(",")} | ${sample.inner.join(",")} on ${sample.beside.join(",")}`;
                // Both tones drawn all round (9 : 1 apart, WCAG technique C40), and one of them at least 3 : 1 against
                // the clip beside the ring, whatever the clip shows there.
                expect(contrast(sample.outer, sample.inner), where).toBeGreaterThanOrEqual(9);
                expect(Math.max(contrast(sample.outer, sample.beside), contrast(sample.inner, sample.beside)), where).toBeGreaterThanOrEqual(3);
              }
            }
          }
          await context.close();
        }
      }
    }
  });

  test("the clips' buttons stand in the clip's bottom end corner and take a finger at 44 px or more (de and ar)", async ({ browser }) => {
    for (const locale of ["de", "ar"] as const) {
      const page = await phone(browser);
      await page.goto(`/${locale}/p/chilimassage`);
      expect(await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches), locale).toBe(true);
      const own = page.locator('[data-block="clips"] [data-own-clip]');
      for (const index of [0, 1, 2]) {
        const at = `${locale} clip ${String(index + 1)}`;
        const frame = own.nth(index);
        await frame.evaluate((element) => element.scrollIntoView({ block: "center", inline: "center" }));
        await page.waitForTimeout(300);
        const reach = await frame.getByRole("button", { name: BUTTON(locale, "play", index + 1), exact: true }).evaluate((element) => {
          const box = element.getBoundingClientRect();
          const clip = element.closest("[data-own-clip]")?.getBoundingClientRect();
          const x = box.left + box.width / 2;
          const y = box.top + box.height / 2;
          // 22 px from its middle in each direction (a 44 px target), the button answers the tap.
          const hits = [
            [-22, 0],
            [22, 0],
            [0, -22],
            [0, 22],
          ].map(([dx = 0, dy = 0]) => document.elementFromPoint(x + dx, y + dy) === element);
          return { hits, box: box.toJSON() as DOMRect, clip: clip?.toJSON() as DOMRect | undefined };
        });
        expect(reach.hits, at).toEqual([true, true, true, true]);
        if (!reach.clip) throw new Error(at);
        // The bottom end corner: 12 px from the clip's bottom and from its end (the left in Arabic).
        expect(Math.round(reach.clip.bottom - reach.box.bottom), at).toBe(12);
        expect(Math.round(locale === "ar" ? reach.box.left - reach.clip.left : reach.clip.right - reach.box.right), at).toBe(12);
      }
      await page.context().close();
    }
  });

  test("the clips' shared caption stays whole at 320, 360 and 390 px (de, en, ar), also with WCAG 1.4.12's text spacing", async ({ browser }) => {
    const SPACING = "*, *::before, *::after { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-block-end: 2em !important; }";
    for (const locale of LOCALES) {
      for (const width of [320, 360, 390]) {
        const page = await bare(browser, { width, height: 740 });
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        for (const spaced of [false, true]) {
          const at = `${locale} ${String(width)}${spaced ? " spaced" : ""}`;
          if (spaced) await page.addStyleTag({ content: SPACING });
          const caption = page.locator('[data-block="clips-caption"] p');
          await expect(caption, at).toHaveCount(1);
          await expect(caption, at).toBeVisible();
          await expect(caption, at).toHaveText(ITEMS[locale].caption);
          const box = await caption.evaluate((element) => ({
            clamp: getComputedStyle(element).webkitLineClamp,
            tall: element.scrollHeight - element.clientHeight,
            wide: element.scrollWidth - element.clientWidth,
          }));
          expect(box.clamp, at).toBe("none");
          expect(box.tall, `${at}: caption cut below`).toBeLessThanOrEqual(1);
          expect(box.wide, `${at}: caption cut beside`).toBeLessThanOrEqual(1);
        }
        await page.context().close();
      }
    }
  });

  test("a short laptop window (1366 × 650, de and ar): the clips fit the view and Tab walks their three playback buttons without sending the page up and down", async ({ browser }) => {
    for (const locale of ["de", "ar"] as const) {
      const page = await bare(browser, { width: 1366, height: 650 });
      await page.goto(`/${locale}/p/chilimassage`);
      await page.evaluate(() => document.fonts.ready);
      const boxes = await clipBoxes(page);
      for (const [index, clip] of boxes.clips.entries()) {
        // Under the 64 px bar, the entire frame fits the window.
        expect(clip.height, `${locale} clip ${String(index + 1)}`).toBeLessThanOrEqual(650 - 64);
        expect(Math.round((clip.height / clip.width) * 100), locale).toBe(178);
      }
      const inRow = () => page.evaluate(() => Boolean(document.activeElement?.closest('[data-block="clips"]')));
      for (let step = 0; step < 40 && !(await inRow()); step += 1) await page.keyboard.press("Tab");
      const stops: { tag: string; scrollY: number; top: number; bottom: number }[] = [];
      for (let step = 0; step < 3; step += 1) {
        if (step > 0) await page.keyboard.press("Tab");
        await page.waitForTimeout(150);
        stops.push(
          await page.evaluate(() => {
            const element = document.activeElement;
            const box = element?.getBoundingClientRect();
            return { tag: element?.closest('[data-block="clips"]') ? element.tagName.toLowerCase() : "elsewhere", scrollY: window.scrollY, top: box?.top ?? Number.NaN, bottom: box?.bottom ?? Number.NaN };
          }),
        );
      }
      expect(stops.map((stop) => stop.tag), locale).toEqual(["button", "button", "button"]);
      // Each stop is in view under the bar. Tabbing across the row barely shifts the page.
      for (const stop of stops) {
        expect(stop.top, locale).toBeGreaterThanOrEqual(64);
        expect(stop.bottom, locale).toBeLessThanOrEqual(650);
      }
      const ys = stops.map((stop) => stop.scrollY);
      expect(Math.max(...ys) - Math.min(...ys), `${locale}: ${ys.join(", ")}`).toBeLessThanOrEqual(48);
      await page.context().close();
    }
  });

  test("no focus ring in the clips' row is cut, from a 320 px phone to the canvas (de and ar): not by the scrolling row, not by the screen's edge", async ({ browser }) => {
    test.setTimeout(180_000);
    for (const locale of ["de", "ar"] as const) {
      for (const size of [
        { width: 320, height: 640 },
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1024, height: 768 },
        { width: 1440, height: 900 },
      ]) {
        const at = `${locale} ${String(size.width)}`;
        const page = await bare(browser, size);
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        const inRow = () => page.evaluate(() => Boolean(document.activeElement?.closest('[data-block="clips"]')));
        for (let step = 0; step < 40 && !(await inRow()); step += 1) await page.keyboard.press("Tab");
        const stops: { tag: string; name: string; cut: string[] }[] = [];
        while ((await inRow()) && stops.length < 10) {
          await page.waitForTimeout(150);
          stops.push(
            await page.evaluate(() => {
              const element = document.activeElement as HTMLElement;
              const style = getComputedStyle(element);
              // The ring's outer edge: the outline beyond the box by its offset and width (none beyond it when drawn inside).
              const out = Math.max(0, parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth));
              const box = element.getBoundingClientRect();
              const ring = { left: box.left - out, right: box.right + out, top: box.top - out, bottom: box.bottom + out };
              const cut: string[] = [];
              if (ring.left < -0.5 || ring.right > window.innerWidth + 0.5) cut.push(`the screen's edge at ${String(Math.round(ring.left))}…${String(Math.round(ring.right))}`);
              for (let parent = element.parentElement; parent; parent = parent.parentElement) {
                const overflow = getComputedStyle(parent);
                if (overflow.overflowX === "visible" && overflow.overflowY === "visible") continue;
                const edge = parent.getBoundingClientRect();
                const sides = [
                  ["left", edge.left - ring.left],
                  ["right", ring.right - edge.right],
                  ["top", edge.top - ring.top],
                  ["bottom", ring.bottom - edge.bottom],
                ] as const;
                for (const [side, by] of sides) if (by > 0.5) cut.push(`${parent.tagName.toLowerCase()}.${(parent.getAttribute("class") ?? "").split(" ").slice(0, 3).join(".")} cuts ${side} by ${by.toFixed(1)}`);
              }
              return { tag: element.tagName.toLowerCase(), name: (element.getAttribute("aria-label") ?? element.textContent).replace(/\s+/gu, " ").trim().slice(0, 40), cut };
            }),
          );
          await page.keyboard.press("Tab");
        }
        // The row's own stop while it scrolls, then one playback button per clip.
        expect(stops.filter((stop) => stop.tag !== "div").map((stop) => stop.tag), at).toEqual(["button", "button", "button"]);
        for (const stop of stops) expect(stop.cut, `${at}: "${stop.name}"`).toEqual([]);
        await page.context().close();
      }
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

const MESSAGES = { de, en, ar } as const;

/**
 * The screens the first view is read at: the small phones (320 × 568 and × 640, 360 × 640, 375 × 667), a phone with the
 * browser's bars showing (390 × 664), the common phones, a tablet upright and on its side (768 × 1024, 1024 × 768), and
 * a computer. The phone portrait reserves at least 2 × spacing-32 for the name, the introductory text and the
 * booking (chili.module.css). The booking must fit inside the first view on every screen in all three languages.
 */
const FIRST_VIEWS = [
  { width: 320, height: 568 },
  { width: 320, height: 640 },
  { width: 360, height: 640 },
  { width: 360, height: 740 },
  { width: 375, height: 667 },
  { width: 390, height: 664 },
  { width: 402, height: 658 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
] as const;

/** A page at one of SIZES that brings nothing with it: no stored choice, no cookie, so the checks see what the page itself keeps. */
async function bare(browser: Browser, size: { width: number; height: number }): Promise<Page> {
  const touch = size.width < 1024 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {};
  const context = await browser.newContext({ viewport: size, reducedMotion: "reduce", ...touch });
  return context.newPage();
}

/** axe once no transition runs (the compact bar fades in), at most 5 s later. */
const settledAxe = async (page: Page) => {
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"), null, { timeout: 5_000 }).catch(() => undefined);
  return axe(page);
};

/** Scrolls the page from top to end, a screen at a time, so whatever waits for the view has had its chance. */
const scrollThrough = (page: Page) =>
  page.evaluate(async () => {
    const step = Math.round(window.innerHeight * 0.8);
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  });

/** Text as a reader sees it: no-break spaces as spaces, without the direction marks and isolates around Latin runs. */
const plain = (text: string) => text.replaceAll("\u00A0", " ").replace(/[\u200E\u200F\u2066-\u2069]/gu, "").replace(/\s+/gu, " ").trim();

test.describe("Chili Massage's prepared page at 320, 360, 375, 390 and 1440 px, in de, en and ar", () => {
  for (const locale of LOCALES) {
    for (const size of SIZES) {
      const at = `${locale} ${String(size.width)}`;
      const onPhone = size.width < 1024;
      test(`${at} × ${String(size.height)}: nothing sideways, the booking in the first view, axe 0 at the top, mid-page under the bar and at the band; the clips stay still; nothing leaves, nothing is kept`, async ({ browser }, testInfo) => {
        const page = await bare(browser, size);
        const shot = async (name: string) => {
          const file = testInfo.outputPath(`chili-${locale}-${String(size.width)}-${name}.png`);
          await page.screenshot({ path: file });
          await testInfo.attach(`${at} ${name}`, { path: file, contentType: "image/png" });
        };
        const hosts = new Set<string>();
        const clips: string[] = [];
        const setCookies: string[] = [];
        page.on("request", (request) => {
          const url = new URL(request.url());
          if (/^https?:$/u.test(url.protocol)) hosts.add(url.host);
          if (isClip(url)) clips.push(url.pathname);
        });
        page.on("response", async (response) => {
          const header = await response.headerValue("set-cookie").catch(() => null);
          if (header) setCookies.push(`${new URL(response.url()).pathname}: ${header}`);
        });
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator("html"), at).toHaveAttribute("lang", locale);
        await expect(page.locator("html"), at).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");

        // The first view: nothing runs sideways, and the booking ends inside it.
        const labels = BOOKING_LABELS[locale];
        const heroBooking = page.locator("[data-hero-links] a").first();
        await expect(heroBooking, at).toHaveAttribute("href", BOOKING);
        await expect(heroBooking.getByText(labels.hero, { exact: true }), at).toBeVisible();
        const first = await heroBooking.evaluate((link) => ({
          bottom: link.getBoundingClientRect().bottom,
          wide: document.documentElement.scrollWidth - window.innerWidth,
        }));
        expect(first.wide, `${at}: sideways at the top`).toBeLessThanOrEqual(0);
        expect(first.bottom, `${at}: the booking's end`).toBeLessThanOrEqual(size.height);

        // Phones show the starting price in the shortcut. Wider screens keep all three figures (P8).
        const shortcut = page.locator("[data-price-shortcut]");
        if (size.width < 640) await expect(shortcut, at).toBeInViewport({ ratio: 1 });
        else await expect(shortcut, at).toBeHidden();
        const figures = await page.locator("header dl dd:visible, [data-desk-hero] dl dd:visible").evaluateAll((values) =>
          values.map((value) => {
            const box = value.getBoundingClientRect();
            return { top: box.top, height: box.height, size: parseFloat(getComputedStyle(value).fontSize), text: value.textContent };
          }),
        );
        expect(figures, at).toHaveLength(size.width < 640 ? 0 : 3);
        for (const figure of figures) {
          expect(Math.abs(figure.top - (figures[0]?.top ?? Number.NaN)), `${at} ${figure.text}`).toBeLessThanOrEqual(1);
          expect(figure.height, `${at} ${figure.text} on one line`).toBeLessThan(figure.size * 1.5);
        }

        // His motto leads About as a quotation (P5), larger than the paragraph after it.
        const about = page.locator('[data-block="about"]');
        await expect(about.locator("blockquote"), at).toHaveCount(1);
        const motto = await about.evaluate((block) => {
          const quote = block.querySelector("blockquote p");
          const next = [...block.querySelectorAll("p")].find((paragraph) => !paragraph.closest("blockquote"));
          return { text: quote?.textContent ?? "", quote: quote ? parseFloat(getComputedStyle(quote).fontSize) : 0, body: next ? parseFloat(getComputedStyle(next).fontSize) : 0 };
        });
        expect(motto.text, at).toMatch(/^[„“"«].+[“”"»]$/u);
        expect(motto.quote, at).toBeGreaterThan(motto.body);

        // A single bio: the motto above the details on a phone, alongside them on the canvas.
        const bio = chiliAbout(locale);
        await expect(about.locator("blockquote p")).toHaveText(bio.motto);
        await expect(about.locator("blockquote svg")).toHaveAttribute("aria-hidden", "true");
        await expect(about.locator("dl dt")).toHaveText([...bio.facts.map(([label]) => label), bio.languages.label]);
        await expect(about.locator("dl dd")).toHaveText([...bio.facts.map(([, value]) => value), bio.languages.value]);
        await expect(about.locator("#studio-reviews, [data-reviews-track]"), at).toHaveCount(0);
        await expect(about.getByRole("link", { name: bio.reviews, exact: true }), at).toHaveCount(0);
        const rating = page.locator("[data-chili-rating]");
        await rating.click();
        const reviews = page.locator("#chili-review-source").getByRole("link", { name: bio.reviews, exact: true });
        await expect(reviews, at).toBeInViewport({ ratio: 1 });
        await expect(reviews, at).toHaveAttribute("href", REVIEWS_URL);
        expect(await reviews.evaluate((link) => link.getBoundingClientRect().height), at).toBeGreaterThanOrEqual(44);
        await page.keyboard.press("Escape");
        await expect(reviews, at).toBeHidden();
        const quotation = await about.locator("blockquote").boundingBox();
        const facts = await about.locator("dl").boundingBox();
        if (!quotation || !facts) throw new Error(at);
        if (size.width < 1120) {
          expect(quotation.y + quotation.height, at).toBeLessThanOrEqual(facts.y);
        } else if (locale === "ar") {
          expect(facts.x + facts.width, at).toBeLessThanOrEqual(quotation.x);
        } else {
          expect(quotation.x + quotation.width, at).toBeLessThanOrEqual(facts.x);
        }

        // Small print (P7): the clips' line and the map's credit, smaller than About's words.
        for (const selector of ['[data-block="clips-caption"] p', 'a[data-block="map-credit"]']) {
          const small = await page.locator(selector).evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
          expect(small, `${at} ${selector}`).toBeLessThan(motto.body);
        }

        // The closing band (P6), the page's last block: his hours from CHILI_HOURS (Sunday too, P1), the booking first,
        // then his number and both Instagram accounts.
        const band = page.locator('[data-block="contact"]');
        await expect(band.locator("a").first(), at).toHaveText(labels.short);
        expect(plain((await band.textContent()) ?? ""), at).toContain(plain(chiliHours(locale)));
        expect(await band.locator("a").evaluateAll((links) => links.map((link) => link.getAttribute("href"))), at).toEqual([
          BOOKING,
          "tel:+49%20176%2041412161",
          "https://www.instagram.com/chilimassage/",
          "https://www.instagram.com/chilimassage.de/",
        ]);
        expect(await page.evaluate(() => [...document.querySelectorAll("main [data-block]")].at(-1)?.getAttribute("data-block")), at).toBe("contact");

        // The Linkyo credit stays in the footer alongside the privacy and report links.
        await expect(page.locator("[data-dock]"), at).toHaveCount(0);
        const credit = page.locator("footer a[data-credit]");
        await expect(credit, at).toBeVisible();
        await expect(credit, at).toHaveText(MESSAGES[locale].creator.madeWith);
        await expect(credit, at).toHaveAttribute("href", new RegExp(`/${locale}/signup[?].*from=chilimassage(?:&|$)`, "u"));
        await expect(page.locator("footer nav a"), at).toHaveText([MESSAGES[locale].creator.privacy, MESSAGES[locale].creator.report]);

        expect(await axe(page), `${at}: axe at the top`).toEqual([]);
        await shot("top");

        // Mid-page, with the compact bar shown.
        await scrollThrough(page);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
        await expect(page.locator("[data-poster-bar]"), at).toHaveAttribute("data-bar-shown", "");
        const barBooking = page.locator("[data-poster-bar] [data-bar-action]");
        await expect(barBooking, at).toHaveAttribute("href", BOOKING);
        await expect(barBooking, at).toHaveText(labels.short);
        await expect(barBooking, at).toHaveAccessibleName(labels.hero);
        const barLabel = barBooking.locator("span[dir]");
        await expect(barLabel, at).toHaveCSS("clip-path", "none");
        expect(await barLabel.evaluate((node) => node.clientWidth >= node.scrollWidth), at).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${at}: sideways mid-page`).toBeLessThanOrEqual(0);
        expect(await settledAxe(page), `${at}: axe mid-page under the bar`).toEqual([]);
        await shot("middle");

        // At the band.
        await band.scrollIntoViewIfNeeded();
        expect(await settledAxe(page), `${at}: axe at the band`).toEqual([]);
        await shot("band");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${at}: sideways at the end`).toBeLessThanOrEqual(0);

        // Reduced motion: the clips stayed on their stills all the way down, and none was ever asked for.
        const videos = await clipVideos(page);
        expect(videos, at).toHaveLength(3);
        for (const video of videos) expect(video, at).toMatchObject({ paused: true, preload: "none", opacity: "0" });
        await expect(page.locator('[data-block="clips"] [data-own-clip] img').first(), at).toBeVisible();

        // Privacy: every request went to the app itself, no response set a cookie, and the page kept nothing.
        await page.waitForLoadState("networkidle");
        expect(clips, `${at}: the clips`).toEqual([]);
        expect([...hosts], `${at}: hosts`).toEqual([new URL(page.url()).host]);
        expect(setCookies, `${at}: Set-Cookie`).toEqual([]);
        expect(await page.context().cookies(), at).toEqual([]);
        expect(await page.evaluate(() => ({ cookie: document.cookie, local: window.localStorage.length, session: window.sessionStorage.length })), at).toEqual({ cookie: "", local: 0, session: 0 });
        if (!onPhone) {
          // On the canvas his photo stands beside the words and stays whole as the page scrolls (P3).
          await page.evaluate(() => window.scrollTo(0, 400));
          await page.waitForTimeout(300);
          expect(await page.locator("[data-desk-hero] header > div").first().evaluate((element) => getComputedStyle(element).opacity), at).toBe("1");
        }
        await page.context().close();
      });
    }
  }

  // No list of known failures (first-view-acceptance-masked): the booking ends inside the first view on every screen.
  for (const locale of LOCALES) {
    test(`${locale}: the booking ends inside the first view on every screen from 320 × 568 to 1440 × 900, tablets included`, async ({ browser }) => {
      for (const size of FIRST_VIEWS) {
        const at = `${locale} ${String(size.width)} × ${String(size.height)}`;
        const page = await bare(browser, size);
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        const first = await page.evaluate(() => {
          const booking = document.querySelector("[data-hero-links] a")?.getBoundingClientRect();
          return { bottom: booking?.bottom ?? Number.NaN, wide: document.documentElement.scrollWidth - window.innerWidth };
        });
        expect(first.wide, `${at}: sideways at the top`).toBeLessThanOrEqual(0);
        expect(first.bottom, `${at}: the booking's end`).toBeLessThanOrEqual(size.height);
        await expect(page.locator("[data-chili-rating]"), at).toBeInViewport({ ratio: 1 });
        await page.context().close();
      }
    });
  }
});

const STUDIO_LINKS = ["#studio-treatments", "#studio-about", "#studio-directions"] as const;

test.describe("Chili Massage's section navigation", () => {
  for (const locale of LOCALES) {
    test(`${locale}: one tap on the first-screen price shortcut reveals the menu and first price below the bar`, async ({ browser }) => {
      const startingPrice = { de: chiliDe, en: chiliEn, ar: chiliAr }[locale].profile.stats?.[0]?.value;
      if (!startingPrice) throw new Error(`Missing starting price for ${locale}`);
      const label = { de: "Preise", en: "Prices", ar: "الأسعار" }[locale];
      for (const size of [{ width: 402, height: 658 }, { width: 320, height: 568 }]) {
        const at = `${locale} ${String(size.width)} × ${String(size.height)}`;
        const page = await bare(browser, size);
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        const url = page.url();
        const shortcut = page.locator("a[data-price-shortcut]");
        await expect(shortcut, at).toHaveAttribute("href", "#studio-treatments");
        await expect(shortcut, at).toContainText(label, { useInnerText: true });
        await expect(shortcut, at).toContainText(startingPrice, { useInnerText: true });
        await expect(shortcut, at).toBeInViewport({ ratio: 1 });
        const box = await shortcut.boundingBox();
        if (!box) throw new Error(at);
        expect(Math.min(box.width, box.height), at).toBeGreaterThanOrEqual(44);

        await shortcut.tap();
        await expect(page, at).toHaveURL(url + "#studio-treatments");
        const bar = page.locator("[data-poster-bar]");
        await expect(bar, at).toHaveAttribute("data-bar-shown", "");
        const bottom = await bar.evaluate((element) => element.getBoundingClientRect().bottom);
        const heading = page.locator("#studio-treatments").getByRole("heading", { level: 2 });
        await expect(heading, at).toHaveAccessibleName(WORDS[locale].section);
        await expect(heading, at).toBeInViewport({ ratio: 1 });
        expect(await heading.evaluate((element) => element.getBoundingClientRect().top), at).toBeGreaterThanOrEqual(bottom);
        await expect(page.locator("#studio-prices fieldset"), at).toBeInViewport({ ratio: 1 });
        await expect(page.locator('#studio-prices li a[data-place="studio"]').first(), at).toBeInViewport({ ratio: 1 });
        await page.context().close();
      }
    });
  }

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: desktop links land on their own headings clear of the bar and stay hidden below the canvas`, async ({ browser }) => {
      const page = await bare(browser, SIZES[4]);
      await page.goto(`/${locale}/p/chilimassage`);
      await page.evaluate(() => document.fonts.ready);
      const url = page.url();
      const nav = page.locator('nav:has(a[href^="#studio-"])');
      const links = nav.getByRole("link");
      await expect(links).toHaveCount(STUDIO_LINKS.length);
      for (const [index, hash] of STUDIO_LINKS.entries()) {
        const link = links.nth(index);
        await expect(link).toHaveAttribute("href", hash);
        await link.click();
        await expect(page).toHaveURL(url + hash);

        const heading = page.locator(hash).getByRole("heading", { level: 2 });
        await expect(heading).toHaveAccessibleName((await link.textContent()) ?? "");
        await expect(heading).toBeVisible();
        await expect(heading).toBeInViewport({ ratio: 1 });
        const bar = page.locator("[data-poster-bar]");
        await expect(bar).toHaveAttribute("data-bar-shown", "");
        const bottom = await bar.evaluate((element) => element.getBoundingClientRect().bottom);
        expect(await heading.evaluate((element) => element.getBoundingClientRect().top), hash).toBeGreaterThanOrEqual(bottom);
        await page.evaluate(() => window.scrollTo(0, 0));
      }

      await page.setViewportSize({ width: 1120, height: 900 });
      await expect(nav).toBeVisible();
      await page.setViewportSize({ width: 1119, height: 900 });
      await expect(nav).toBeHidden();
      const shortcut = page.locator("[data-price-shortcut]");
      await page.setViewportSize({ width: 640, height: 900 });
      await expect(shortcut).toBeHidden();
      await expect(page.locator("header dl dd:visible")).toHaveCount(3);
      await page.setViewportSize({ width: 639, height: 900 });
      await expect(shortcut).toBeVisible();
      await expect(page.locator("header dl dd:visible")).toHaveCount(0);
      await page.setViewportSize(PHONE.viewport);
      await expect(nav).toBeHidden();
      await page.context().close();
    });
  }
});

/**
 * On the canvas Tab starts at the three section links. Both layouts then reach the preview's badge (language, about the preview), the
 * Google score, booking, the price shortcut on phones, calling him, directions, the venue selector and the ten visible studio rates. The three
 * playback buttons follow the monthly enquiry, with a scroll region on a phone. The section action sits beside
 * the heading on a computer or just before the clips on a phone. Without review text, focus goes straight
 * from the clips to the map. The link to all reviews is inside the closed rating popover.
 * No stop is covered by the compact bar.
 */
const START = ["badge", "badge", "rating", "booking"];
const CLIP_STOPS = ["clips", "clips", "clips"];
const PRICES = RATES.filter((rate) => rate.place === "studio").map((rate) => rate.block);
const END = ["map", "map", "map-credit", "map", "google-maps", "apple-maps", "contact", "contact", "contact", "contact", "credit", "footer", "footer"];
const KEYBOARD_PHONE = [...START, "#studio-treatments", "call", "route", "input", ...PRICES, "monthly-offer", "treatments", "clips", ...CLIP_STOPS, ...END];
const KEYBOARD_CANVAS = [...STUDIO_LINKS, ...START, "call", "route", "treatments", "input", ...PRICES, "monthly-offer", ...CLIP_STOPS, ...END];

test.describe("Chili Massage's prepared page by keyboard", () => {
  for (const locale of LOCALES) {
    for (const size of [SIZES[3], SIZES[4]]) {
      const at = `${locale} ${String(size.width)}`;
      test(`${at}: Tab follows the page from ${size.width >= 1120 ? "section links" : "the badge"} to the footer with no stop covered`, async ({ browser }) => {
        const page = await bare(browser, size);
        await page.goto(`/${locale}/p/chilimassage`);
        await page.evaluate(() => document.fonts.ready);
        // The clip rail decides whether it needs its own keyboard stop after hydration.
        await page.waitForFunction(() => {
          const rail = document.querySelector('[data-block="clips"] [data-scroll-track]')?.parentElement;
          return rail !== null && rail !== undefined && Object.keys(rail).some((key) => key.startsWith("__reactFiber"));
        });
        const sequence = size.width < 1024 ? KEYBOARD_PHONE : KEYBOARD_CANVAS;
        const stops: { where: string; name: string; covered: string[] }[] = [];
        for (const expected of sequence) {
          await page.keyboard.press("Tab");
          // Let the compact bar settle after the scroll each keyboard stop causes.
          await page.evaluate(async () => {
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            await new Promise((resolve) => setTimeout(resolve, 100));
            const until = Date.now() + 2_000;
            while (Date.now() < until && document.getAnimations().some((animation) => animation instanceof CSSTransition && animation.playState === "running")) {
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
          });
          const stop = await page.evaluate(() => {
            const element = document.activeElement;
            if (!element || element === document.body) return null;
            const where = element.matches("[data-chili-rating]")
              ? "rating"
              : element.closest("[data-preview-badge]")
                ? "badge"
                : element.closest("a[data-credit]")
                  ? "credit"
                  : element.closest("footer")
                    ? "footer"
                    : (element.closest("[data-block]")?.getAttribute("data-block") ?? element.tagName.toLowerCase());
            // What is painted at the stop's middle and inside its four corners: the stop itself, or what covers it. A
            // rounded stop's corners are measured inside its curve (a clip's round button: its box's corners lie outside
            // the disc, over the clip it stands on).
            const box = element.getBoundingClientRect();
            const radius = Math.min(parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, box.width / 2, box.height / 2);
            const inset = Math.max(3, radius * (1 - Math.SQRT1_2) + 2);
            const points = [
              [box.left + box.width / 2, box.top + box.height / 2],
              [box.left + inset, box.top + inset],
              [box.right - inset, box.top + inset],
              [box.left + inset, box.bottom - inset],
              [box.right - inset, box.bottom - inset],
            ] as const;
            const covered = points.flatMap(([x, y]) => {
              if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return [`outside the view at ${String(Math.round(x))},${String(Math.round(y))}`];
              const hit = document.elementFromPoint(x, y);
              if (!hit || element.contains(hit) || hit.contains(element)) return [];
              const by = hit.closest("[data-poster-bar]") ? "the bar" : `${hit.tagName.toLowerCase()}.${(hit.getAttribute("class") ?? "").split(" ").slice(0, 2).join(".")}`;
              return [`covered by ${by} at ${String(Math.round(x))},${String(Math.round(y))}`];
            });
            const link = element.closest<HTMLAnchorElement>('nav a[href^="#studio-"], a[data-price-shortcut]');
            return { where: link?.hash ?? where, name: (element.getAttribute("aria-label") ?? element.textContent).replace(/\s+/gu, " ").trim().slice(0, 40), covered };
          });
          expect(stop?.where, at).toBe(expected);
          if (!stop) break;
          stops.push(stop);
        }
        for (const stop of stops) expect(stop.covered, `${at}: ${stop.where} "${stop.name}"`).toEqual([]);
        // Walking the page never writes a visitor preference.
        expect(await page.evaluate(() => window.localStorage.length + window.sessionStorage.length), at).toBe(0);
        await page.context().close();
      });
    }
  }
});

test.describe("Chili Massage's share card", () => {
  test("de, en and ar: the page names its card, which answers as a picture kept out of search (P9)", async ({ request }) => {
    for (const locale of LOCALES) {
      const page = await request.get(`/${locale}/p/chilimassage`);
      expect(page.status(), locale).toBe(200);
      expect(page.headers()["set-cookie"], locale).toBeUndefined();
      const card = /<meta property="og:image" content="([^"]+)"/u.exec(await page.text())?.[1];
      expect(card, locale).toBeDefined();
      const image = await request.get(new URL(card ?? "", page.url()).pathname);
      expect(image.status(), locale).toBe(200);
      expect(image.headers()["content-type"], locale).toMatch(/^image\//u);
      expect(image.headers()["x-robots-tag"], locale).toMatch(/noindex/u);
      expect(image.headers()["x-robots-tag"], locale).toMatch(/noimageindex/u);
      expect(image.headers()["set-cookie"], locale).toBeUndefined();
    }
  });
});
