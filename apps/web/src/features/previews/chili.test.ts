import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { barLink, blockSchema, pageSchema, profileSchema, type Block, type Page } from "@linkyo/blocks";
import { creatorTokens } from "@linkyo/tokens";
import { auditPalette, resolveCreatorTheme } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { edgeColumns, lumaBlocks, NEAR_BLACK } from "@/features/creator/jpeg-luma";
import { canvasDesktop, profileLinks } from "@/features/directions/poster/desk";
import { groupSections, paragraphs } from "@/features/directions/poster/sections";
import { documentEligibility, documentLinks } from "@/features/documents/offer";
import { servePreviewDocument } from "@/features/documents/serve";
import { clipStills } from "@/features/examples/clip-stills";
import { exampleMedia } from "@/features/examples/media";

import { CHILI_BOOKING_URL, CHILI_CLIPS, CHILI_HOURS, CHILI_OFFER, CHILI_PHONE, CHILI_THEME, CHILI_VISIT_KM, chiliHours, chiliMonthlyPlan, chiliServiceUrl, type ChiliPlace, type ChiliTreatmentId } from "./chili";
import { resolvePreviewTheme } from "./chili-theme";
import { forClaim } from "./claim";
import { previewMedia } from "./preview-media";
import { PREVIEWS, previewPage } from "./registry";

const LOCALES = ["de", "en", "ar"] as const;
const pages = Object.fromEntries(LOCALES.map((locale) => [locale, previewPage("chilimassage", locale)?.page])) as Record<(typeof LOCALES)[number], Page | undefined>;
const BOOKING = "https://yipi.life/p/vitaliiquandt";
/** Stills (frame 0) and loops in the order shown at the end of Massagen & Preise. */
const CLIPS = ["chili-clip-oil", "chili-clip-stones", "chili-clip-calm"].map((key) => ({ key, still: `sample:ex-clip-${key}`, motion: `sample:motion-${key}` }));
/** The candlelit film that stood there before them: gone from the page and from the repository. */
const FILM = { still: "ex-film-chili", motion: "chili-film" } as const;
/** The drawn hot-stone card and clips that stood there before: gone from the page and from the repository. */
const DRAWN = ["ex-chili-scene", "ex-clip-chili-stones", "ex-clip-chili-candles", "ex-clip-chili-bowl", "motion-chili-stones", "motion-chili-candles", "motion-chili-bowl"] as const;
const web = (...parts: string[]) => join(process.cwd(), ...parts);
/** The theme's tile colour: his photo's backdrop was set to it. */
const TILE = resolveCreatorTheme(PREVIEWS.chilimassage?.theme ?? CHILI_THEME, { rtlScript: false }).palette.surface2;
/** A hex colour's JPEG luma (BT.601), as lumaBlocks reads a file. */
const luma = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
/** The mean luma along a JPEG's top edge (its first row of 8 × 8 blocks). */
const topEdge = (file: Buffer) => {
  const blocks = lumaBlocks(file);
  const columns = Math.ceil(blocks.width / 8);
  return Array.from({ length: columns }, (_, col) => blocks.mean(col, 0)).reduce((sum, value) => sum + value, 0) / columns;
};

/** Every address the page links to. */
function addresses(page: Page): string[] {
  return [
    ...(page.profile.stats ?? []).flatMap((stat) => (stat.url ? [stat.url] : [])),
    ...page.blocks.flatMap((block: Block): string[] => {
      switch (block.type) {
        case "link":
        case "card":
          return [block.url];
        case "image":
          return block.url ? [block.url] : [];
        case "socials":
        case "shorts":
          return block.items.map((item) => item.url);
        case "header":
          return block.action ? [block.action.url] : [];
        case "contact":
          return [block.primary.url, ...(block.links ?? []).map((link) => link.url)];
        default:
          return [];
      }
    }),
  ];
}

/** Every picture the page shows. */
function pictures(page: Page): string[] {
  return [
    page.profile.avatar.src,
    ...(page.profile.hero ? [page.profile.hero.src] : []),
    ...page.blocks.flatMap((block) => {
      if (block.type === "gallery") return block.images.map((image) => image.src);
      if (block.type === "image") return [block.image.src];
      if (block.type === "about" && block.portrait) return [block.portrait.src];
      if (block.type === "card") return [block.image.src];
      if (block.type === "shorts") return block.items.map((item) => item.poster.src);
      return [];
    }),
  ];
}

/** An MP4's top-level boxes in file order ("ftyp", "moov", "mdat" …), and the handler types of its moov's tracks. */
function mp4Boxes(file: Buffer): { order: string[]; handlers: string[]; size: [number, number] | null } {
  const order: string[] = [];
  let moov: Buffer | undefined;
  for (let at = 0; at + 8 <= file.length; ) {
    const size32 = file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    const size = size32 === 1 ? Number(file.readBigUInt64BE(at + 8)) : size32 === 0 ? file.length - at : size32;
    order.push(type);
    if (type === "moov") moov = file.subarray(at, at + size);
    if (size < 8) break;
    at += size;
  }
  const handlers: string[] = [];
  for (let at = moov?.indexOf("hdlr") ?? -1; moov && at >= 0; at = moov.indexOf("hdlr", at + 4)) handlers.push(moov.toString("latin1", at + 12, at + 16));
  // The H.264 sample entry ("avc1") carries the picture's size: 24 bytes after its type, width then height.
  const avc1 = moov?.indexOf("avc1") ?? -1;
  const size: [number, number] | null = moov && avc1 >= 0 ? [moov.readUInt16BE(avc1 + 28), moov.readUInt16BE(avc1 + 30)] : null;
  return { order, handlers, size };
}

/** A JPEG's real size, from its first SOF0/SOF2 marker: [width, height]. */
function jpegSize(file: Buffer): [number, number] {
  const at = file.findIndex((byte, i) => byte === 0xff && (file[i + 1] === 0xc0 || file[i + 1] === 0xc2));
  expect(at).toBeGreaterThan(0);
  return [file.readUInt16BE(at + 7), file.readUInt16BE(at + 5)];
}

describe("Chili Massage's preview", () => {
  it.each(LOCALES)("keeps the studio colours legible and scoped to Chili in %s", (locale) => {
    const base = resolveCreatorTheme(CHILI_THEME, { rtlScript: locale === "ar" });
    expect(resolvePreviewTheme("another-studio", CHILI_THEME, locale)).toEqual(base);

    const { cssVars, palette } = resolvePreviewTheme("chilimassage", CHILI_THEME, locale);
    expect(palette.bg).not.toBe(base.palette.bg);
    expect(cssVars["--creator-portrait-bg"]).toBe(base.palette.bg);
    expect(cssVars["--creator-portrait-ink"]).toBe(base.palette.accent);
    expect(cssVars["--creator-bg"]).toBe(palette.bg);
    expect(cssVars["--creator-accent"]).toBe(palette.accent);
    expect(cssVars["--creator-surface-2"]).toBe(palette.surface2);
    expect(auditPalette(palette).filter((check) => !check.pass)).toEqual([]);
  });

  it("is valid in German, English and Arabic; Arabic only on the Arabic page", () => {
    for (const locale of LOCALES) {
      const page = pages[locale];
      expect(pageSchema.safeParse(page).success, locale).toBe(true);
      expect(page?.profile.locale).toBe(locale);
      expect(/[\u0600-\u06FF]/.test(JSON.stringify(page)), locale).toBe(locale === "ar");
    }
  });

  it("is a private preview: not verified, no invite yet, no example states", () => {
    const preview = PREVIEWS.chilimassage;
    expect(preview?.username).toBe("chilimassage");
    expect(preview?.invite).toBeUndefined();
    expect(preview?.verified).toBeUndefined();
    expect(preview?.sample).toBeUndefined();
    expect(preview?.concept).toBeUndefined();
    for (const page of Object.values(pages)) expect(page?.profile.verified).toBe(false);
  });

  it("links only to his own listings, his studio's address and phone, and his two Instagram accounts", () => {
    const allowed = new Set([
      BOOKING,
      "https://maps.app.goo.gl/C9MPUHa6MuaKneYc9",
      // Directions to the studio's address, the one his booking profile and Google listing give.
      "https://www.google.com/maps/dir/?api=1&destination=Wexstra%C3%9Fe%2036%2C%2020355%20Hamburg",
      "https://maps.apple.com/?daddr=Wexstra%C3%9Fe%2036%2C%2020355%20Hamburg",
      "tel:+49%20176%2041412161",
      "https://www.instagram.com/chilimassage/",
      "https://www.instagram.com/chilimassage.de/",
    ]);
    for (const page of Object.values(pages)) {
      const links = page ? addresses(page) : [];
      expect(links.length).toBeGreaterThan(10);
      for (const link of links) expect(allowed.has(link), link).toBe(true);
      // Both of his Instagram accounts are on the page.
      expect(links).toContain("https://www.instagram.com/chilimassage/");
      expect(links).toContain("https://www.instagram.com/chilimassage.de/");
      // The unrelated business with the same name is never linked or named.
      expect(JSON.stringify(page)).not.toContain("chili-massage.de");
    }
  });

  it("opens with his own photo, edge to edge, on the page's own tile colour, and shows it once", () => {
    const file = readFileSync(web("src", "assets", "previews", "chili-portrait.jpg"));
    expect(jpegSize(file)).toEqual([960, 1200]);
    // The colour a phone's top bar takes from the photo: the backdrop it was prepared on, the theme's tile colour
    // (if the theme's neutral changes, the photo has to be prepared again), as light as the file's top edge.
    expect(TILE).toBe("#EFE8E2");
    expect(Math.abs(luma(TILE) - topEdge(file))).toBeLessThan(4);
    // His avatar comes from the same prepared file: the compact bar's circle is as warm as the photo.
    const avatar = readFileSync(web("src", "assets", "previews", "chili-avatar.jpg"));
    expect(jpegSize(avatar)).toEqual([512, 512]);
    expect(Math.abs(luma(TILE) - topEdge(avatar))).toBeLessThan(4);
    for (const page of Object.values(pages)) {
      const hero = page?.profile.hero;
      expect(hero).toMatchObject({ src: "sample:pv-chili-portrait", tone: "light", focal: [0.45, 0.3], w: 960, h: 1200, top: TILE });
      // His crossed arms are part of the portrait: it fades only in its last band, not from the middle.
      expect(hero?.fade).toBe("short");
      // No moving picture over it: his face is the picture.
      expect(page?.profile.motion).toBeUndefined();
      // About does not repeat his face.
      const about = page?.blocks.find((block) => block.type === "about");
      expect(about?.type === "about" && about.portrait).toBeFalsy();
    }
    expect(pages.de?.profile.hero?.alt).toMatch(/^Vitalii /u);
    expect(pages.en?.profile.hero?.alt).toMatch(/^Vitalii /u);
    expect(pages.ar?.profile.hero?.alt).toMatch(/^فيتالي /u);
    // The avatar's words in the page's language.
    expect(pages.de?.profile.avatar.alt).toBe("Vitalii, Chili Massage");
    expect(pages.ar?.profile.avatar.alt).toMatch(/^فيتالي، /u);
  });

  it("shows only his own photo, the map we drew and the clips' stills, served by Linkyo, and none in which a client can be recognised", () => {
    // The map in the page's language: its walk and its credit in German, English or Arabic (map-image-english-only).
    const maps = { de: "sample:pv-chili-map-de", en: "sample:pv-chili-map", ar: "sample:pv-chili-map-ar" } as const;
    for (const locale of LOCALES) {
      const page = pages[locale];
      expect(page ? pictures(page) : [], locale).toEqual(["sample:pv-chili-avatar", "sample:pv-chili-portrait", ...CLIPS.map((clip) => clip.still), maps[locale]]);
      expect(page?.profile.avatar).toMatchObject({ w: 512, h: 512 });
      // Nothing of the drawn hot-stone card and clips, nor of the film, is left on the page.
      for (const key of [...DRAWN, FILM.still, FILM.motion]) expect(JSON.stringify(page), key).not.toContain(key);
    }
    for (const src of ["sample:pv-chili-avatar", "sample:pv-chili-portrait", ...Object.values(maps)]) expect(Object.hasOwn(previewMedia, src), src).toBe(true);
    // The three maps are one drawing: the same size (a PNG's width and height stand at bytes 16 and 20).
    for (const name of ["chili-map.png", "chili-map-de.png", "chili-map-ar.png"]) {
      const png = readFileSync(web("src", "assets", "previews", name));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], name).toEqual([1600, 900]);
    }
    // The clips are licensed stock footage, not his photos: their stills live with the example clips' stills, never
    // with his own pictures.
    for (const clip of CLIPS) {
      expect(Object.hasOwn(clipStills, clip.still), clip.key).toBe(true);
      expect(Object.hasOwn(previewMedia, clip.still), clip.key).toBe(false);
    }
    // The film left the repository with its still: no file and no key of it remain.
    expect(Object.hasOwn(exampleMedia, `sample:${FILM.still}`)).toBe(false);
    expect(existsSync(web("src", "assets", "examples", `${FILM.still}.jpg`))).toBe(false);
    expect(existsSync(web("public", "media", "motion", `${FILM.motion}.mp4`))).toBe(false);
    // The drawn card and clips left the repository with the page (their scene stays in the media-assets skill), and
    // so did the 4:5 header clip of the Laufbahn version.
    for (const key of ["ex-chili-scene", "ex-clip-chili-stones", "ex-clip-chili-candles", "ex-clip-chili-bowl", "ex-clip-chili-massage"]) {
      expect(Object.hasOwn(exampleMedia, `sample:${key}`), key).toBe(false);
      expect(existsSync(web("src", "assets", "examples", `${key}.jpg`)), key).toBe(false);
    }
    for (const key of ["chili-stones", "chili-candles", "chili-bowl", "chili-massage"]) expect(existsSync(web("public", "media", "motion", `${key}.mp4`)), key).toBe(false);
    // The photos with his client wait for her consent (KUG § 22): none of them is shipped, and the calf photo is gone.
    expect(Object.keys(previewMedia).filter((key) => key.startsWith("sample:pv-chili-")).sort()).toEqual([
      "sample:pv-chili-avatar",
      "sample:pv-chili-map",
      "sample:pv-chili-map-ar",
      "sample:pv-chili-map-de",
      "sample:pv-chili-portrait",
    ]);
  });

  it("closes Massagen & Preise with three clips after all six treatments, each with a general booking link and a shared stock footage caption below", () => {
    // Each clip's link is his booking in the page's own words for it (the compact bar's and the band's), never a
    // treatment: stock footage of strangers' hands, a massage candle and a still life stands for none of his (§ 5 UWG).
    const titles = { de: "Online buchen", en: "Book online", ar: "احجز موعدًا" };
    const labels = { de: /^Symbolvideos: /u, en: /^Stock footage: /u, ar: /^فيديوهات تعبيرية: /u };
    const said = { de: /^Video: /u, en: /^Video: /u, ar: /^فيديو: /u };
    // No treatment named in a clip's words: none of the price list's names or their first words.
    const treatments = { de: /Klassisch|Rücken|Hot-?Stone|Lomi|Lymph|Massage/iu, en: /classic|back|hot stone|Lomi|lymph|massage/iu, ar: /كلاسيكي|الظهر|الأحجار|لومي|لمفاوي|مساج/u };
    // What a still shows is its clip's frame 0: the oil clip's tealights and the calm clip's stalk come only later.
    const later = /Teelicht|tealight|شموع صغيرة|Halm|stalk|عود عشب/iu;
    // The clips are keyed by their files alone: none is paired with a treatment.
    expect(CHILI_CLIPS).toEqual(CLIPS.map((clip) => ({ key: clip.key })));
    // No role, no place, no "your massage", no health claim: nothing says the hands are his or the room his studio.
    const notHis = /Vitalii|Studio|Chili|Ihre?\b|\byour\b|bei\s|Masseur|Therapeut|therapist|masseuse|entspann|relax|heil|cure|فيتالي|الاستوديو|مساجك|جلستك|مدلك|معالج|استرخاء/iu;
    for (const locale of LOCALES) {
      const blocks = pages[locale]?.blocks ?? [];
      const ids = blocks.map((block) => block.id);
      // Visitors reach the prices before the gallery.
      expect(ids.slice(ids.indexOf("treatments"), ids.indexOf("about")), locale).toEqual([
        "treatments",
        "treatment-classic",
        "treatment-back",
        "treatment-hot-stone",
        "treatment-lomi-lomi",
        "treatment-brazilian-lymph",
        "treatment-lymph",
        "clips",
        "clips-caption",
      ]);
      const row = blocks.find((block) => block.id === "clips");
      if (row?.type !== "shorts") throw new Error(locale);
      // Untitled: the row stays in Massagen & Preise and is named "Clips" by the renderer, not a section of its own.
      expect(row.title, locale).toBeUndefined();
      expect(row.items, locale).toHaveLength(3);
      row.items.forEach((item, index) => {
        const clip = CLIPS[index];
        if (!clip) throw new Error(`${locale} ${index}`);
        // The page's own clip: its still and its loop, both served by Linkyo, 9:16 at 360 × 640.
        expect(item.poster, `${locale} ${clip.key}`).toEqual({ src: clip.still, alt: item.poster.alt, tone: "dark", w: 360, h: 640 });
        expect(item.motion, `${locale} ${clip.key}`).toEqual({ src: clip.motion });
        expect(item.views, `${locale} ${clip.key}`).toBeUndefined();
        // Its words are its link, named by where it leads (WCAG 2.4.4): his booking, as the compact bar names it.
        expect(item.url, `${locale} ${clip.key}`).toBe(BOOKING);
        expect(item.title, `${locale} ${clip.key}`).toBe(titles[locale]);
        expect(item.title, `${locale} ${clip.key}`).not.toMatch(treatments[locale]);
        const bar = blocks.find((block) => block.id === pages[locale]?.profile.barAction);
        expect(bar?.type === "link" && bar.barLabel, `${locale} ${clip.key}`).toBe(item.title);
        // Its still says what it shows (frame 0), as a video, and says nothing of him or his studio.
        expect(item.poster.alt, `${locale} ${clip.key}`).toMatch(said[locale]);
        expect(item.poster.alt.length, `${locale} ${clip.key}`).toBeGreaterThan(30);
        expect(item.poster.alt, `${locale} ${clip.key}`).not.toMatch(notHis);
        expect(item.poster.alt, `${locale} ${clip.key}`).not.toMatch(later);
      });
      // One name, the booking's, for one address; three different descriptions.
      expect(new Set(row.items.map((item) => item.title)).size, locale).toBe(1);
      expect(new Set(row.items.map((item) => item.poster.alt)).size, locale).toBe(3);
      // Their line is words everybody sees, in the same section: stock footage first, then only what is shown.
      const caption = blocks[ids.indexOf("clips") + 1];
      if (caption?.type !== "text") throw new Error(locale);
      expect(caption.text, locale).toMatch(labels[locale]);
      expect(caption.text.length, locale).toBeLessThan(80);
      expect(caption.text, locale).not.toMatch(notHis);
      const section = groupSections(blocks).find((candidate) => candidate.id === "treatments");
      expect(section?.items.slice(-2).map((item) => item.kind === "block" && item.block.id), locale).toEqual(["clips", "clips-caption"]);
      // The film and the drawn card are gone: one row of clips, no other moving picture, no card but the map.
      expect(blocks.filter((block) => block.type === "shorts").map((block) => block.id), locale).toEqual(["clips"]);
      expect(blocks.some((block) => block.type === "image" && block.motion), locale).toBe(false);
      expect(blocks.filter((block) => block.type === "card").map((block) => block.id), locale).toEqual(["map"]);
      // Arabic: the tanween on the letter before the alif ("مساجًا"), never on the alif ("مساجاً").
      if (locale === "ar") expect(JSON.stringify(row), locale).not.toMatch(/\u0627\u064B/u);
    }
    expect(pages.de?.blocks.find((block) => block.id === "clips-caption")).toMatchObject({ text: "Symbolvideos: Kerzenlicht, Öl, Steine und Hände." });
    expect(pages.en?.blocks.find((block) => block.id === "clips-caption")).toMatchObject({ text: "Stock footage: candlelight, oil, stones and hands." });
    expect(pages.ar?.blocks.find((block) => block.id === "clips-caption")).toMatchObject({ text: "فيديوهات تعبيرية: ضوء الشموع والزيت والأحجار والأيدي." });
  });

  it("ships each clip as a 9:16 silent loop of 360 × 640 and at most 250 KB that starts at once, its still frame 0 beside it, credited", () => {
    const credits = readFileSync(web("src", "assets", "examples", "CREDITS.md"), "utf8");
    const pexels = { "chili-clip-oil": "6629846", "chili-clip-stones": "6629947", "chili-clip-calm": "6187882" } as Record<string, string>;
    for (const clip of CLIPS) {
      const file = readFileSync(web("public", "media", "motion", `${clip.key}.mp4`));
      // 360 × 640: a clip is at most 40 % of a phone's row and a quarter of the canvas, so a larger file would only
      // cost a phone's data. At most 250 KB, the phone rendition's cap for motion clips (docs/PROGRAMME.md H1 item 6).
      expect(file.length, clip.key).toBeLessThanOrEqual(250_000);
      const { order, handlers, size } = mp4Boxes(file);
      expect(size, clip.key).toEqual([360, 640]);
      // faststart: the index before the frames, so a phone starts playing before the whole file has come.
      expect(order.indexOf("moov"), clip.key).toBeGreaterThanOrEqual(0);
      expect(order.indexOf("moov"), clip.key).toBeLessThan(order.indexOf("mdat"));
      // One picture track and no sound.
      expect(handlers.filter((handler) => handler === "vide"), clip.key).toHaveLength(1);
      expect(handlers, clip.key).not.toContain("soun");
      // Its still: the clip's frame 0, beside it (named by its content, examples/clip-stills.ts), of the size the
      // registry states.
      const registered = clipStills[clip.still as keyof typeof clipStills];
      expect(registered.src, clip.key).toMatch(new RegExp(`^/media/motion/${clip.key}\\.[0-9a-f]{8}\\.jpg$`, "u"));
      expect([registered.width, registered.height], clip.key).toEqual([360, 640]);
      const still = readFileSync(web("public", ...registered.src.split("/").filter(Boolean)));
      expect(jpegSize(still), clip.key).toEqual([360, 640]);
      // The clip is shown to its frame's edges: no band of near black in the outer 2 % on either side.
      const blocks = lumaBlocks(still);
      for (const side of ["left", "right"] as const) {
        const columns = edgeColumns(blocks, side, 0.02);
        expect(columns.length, `${clip.key} ${side}`).toBeGreaterThan(0);
        for (const value of columns) expect(value, `${clip.key}, ${side} edge`).toBeGreaterThan(NEAR_BLACK);
      }
      // Credited under its still's name: the Pexels clip it is cut from, under the Pexels License.
      const rows = credits.split("\n").filter((line) => line.startsWith(`| ${registered.src.split("/").at(-1) ?? ""} |`));
      expect(rows, clip.key).toHaveLength(1);
      expect(rows[0], clip.key).toMatch(new RegExp(`\\| https://www\\.pexels\\.com/video/[a-z0-9-]+-${pexels[clip.key]}/ \\| Pexels License \\|$`, "u"));
    }
    // No file of the film is left, and no credit of it or of the drawn pictures.
    expect(existsSync(web("public", "media", "motion", `${FILM.motion}.mp4`))).toBe(false);
    expect(existsSync(web("src", "assets", "examples", `${FILM.still}.jpg`))).toBe(false);
    expect(credits).not.toMatch(/ex-film-chili|chili-film|ex-chili-scene|ex-clip-chili-(stones|candles|bowl|massage)/u);
  });

  it("opens with the booking, then calling him and the way there, and the compact bar offers the booking", () => {
    for (const locale of LOCALES) {
      const page = pages[locale];
      if (!page) throw new Error(locale);
      // The untitled first section: plain links only, so the hero sets them under his words.
      const opening = profileLinks(groupSections(page.blocks));
      const links = (opening?.items ?? []).flatMap((item) => (item.kind === "block" && item.block.type === "link" ? [item.block] : []));
      expect(links.map((link) => link.id), locale).toEqual(["booking", "call", "route"]);
      expect(links[0], locale).toMatchObject({ url: BOOKING, highlight: true, icon: "calendar" });
      expect(links[1]?.url, locale).toBe("tel:+49%20176%2041412161");
      expect(links[2]?.url, locale).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\//u);
      expect(links.slice(1).every((link) => !link.highlight), locale).toBe(true);
      expect(page.profile.barAction, locale).toBe("booking");
      expect(barLink(page.blocks, page.profile.barAction)?.url, locale).toBe(BOOKING);
      // No icon row under the actions: his two Instagram accounts stand by their handles in the closing band.
      expect(page.blocks.some((block) => block.type === "socials"), locale).toBe(false);
      // The closing band's action is the same booking, so the hero, which opens with it, does not offer it twice.
      const contact = page.blocks.at(-1);
      expect(contact?.type === "contact" && contact.primary.url, locale).toBe(BOOKING);
      expect(page.blocks.filter((block) => block.type === "contact"), locale).toHaveLength(1);
    }
  });

  it("numbers three sections like Elijah's: prices, about, the way there; then closes with the booking band", () => {
    const titled = (page: Page | undefined) => groupSections(page?.blocks ?? []).flatMap((section) => (section.title === null ? [] : [section.title]));
    expect(titled(pages.de)).toEqual(["Massagen & Preise", "Über Vitalii", "Anfahrt"]);
    expect(titled(pages.en)).toEqual(["Massages & prices", "About Vitalii", "Finding the studio"]);
    expect(titled(pages.ar)).toEqual(["أنواع المساج والأسعار", "عن فيتالي", "الوصول إلى الاستوديو"]);
    for (const page of Object.values(pages)) {
      const ids = (page?.blocks ?? []).map((block) => block.id);
      for (const gone of ["more", "call-hours", "instagram-main", "instagram-de"]) expect(ids, gone).not.toContain(gone);
      // The band is a section of its own, the page's last.
      expect(groupSections(page?.blocks ?? []).at(-1)?.items.map((item) => (item.kind === "block" ? item.block.id : item.kind))).toEqual(["contact"]);
    }
    for (const page of Object.values(pages)) {
      const treatments = page?.blocks.find((block) => block.id === "treatments");
      expect(treatments?.type === "header" && treatments.action?.url).toBe(BOOKING);
    }
  });

  it("credits OpenStreetMap under the map in a short form its guidelines accept, the licence's address printed, outside the map's link", () => {
    // The owner's choice (22 Dec 2026): a short line the OSMF Attribution Guidelines accept. They ask for attribution
    // "to “OpenStreetMap”" and list "© OpenStreetMap" among the accepted historical forms; a line that cannot link
    // "OpenStreetMap" to openstreetmap.org/copyright prints that address instead. No "Karte:"/"Map:"/"الخريطة:", no
    // contributors, no "ODbL": the line is the same in every language.
    const bare = (text: string) => text.replaceAll(/[\u200E\u200F\u2066-\u2069]/gu, "");
    for (const locale of LOCALES) {
      const blocks = pages[locale]?.blocks ?? [];
      const map = blocks.find((block) => block.id === "map");
      if (map?.type !== "card") throw new Error(locale);
      // The map's link is named by the address and the way, not the licence.
      expect(map.description, locale).not.toMatch(/OpenStreetMap|ODbL/u);
      // The credit closes Anfahrt, under the map's two links, in the same section.
      const credit = blocks.find((block) => block.id === "map-credit");
      if (credit?.type !== "text") throw new Error(locale);
      // A no-break space keeps "©" with "OpenStreetMap".
      expect(bare(credit.text), locale).toBe("©\u00A0OpenStreetMap · openstreetmap.org/copyright");
      expect(credit.text, locale).not.toMatch(/Karte|Map:|الخريطة|Mitwirkende|contributors|مساهم|ODbL/u);
      expect(credit.size, locale).toBe("small");
      const ids = blocks.map((block) => block.id);
      expect(ids.slice(ids.indexOf("map"), ids.indexOf("map-credit") + 1), locale).toEqual(["map", "google-maps", "apple-maps", "map-credit"]);
      const section = groupSections(blocks).find((candidate) => candidate.items.some((item) => item.kind === "block" && item.block.id === "map"));
      expect(section?.items.some((item) => item.kind === "block" && item.block.id === "map-credit"), locale).toBe(true);
    }
    // Arabic: two Latin runs, each isolated, so "©" stays in front of OpenStreetMap and the line reads right to left
    // (U+200F first: the text block's dir="auto" finds no Arabic letter in it).
    const ar = pages.ar?.blocks.find((block) => block.id === "map-credit");
    expect(ar?.type === "text" && ar.text).toBe("\u200F\u2066©\u00A0OpenStreetMap\u2069 · \u2066openstreetmap.org/copyright\u2069");
    for (const locale of ["de", "en"] as const) {
      const credit = pages[locale]?.blocks.find((block) => block.id === "map-credit");
      expect(credit?.type === "text" && credit.text, locale).toBe("©\u00A0OpenStreetMap · openstreetmap.org/copyright");
    }
  });

  it("states his booking profile's prices, the same in every language", () => {
    const prices = (page: Page | undefined) =>
      (page?.blocks ?? []).flatMap((block) => (block.type === "link" && block.id.startsWith("treatment-") ? [`${block.id}:${(block.subtitle ?? "").match(/\d+(?=\s?€|\u00A0€|\u2069)|(?<=€)\d+/g)?.join(",") ?? ""}`] : []));
    // Each length's studio price with its home visit beside it (21 Dec 2026: the 90-minute classic at home is €119).
    expect(prices(pages.de)).toEqual([
      "treatment-classic:69,99,89,119",
      "treatment-back:39,99,69,99",
      "treatment-hot-stone:99,129",
      "treatment-lomi-lomi:79,109",
      "treatment-brazilian-lymph:99,120",
      "treatment-lymph:99,109",
    ]);
    expect(prices(pages.en)).toEqual(prices(pages.de));
    // A length only where his listing names one: the €99 Hot Stone, the Brazilian and the €99 lymphatic massage show their price alone.
    const lengths = (page: Page | undefined) =>
      (page?.blocks ?? []).flatMap((block) => (block.type === "link" && block.id.startsWith("treatment-") ? [`${block.id}:${(block.subtitle ?? "").match(/\d+(?=\u00A0(?:Min\.|min))/g)?.join(",") ?? ""}`] : []));
    expect(lengths(pages.de)).toEqual([
      "treatment-classic:60,90",
      "treatment-back:30,60",
      "treatment-hot-stone:90",
      "treatment-lomi-lomi:60,90",
      "treatment-brazilian-lymph:",
      "treatment-lymph:90",
    ]);
    expect(lengths(pages.en)).toEqual(lengths(pages.de));
  });

  it.each([
    ["de", "60\u00A0Min.", "10\u00A0%", "69\u00A0€", "62,10\u00A0€", "6,90\u00A0€"],
    ["en", "60\u00A0min", "10%", "€69", "€62.10", "€6.90"],
    ["ar", "60\u00A0دقيقة", "10%", "69\u00A0€", "62.10\u00A0€", "6.90\u00A0€"],
  ] as const)("shows the 10% monthly discount on one studio session in %s", (locale, duration, percent, single, monthly, saving) => {
    expect(chiliMonthlyPlan(locale)).toEqual({ duration, percent, single, monthly, saving });
    expect(JSON.stringify(pages[locale])).not.toContain(monthly);
  });

  it("keeps his facts in one exported source, as yipi listed them on 25 Dec 2026", () => {
    expect(CHILI_BOOKING_URL).toBe(BOOKING);
    expect(CHILI_PHONE).toBe("tel:+49%20176%2041412161");
    expect(CHILI_VISIT_KM).toBe(20);
    // Monday to Saturday 9:00–13:00 and 14:00–20:00, Sunday closed (minutes after midnight, ISO weekdays).
    for (const day of [1, 2, 3, 4, 5, 6] as const) expect(CHILI_HOURS[day], String(day)).toEqual([[540, 780], [840, 1200]]);
    expect(CHILI_HOURS[7]).toEqual([]);
    expect(Object.keys(CHILI_OFFER).sort()).toEqual(["back", "brazilian-lymph", "classic", "hot-stone", "lomi-lomi", "lymph"]);
    // The 90-minute classic massage at home is €119.
    expect(CHILI_OFFER.classic.stated).toContainEqual([90, "visit", 119]);
    // Hot Stone has two entries: €99 without a length, and 90 minutes for €129, in the studio only.
    expect(CHILI_OFFER["hot-stone"]).toEqual({ stated: [[90, "studio", 129]], unstated: { studio: 99 }, entries: { 90: "90 min Hot Stone Massage" } });
  });

  it("opens every price at its own entry on yipi: the free times in the studio, the address for a home visit", () => {
    const urls = (Object.entries(CHILI_OFFER) as [ChiliTreatmentId, (typeof CHILI_OFFER)[ChiliTreatmentId]][]).flatMap(([id, offer]) => [
      ...offer.stated.map(([minutes, place]) => ({ place, url: chiliServiceUrl(id, place, minutes) })),
      ...(Object.keys(offer.unstated ?? {}) as ChiliPlace[]).map((place) => ({ place, url: chiliServiceUrl(id, place) })),
    ]);
    const entry = (url: string) => new URL(url).searchParams.get("serviceId") ?? "";
    for (const { place, url } of urls) {
      expect(url).toMatch(place === "studio" ? /^https:\/\/yipi\.life\/p\/vitaliiquandt\/booking\/date\?serviceId=[0-9a-f]{32}&serviceLocationType=STUDIO$/u : /^https:\/\/yipi\.life\/p\/vitaliiquandt\/booking\/location\?serviceId=[0-9a-f]{32}$/u);
    }
    // Eleven entries, each with its one studio price; a home visit books the entry of its studio length.
    const studio = urls.filter(({ place }) => place === "studio").map(({ url }) => entry(url));
    expect(studio).toHaveLength(11);
    expect(new Set(studio).size).toBe(11);
    for (const { url } of urls) expect(studio).toContain(entry(url));
  });

  it("derives the opening hours from CHILI_HOURS in every language: Monday to Saturday 9–13 and 14–20, a closed Sunday left out", () => {
    const plain = (text: string) => text.replaceAll(/[\u00A0]/gu, " ").replaceAll(/[\u200F\u2060\u2066-\u2069]/gu, "");
    expect(plain(chiliHours("de"))).toBe("Mo–Sa 9–13 und 14–20 Uhr");
    // A range's dash never ends a line (a word joiner after it), and "Uhr" keeps to its hours: on a 320 px phone the
    // band broke "9– / 13" and left "Uhr." alone.
    for (const locale of ["de", "en"] as const) expect(chiliHours(locale), locale).not.toMatch(/–(?!\u2060)/u);
    expect(chiliHours("de")).toContain("14–\u206020\u00A0Uhr");
    expect(plain(chiliHours("en"))).toBe("Mon–Sat 9am–1pm and 2–8pm");
    expect(plain(chiliHours("ar"))).toBe("الاثنين–السبت من 9 إلى 13 ومن 14 إلى 20");
    // Each range stays on one line in Arabic, where an isolated "9–13" would read end first.
    for (const range of ["من 9 إلى 13", "ومن 14 إلى 20"]) expect(chiliHours("ar"), range).toContain(range.replaceAll(" ", "\u00A0"));
    // Derived, not written out: another week gives other words.
    expect(plain(chiliHours("de", { ...CHILI_HOURS, 6: [[600, 960]], 7: [] }))).toBe("Mo–Fr 9–13 und 14–20 Uhr, Sa 10–16 Uhr");
    expect(plain(chiliHours("de", { ...CHILI_HOURS, 7: [[540, 1140]] }))).toBe("Mo–Sa 9–13 und 14–20 Uhr, So 9–19 Uhr");
    expect(plain(chiliHours("en", { ...CHILI_HOURS, 7: [[570, 1110]] }))).toBe("Mon–Sat 9am–1pm and 2–8pm, Sun 9:30am–6:30pm");
    expect(plain(chiliHours("ar", { ...CHILI_HOURS, 7: [[540, 1140]] }))).toBe("الاثنين–السبت من 9 إلى 13 ومن 14 إلى 20، والأحد من 9 إلى 19");
  });

  it("shows every price of his offer in its treatment's row, and no length his listing does not state, in every language", () => {
    // Lines apart, so the price closing one line never runs into the length opening the next.
    const flat = (text: string) => text.replaceAll("\n", " | ").replaceAll("\u00A0", " ").replaceAll(/[\u200F\u2060\u2066-\u2069]/gu, "");
    for (const locale of LOCALES) {
      for (const [id, offer] of Object.entries(CHILI_OFFER) as [ChiliTreatmentId, (typeof CHILI_OFFER)[ChiliTreatmentId]][]) {
        const row = pages[locale]?.blocks.find((block) => block.id === `treatment-${id}`);
        if (row?.type !== "link") throw new Error(`${locale} ${id}`);
        const text = flat(`${row.title} ${row.subtitle ?? ""}`);
        const euros = [...offer.stated.map(([, , euro]) => euro), ...Object.values(offer.unstated ?? {})];
        for (const euro of euros) expect(text, `${locale} ${id} €${String(euro)}`).toMatch(new RegExp(`(?:€ ?${String(euro)}|(?<!\\d)${String(euro)} ?€)(?!\\d)`, "u"));
        // Every amount shown is one of his.
        const shown = [...text.matchAll(/€ ?(\d+)|(\d+) ?€/gu)].map((match) => Number(match[1] ?? match[2]));
        for (const euro of shown) expect(euros, `${locale} ${id} shows €${String(euro)}`).toContain(euro);
        // Lengths: only those his listing names, and each of them.
        const stated = new Set(offer.stated.map(([minutes]) => minutes));
        const lengths = [...text.matchAll(/(\d+) ?(?:Min\.|min\b|دقيقة)/gu)].map((match) => Number(match[1]));
        for (const minutes of lengths) expect([...stated], `${locale} ${id} shows ${String(minutes)} min`).toContain(minutes);
        for (const minutes of stated) expect(lengths, `${locale} ${id} names ${String(minutes)} min`).toContain(minutes);
      }
    }
  });

  it("keeps wellness in both lymphatic massage titles without a separate paragraph below the prices", () => {
    const words = { de: "Wellness", en: "wellness", ar: "للعناية والاسترخاء" };
    for (const locale of LOCALES) {
      const blocks = pages[locale]?.blocks ?? [];
      for (const id of ["treatment-brazilian-lymph", "treatment-lymph"]) {
        const block = blocks.find((candidate) => candidate.id === id);
        expect(block?.type === "link" && block.title, `${locale} ${id}`).toContain(words[locale]);
        // The dash keeps to the word before it, so no line on a phone starts with it.
        expect(block?.type === "link" && block.title, `${locale} ${id}`).toContain("\u00A0– ");
        expect(block?.type === "link" && block.title, `${locale} ${id}`).not.toContain(" – ");
      }
      expect(blocks.some((block) => block.id === "treatments-note"), locale).toBe(false);
    }
  });

  it("introduces his studies and massage training, then names the booking and contact actions", () => {
    const wanted = {
      de: { bio: "Ich habe in Polen Physiotherapie studiert und in Thailand einen Massagekurs besucht.", booking: "Auf yipi · Studio oder Hausbesuch", bar: "Online buchen", call: "Anrufen" },
      en: { bio: "I studied physiotherapy in Poland and took a massage course in Thailand.", booking: "On yipi · studio or home visit", bar: "Book online", call: "Call" },
      ar: { bio: "درستُ العلاج الطبيعي في بولندا وتدرّبتُ على المساج في تايلاند.", booking: "عبر \u2066yipi\u2069 · في الاستوديو أو في\u00A0منزلك", bar: "احجز موعدًا", call: "اتصل" },
    };
    for (const locale of LOCALES) {
      const page = pages[locale];
      const blocks = page?.blocks ?? [];
      const link = (id: string) => {
        const block = blocks.find((candidate) => candidate.id === id);
        if (block?.type !== "link") throw new Error(`${locale} ${id}`);
        return block;
      };
      expect(page?.profile.bio, locale).toBe(wanted[locale].bio);
      expect(link("booking").subtitle, locale).toBe(wanted[locale].booking);
      expect(link("booking").barLabel, locale).toBe(wanted[locale].bar);
      const treatments = blocks.find((block) => block.id === "treatments");
      expect(treatments?.type === "header" && treatments.action?.label, locale).toBe(wanted[locale].bar);
      // The bar's words are held by the title, so the bar is named by the title alone: never "Termin buchen · Termin
      // online buchen" (compact-bar-target-height).
      expect(link("booking").title.toLocaleLowerCase(), locale).toContain(wanted[locale].bar.toLocaleLowerCase());
      expect(link("call").title, locale).toBe(wanted[locale].call);
      // His listing makes no claim about VAT, totals or included costs (handover question 2).
      const prices = blocks.filter((block) => block.id.startsWith("treatment-"));
      expect(JSON.stringify(prices), locale).not.toMatch(/Endpreis|MwSt|inkl|Mehrwertsteuer|total|final|VAT|includ|نهائي|المبلغ الكامل|ضريبة/iu);
      // The dash keeps to the word before it, so no line on a phone starts with it.
      expect(page?.profile.bio, locale).not.toContain(" – ");
    }
    // Arabic: a verb for each action, like the booking, and the square's name never alone at a line's start.
    const ar = pages.ar?.blocks ?? [];
    const words = (id: string) => {
      const block = ar.find((candidate) => candidate.id === id);
      return block?.type === "link" ? `${block.title} | ${block.subtitle ?? ""}` : block?.type === "card" ? block.description ?? "" : "";
    };
    expect(words("google-maps")).toBe("افتح في خرائط Google | ملف الاستوديو");
    expect(words("apple-maps")).toMatch(/^افتح في خرائط Apple \| /u);
    expect(words("route")).toContain("قرب\u00A0ساحة\u00A0\u2066Großneumarkt\u2069");
    expect(words("map")).toContain("ساحة\u00A0\u2066Großneumarkt\u2069");
  });

  it("closes with a band that books him: his hours, the booking, then his number and both Instagram accounts", () => {
    const wanted = {
      de: { title: "Termin bei Vitalii", text: "Öffnungszeiten: Mo–Sa 9–13 und 14–20 Uhr.", primary: "Online buchen", call: "Anrufen" },
      en: { title: "Book with Vitalii", text: "Opening hours: Mon–Sat 9am–1pm and 2–8pm.", primary: "Book online", call: "Call" },
      ar: { title: "احجز موعدك مع فيتالي", text: `ساعات العمل: ${chiliHours("ar")}.`, primary: "احجز موعدًا", call: "اتصل" },
    };
    for (const locale of LOCALES) {
      const contact = pages[locale]?.blocks.at(-1);
      if (contact?.type !== "contact") throw new Error(locale);
      expect(contact.id, locale).toBe("contact");
      expect(contact.title, locale).toBe(wanted[locale].title);
      expect(contact.text?.replaceAll("\u00A0", " ").replaceAll("\u2060", ""), locale).toBe(wanted[locale].text.replaceAll("\u00A0", " ").replaceAll("\u2060", ""));
      expect(contact.primary, locale).toEqual({ label: wanted[locale].primary, url: BOOKING, icon: "calendar" });
      expect(contact.links, locale).toEqual([
        { kind: "phone", label: wanted[locale].call, url: "tel:+49%20176%2041412161" },
        { kind: "link", label: "@chilimassage", url: "https://www.instagram.com/chilimassage/" },
        { kind: "link", label: "@chilimassage.de", url: "https://www.instagram.com/chilimassage.de/" },
      ]);
      // No status and no steps: nothing his listings do not say.
      expect(contact.status, locale).toBeUndefined();
      expect(contact.steps, locale).toBeUndefined();
      expect(blockSchema.safeParse(contact).success, locale).toBe(true);
    }
  });

  it("sets its small print small: the clips' line and the map's credit", () => {
    for (const locale of LOCALES) {
      const texts = (pages[locale]?.blocks ?? []).filter((block) => block.type === "text");
      expect(texts.map((block) => [block.id, block.size]), locale).toEqual([
        ["clips-caption", "small"],
        ["map-credit", "small"],
      ]);
    }
  });

  it("keeps the Google Maps rating out of reusable profile data", () => {
    for (const page of Object.values(pages)) {
      expect(JSON.stringify(page)).not.toMatch(/★|4[.,][79]/);
    }
  });

  it("makes no claim his listings do not make, and gives him no protected title", () => {
    for (const page of Object.values(pages)) {
      // His booking profile's address carries "quandt": the words around it may not.
      const text = JSON.stringify(page).replaceAll("yipi.life/p/vitaliiquandt", "");
      // His surname is not settled (yipi says Perfiliev, its address quandt); no professional title is claimed for him
      // ("Physiotherapie studiert" is what he says, and stays); no health claim.
      expect(text).not.toMatch(/Perfiliev|Quandt|Physiotherapeut|physiotherapist|Masseur|Therapeut|therapist|heilt|cures|lindert|relieves/i);
      // Nor in Arabic, nor the slimming, detox or pain claims Brazilian lymph massage is often sold with.
      expect(text).not.toMatch(/معالج|مدلك|أخصائي|Detox|entschlack|Cellulite|abnehm|schlank|slimming|تخسيس|سيلوليت|Schmerz|\bpain\b/iu);
    }
  });

  it("keeps the editable profile free of third-party ratings, review text, unsupported claims and terms", () => {
    // Every word in the reusable profile (no addresses, picture keys or focal points).
    const words = (value: unknown, key = ""): string[] =>
      typeof value === "string"
        ? ["url", "src", "top"].includes(key)
          ? []
          : [value]
        : Array.isArray(value)
          ? value.flatMap((item) => words(item, key))
          : value !== null && typeof value === "object"
            ? Object.entries(value).flatMap(([name, item]) => words(item, name))
            : [];
    for (const [locale, page] of Object.entries(pages)) {
      const text = words(page).join("\n");
      expect(text, locale).toContain(locale === "ar" ? "مساج" : "Massage");
      // The Google Maps rating and source link belong together on the prepared preview only.
      expect(text, locale).not.toMatch(/\b[1-5][.,]\d{1,2}\b|★|☆|Sterne|\bstars?\b|نجوم|Bewertung|Rezension|\breviews?\b|تقييم|مراجعات/iu);
      // Nothing from other people's reviews (the rooms, the tea, the red light): their words, without their consent.
      expect(text, locale).not.toMatch(/\bTee\b|\btea\b|شاي|rotes Licht|red light|ضوء أحمر/iu);
      // None of the benefit phrases of his own descriptions (health or body-shaping claims), only the neutral
      // descriptors; no self-praise.
      expect(text, locale).not.toMatch(/Verspannung|Durchblutung|modellier|schwere Beine|heavy legs|Body.?Shaping|Detoxification|kommunikativ|communicative/iu);
      // No terms his public sources do not give: vouchers, how to pay, cancellation, VAT.
      expect(text, locale).not.toMatch(/Gutschein|voucher|قسيمة|PayPal|Barzahlung|bar bezahlen|\bcash\b|Storno|stornier|Absage|cancell?ation|إلغاء|MwSt|Umsatzsteuer|\bVAT\b/iu);
    }
  });

  it("is introduced by Linkyo's dock as a page to keep, never as a booking, in every language (P11)", () => {
    const messages = { de: readFileSync(web("src", "messages", "de.json"), "utf8"), en: readFileSync(web("src", "messages", "en.json"), "utf8"), ar: readFileSync(web("src", "messages", "ar.json"), "utf8") };
    for (const [locale, raw] of Object.entries(messages)) {
      const preview = (JSON.parse(raw) as { preview: { dockCta: string; dockTitle: string } }).preview;
      // His page's first action is a booking; the dock beside it may not read as one.
      expect(`${preview.dockTitle} ${preview.dockCta}`, locale).not.toMatch(/buch|book|termin|appointment|احجز|حجز|موعد/iu);
    }
    expect((JSON.parse(messages.ar) as { preview: { dockCta: string } }).preview.dockCta).toBe("هذه صفحتي");
  });

  it("wears Elijah's design (Atelier, canvas desktop) in his studio's colours, with a readable palette", () => {
    expect(CHILI_THEME).toEqual({
      template: "atelier",
      accent: creatorTokens.swatches.pine,
      neutral: creatorTokens.swatches.sand,
      tint: 0.3,
      pairing: "grotesk",
      buttonStyle: "filled",
      buttonShape: "square",
    });
    // The canvas desktop layout and the list look are the registry entry's, as Elijah's canvas is (ADR 0093): "Use this
    // template" carries neither.
    expect(PREVIEWS.chilimassage?.theme).toEqual({ ...CHILI_THEME, desktop: "canvas", links: "list" });
    for (const locale of LOCALES) {
      const theme = resolveCreatorTheme(PREVIEWS.chilimassage?.theme ?? CHILI_THEME, { rtlScript: locale === "ar" });
      expect(theme.layout.hero, locale).toBe("portrait");
      expect(theme.layout.links, locale).toBe("list");
      expect(canvasDesktop(theme.layout), locale).toBe(true);
      expect(auditPalette(theme.palette).filter((issue) => !issue.pass), locale).toEqual([]);
    }
  });

  it("sets his three figures as numbers with their units, none a link", () => {
    const values = (locale: (typeof LOCALES)[number]) => (pages[locale]?.profile.stats ?? []).map((stat) => stat.value.replaceAll("\u00A0", " "));
    const labels = (locale: (typeof LOCALES)[number]) => (pages[locale]?.profile.stats ?? []).map((stat) => stat.label);
    // The radius as a figure, like the English one: "bis 20 km" ran into "ab 39 €" on a phone.
    expect(values("de")).toEqual(["ab 39 €", "20 km", "6"]);
    // "Hausbesuchsradius" with its linking s (W3), and a soft hyphen where a narrow column may break it.
    expect(labels("de")).toEqual(["pro Massage", "Hausbesuchs\u00ADradius", "Sprachen"]);
    expect(values("en")).toEqual(["from €39", "20 km", "6"]);
    expect(labels("en")).toEqual(["per massage", "home-visit radius", "languages"]);
    // Arabic: the price as it stands in the prices (an isolated "39 €"), the radius in Arabic letters.
    expect(values("ar")).toEqual(["من \u206639 €\u2069", "20 كم", "6"]);
    expect(labels("ar")).toEqual(["للجلسة", "نطاق الزيارات المنزلية", "لغات"]);
    for (const locale of LOCALES) for (const stat of pages[locale]?.profile.stats ?? []) expect(stat.url, locale).toBeUndefined();
  });

  it("leads About with his motto as a paragraph of its own, then one paragraph that names his six languages, and says the opening hours once, with his number", () => {
    const leads = { de: "„Den Menschen zu dienen ist die höchste Belohnung.“", en: "“Serving people is the highest reward.”", ar: "«خدمة الناس هي أعظم مكافأة.»" };
    const languages = { de: "Deutsch, Englisch, Ukrainisch, Russisch, Polnisch und Spanisch", en: "German, English, Ukrainian, Russian, Polish and Spanish", ar: "الألمانية والإنجليزية والأوكرانية والروسية والبولندية والإسبانية" };
    // Without Sunday (yipi, 25 Dec 2026), in words derived from CHILI_HOURS.
    const hours = { de: chiliHours("de"), en: chiliHours("en"), ar: chiliHours("ar") };
    for (const locale of LOCALES) {
      const blocks = pages[locale]?.blocks ?? [];
      const about = blocks.find((block) => block.type === "about");
      if (about?.type !== "about") throw new Error(locale);
      // His motto is a paragraph of its own (the section sets it as a quotation), then how a massage begins and his languages.
      const [motto, ...rest] = paragraphs(about.text);
      expect(motto, locale).toBe(leads[locale]);
      expect(rest, locale).toHaveLength(1);
      expect(rest[0], locale).toContain(languages[locale]);
      expect(rest[0], locale).not.toContain("\n");
      if (locale === "ar") expect(rest[0]).toBe("قبل الجلسة نتفق على المناطق التي تريد أن أركّز عليها، وأضبط الضغط والشدة بما يناسبك. أتحدث الألمانية والإنجليزية والأوكرانية والروسية والبولندية والإسبانية.");
      // His studies are named as studies, never as a title; the home visits stand in the figures and the prices, not here.
      expect(about.facts?.map((fact) => fact.value), locale).toEqual({ de: ["Physiotherapie in Polen", "Thailand und weitere Länder"], en: ["Physiotherapy in Poland", "Thailand and other countries"], ar: ["العلاج الطبيعي في بولندا", "تايلاند وبلدان أخرى"] }[locale]);
      // The hours stand once: in the closing band, over the booking.
      const contact = blocks.find((block) => block.type === "contact");
      expect(contact?.type === "contact" && contact.text, locale).toContain(hours[locale]);
      expect(JSON.stringify(blocks).split(hours[locale]).length - 1, locale).toBe(1);
    }
  });

  it("is a studio, not an application: no generated Lebenslauf or Anschreiben, on the preview or once he claims it, and its PDF addresses answer 404", async () => {
    // Even on a signposted template (where an about block would offer them) the page's own flag keeps them away.
    const at = { signposted: true, now: new Date() };
    for (const locale of LOCALES) expect(pages[locale]?.profile.documents, locale).toBe(false);
    for (const locale of ["de", "en"] as const) {
      const page = pages[locale];
      if (!page) throw new Error(locale);
      const { documents: _documents, ...profile } = page.profile;
      expect(documentEligibility({ ...page, profile }, at).cv, locale).toBe(true);
      expect(documentLinks(page, "/de/p/chilimassage", at), locale).toBeNull();
      // The flag is the page's own, so it goes with the page into his account when he claims it (features/previews/claim.ts)
      // and survives being read back as a public page (profileSchema).
      const claimed = forClaim(page);
      expect(claimed.profile.documents, locale).toBe(false);
      expect(documentLinks(claimed, "/chilimassage", at), locale).toBeNull();
      expect(profileSchema.parse(claimed.profile).documents, locale).toBe(false);
      for (const kind of ["cv", "letter", "application"] as const) {
        const response = await servePreviewDocument(kind, locale, "chilimassage", { photo: () => Promise.resolve(null) });
        expect(response.status, `${locale}/${kind}`).toBe(404);
      }
    }
  });
});
