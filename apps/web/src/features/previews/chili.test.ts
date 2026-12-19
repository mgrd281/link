import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { barLink, pageSchema, profileSchema, type Block, type Page } from "@linkyo/blocks";
import { creatorTokens } from "@linkyo/tokens";
import { auditPalette, resolveCreatorTheme } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { edgeColumns, lumaBlocks, NEAR_BLACK } from "@/features/creator/jpeg-luma";
import { canvasDesktop, profileLinks } from "@/features/directions/poster/desk";
import { groupSections, paragraphs } from "@/features/directions/poster/sections";
import { documentEligibility, documentLinks } from "@/features/documents/offer";
import { servePreviewDocument } from "@/features/documents/serve";
import { exampleMedia } from "@/features/examples/media";

import { CHILI_THEME } from "./chili";
import { forClaim } from "./claim";
import { previewMedia } from "./preview-media";
import { PREVIEWS, previewPage } from "./registry";

const LOCALES = ["de", "en", "ar"] as const;
const pages = Object.fromEntries(LOCALES.map((locale) => [locale, previewPage("chilimassage", locale)?.page])) as Record<(typeof LOCALES)[number], Page | undefined>;
const BOOKING = "https://yipi.life/p/vitaliiquandt";
const CLIPS = ["chili-stones", "chili-candles", "chili-bowl"] as const;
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

/** A JPEG's real size, from its first SOF0/SOF2 marker: [width, height]. */
function jpegSize(file: Buffer): [number, number] {
  const at = file.findIndex((byte, i) => byte === 0xff && (file[i + 1] === 0xc0 || file[i + 1] === 0xc2));
  expect(at).toBeGreaterThan(0);
  return [file.readUInt16BE(at + 7), file.readUInt16BE(at + 5)];
}

describe("Chili Massage's preview", () => {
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

  it("shows only his own photo, the map we drew and our drawn scene and clips, served by Linkyo, and none in which a client can be recognised", () => {
    for (const page of Object.values(pages)) {
      expect(page ? pictures(page) : []).toEqual([
        "sample:pv-chili-avatar",
        "sample:pv-chili-portrait",
        "sample:ex-chili-scene",
        ...CLIPS.map((key) => `sample:ex-clip-${key}`),
        "sample:pv-chili-map",
      ]);
      expect(page?.profile.avatar).toMatchObject({ w: 512, h: 512 });
    }
    for (const src of ["sample:pv-chili-avatar", "sample:pv-chili-portrait", "sample:pv-chili-map"]) expect(Object.hasOwn(previewMedia, src), src).toBe(true);
    // The drawings are Linkyo illustrations, not his photos: they live with the example pictures, never with his own.
    expect(Object.hasOwn(exampleMedia, "sample:ex-chili-scene")).toBe(true);
    expect(Object.hasOwn(previewMedia, "sample:ex-chili-scene")).toBe(false);
    for (const key of CLIPS) {
      expect(Object.hasOwn(exampleMedia, `sample:ex-clip-${key}`), key).toBe(true);
      expect(Object.hasOwn(previewMedia, `sample:ex-clip-${key}`), key).toBe(false);
    }
    // The 4:5 header clip of the Laufbahn version is gone with its still (the feature card shows the scene still).
    expect(Object.hasOwn(exampleMedia, "sample:ex-clip-chili-massage")).toBe(false);
    expect(existsSync(web("public", "media", "motion", "chili-massage.mp4"))).toBe(false);
    expect(existsSync(web("src", "assets", "examples", "ex-clip-chili-massage.jpg"))).toBe(false);
    // The photos with his client wait for her consent (KUG § 22): none of them is shipped, and the calf photo is gone.
    expect(Object.keys(previewMedia).filter((key) => key.startsWith("sample:pv-chili-")).sort()).toEqual([
      "sample:pv-chili-avatar",
      "sample:pv-chili-map",
      "sample:pv-chili-portrait",
    ]);
  });

  it("plays three drawn 9:16 clips over the prices, each from its own still, each to the booking, named as drawings", () => {
    const shown = { de: /^Illustration: /u, en: /^Illustration: /u, ar: /^رسم توضيحي: /u };
    for (const locale of LOCALES) {
      const blocks = pages[locale]?.blocks ?? [];
      const clips = blocks.find((block) => block.type === "shorts");
      if (clips?.type !== "shorts") throw new Error(locale);
      // In Massagen & Preise right under the feature card, before the treatments.
      expect(blocks[blocks.indexOf(clips) - 1]?.id, locale).toBe("hot-stone-feature");
      expect(clips.items.map((item) => [item.poster.src, item.motion?.src, item.url]), locale).toEqual(CLIPS.map((key) => [`sample:ex-clip-${key}`, `sample:motion-${key}`, BOOKING]));
      for (const item of clips.items) {
        expect(item.poster, locale).toMatchObject({ tone: "dark", w: 540, h: 960 });
        expect(item.poster.alt, locale).toMatch(shown[locale]);
        expect(item.title.length, locale).toBeGreaterThan(0);
        // A drawing names what is drawn, never a role.
        expect(`${item.title} ${item.poster.alt}`, locale).not.toMatch(/Masseur|Therapeut|therapist|masseuse|مدلك|معالج/iu);
      }
    }
    for (const key of CLIPS) {
      expect(existsSync(web("public", "media", "motion", `${key}.mp4`)), key).toBe(true);
      const still = readFileSync(web("src", "assets", "examples", `ex-clip-${key}.jpg`));
      expect(jpegSize(still), key).toEqual([540, 960]);
      // Drawn to both edges: no band of pure black in the outer 2 % on either side (the cards are cut square).
      const blocks = lumaBlocks(still);
      for (const side of ["left", "right"] as const) {
        const columns = edgeColumns(blocks, side, 0.02);
        expect(columns.length, `${key} ${side}`).toBeGreaterThan(0);
        for (const luma of columns) expect(luma, `${key} ${side} edge`).toBeGreaterThan(NEAR_BLACK);
      }
    }
  });

  it("opens Massagen & Preise with a feature card like Elijah's: the drawn scene, the hot-stone massage and its price, to the booking", () => {
    const shown = { de: /^Illustration: /u, en: /^Illustration: /u, ar: /^رسم توضيحي: /u };
    const price = { de: `99\u00A0€ · nur\u00A0im\u00A0Studio`, en: "€99 · studio\u00A0only", ar: "\u206699\u00A0€\u2069 · في\u00A0الاستوديو\u00A0فقط" };
    for (const locale of LOCALES) {
      const blocks = pages[locale]?.blocks ?? [];
      const feature = blocks.find((block) => block.id === "hot-stone-feature");
      if (feature?.type !== "card") throw new Error(locale);
      // Right under the section's title, highlighted (the big card, not a row).
      expect(blocks[blocks.indexOf(feature) - 1]?.id, locale).toBe("treatments");
      expect(feature, locale).toMatchObject({ highlight: true, url: BOOKING, image: { src: "sample:ex-chili-scene", tone: "dark", w: 1920, h: 1080 } });
      expect(feature.image.alt, locale).toMatch(shown[locale]);
      // The price as the treatment row says it: the card adds nothing his listing does not.
      expect(feature.description, locale).toContain(price[locale]);
      const row = blocks.find((block) => block.id === "treatment-hot-stone");
      expect(row?.type === "link" && row.subtitle, locale).toContain(price[locale].replace("\u200F", ""));
      expect(`${feature.title} ${feature.description ?? ""} ${feature.image.alt}`, locale).not.toMatch(/Masseur|Therapeut|therapist|masseuse|مدلك|معالج/iu);
    }
    // The scene's 16:9 band, drawn to both edges.
    const still = readFileSync(web("src", "assets", "examples", "ex-chili-scene.jpg"));
    expect(jpegSize(still)).toEqual([1920, 1080]);
    const blocks = lumaBlocks(still);
    for (const side of ["left", "right"] as const) for (const value of edgeColumns(blocks, side, 0.02)) expect(value, side).toBeGreaterThan(NEAR_BLACK);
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
      // No icon row under the actions: his two Instagram accounts stand by their handles in Kontakt & mehr.
      expect(page.blocks.some((block) => block.type === "socials"), locale).toBe(false);
      // No contact block: its action would stand in the hero beside the booking a second time.
      expect(page.blocks.some((block) => block.type === "contact"), locale).toBe(false);
    }
  });

  it("numbers four sections like Elijah's: prices, about, the way there, contact", () => {
    const titled = (page: Page | undefined) => groupSections(page?.blocks ?? []).flatMap((section) => (section.title === null ? [] : [section.title]));
    expect(titled(pages.de)).toEqual(["Massagen & Preise", "Über Vitalii", "Anfahrt", "Kontakt & mehr"]);
    expect(titled(pages.en)).toEqual(["Massages & prices", "About Vitalii", "Finding the studio", "Contact & more"]);
    expect(titled(pages.ar)).toHaveLength(4);
    for (const page of Object.values(pages)) {
      const treatments = page?.blocks.find((block) => block.id === "treatments");
      expect(treatments?.type === "header" && treatments.action?.url).toBe(BOOKING);
    }
  });

  it("credits OpenStreetMap under the map, in words a phone can read (ODbL), outside the map's link", () => {
    for (const locale of LOCALES) {
      const blocks = pages[locale]?.blocks ?? [];
      const map = blocks.find((block) => block.id === "map");
      if (map?.type !== "card") throw new Error(locale);
      // The map's link is named by the address and the way, not the licence.
      expect(map.description, locale).not.toMatch(/OpenStreetMap|ODbL/u);
      // The credit closes Anfahrt, under the map's two links, in the same section.
      const credit = blocks.find((block) => block.id === "map-credit");
      expect(credit?.type === "text" && credit.text, locale).toMatch(/©\s.*OpenStreetMap.*ODbL.*openstreetmap\.org\/copyright/u);
      const ids = blocks.map((block) => block.id);
      expect(ids.slice(ids.indexOf("map"), ids.indexOf("map-credit") + 1), locale).toEqual(["map", "google-maps", "apple-maps", "map-credit"]);
      const section = groupSections(blocks).find((candidate) => candidate.items.some((item) => item.kind === "block" && item.block.id === "map"));
      expect(section?.items.some((item) => item.kind === "block" && item.block.id === "map-credit"), locale).toBe(true);
    }
  });

  it("states his booking profile's prices, the same in every language", () => {
    const prices = (page: Page | undefined) =>
      (page?.blocks ?? []).flatMap((block) => (block.type === "link" && block.id.startsWith("treatment-") ? [`${block.id}:${(block.subtitle ?? "").match(/\d+(?=\s?€|\u00A0€|\u2069)|(?<=€)\d+/g)?.join(",") ?? ""}`] : []));
    expect(prices(pages.de)).toEqual([
      "treatment-classic:69,89,99",
      "treatment-back:39,69,99",
      "treatment-hot-stone:99",
      "treatment-lomi-lomi:79,109",
      "treatment-brazilian-lymph:99,120",
      "treatment-lymph:99,109",
    ]);
    expect(prices(pages.en)).toEqual(prices(pages.de));
    // A length only where his listing names one: Hot Stone and the lymphatic massages show their price alone.
    const lengths = (page: Page | undefined) =>
      (page?.blocks ?? []).flatMap((block) => (block.type === "link" && block.id.startsWith("treatment-") ? [`${block.id}:${(block.subtitle ?? "").match(/\d+(?=\u00A0(?:Min\.|min))/g)?.join(",") ?? ""}`] : []));
    expect(lengths(pages.de)).toEqual([
      "treatment-classic:60,90",
      "treatment-back:30,60",
      "treatment-hot-stone:",
      "treatment-lomi-lomi:60,90",
      "treatment-brazilian-lymph:",
      "treatment-lymph:90",
    ]);
    expect(lengths(pages.en)).toEqual(lengths(pages.de));
  });

  it("names the lymphatic massages as wellness, with his note that they replace no medical treatment", () => {
    const words = { de: ["Wellness", "ersetzen keine medizinische"], en: ["wellness", "do not replace medical"], ar: ["للعناية والاسترخاء", "لا يغني عن التصريف اللمفاوي الطبي"] };
    for (const locale of LOCALES) {
      const blocks = pages[locale]?.blocks ?? [];
      for (const id of ["treatment-brazilian-lymph", "treatment-lymph"]) {
        const block = blocks.find((candidate) => candidate.id === id);
        expect(block?.type === "link" && block.title, `${locale} ${id}`).toContain(words[locale][0]);
        // The dash keeps to the word before it, so no line on a phone starts with it.
        expect(block?.type === "link" && block.title, `${locale} ${id}`).toContain("\u00A0– ");
        expect(block?.type === "link" && block.title, `${locale} ${id}`).not.toContain(" – ");
      }
      const note = blocks.find((block) => block.id === "treatments-note");
      expect(note?.type === "text" && note.text, locale).toContain(words[locale][1]);
    }
  });

  it("shows no rating without its number of reviews", () => {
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
    // The canvas desktop layout is the registry entry's, as for Elijah (ADR 0093): "Use this template" does not carry it.
    expect(PREVIEWS.chilimassage?.theme).toEqual({ ...CHILI_THEME, desktop: "canvas" });
    for (const locale of LOCALES) {
      const theme = resolveCreatorTheme(PREVIEWS.chilimassage?.theme ?? CHILI_THEME, { rtlScript: locale === "ar" });
      expect(theme.layout.hero, locale).toBe("portrait");
      expect(canvasDesktop(theme.layout), locale).toBe(true);
      expect(auditPalette(theme.palette).filter((issue) => !issue.pass), locale).toEqual([]);
    }
  });

  it("sets his three figures as numbers with their units, none a link", () => {
    const values = (locale: (typeof LOCALES)[number]) => (pages[locale]?.profile.stats ?? []).map((stat) => stat.value.replaceAll("\u00A0", " "));
    expect(values("de")).toEqual(["ab 39 €", "bis 20 km", "6"]);
    expect(values("en")).toEqual(["from €39", "20 km", "6"]);
    expect(values("ar")).toEqual(["من 39 يورو", "حتى 20 كم", "6"]);
    for (const locale of LOCALES) for (const stat of pages[locale]?.profile.stats ?? []) expect(stat.url, locale).toBeUndefined();
  });

  it("leads About with his motto on its own line, in one paragraph that names his six languages, and says the opening hours once, with his number", () => {
    const leads = { de: "„Den Menschen zu dienen ist die höchste Belohnung.“", en: "“Serving people is the highest reward.”", ar: "«خدمة الناس هي أعظم مكافأة.»" };
    const languages = { de: "Deutsch, Englisch, Ukrainisch, Russisch, Polnisch und Spanisch", en: "German, English, Ukrainian, Russian, Polish and Spanish", ar: "الألمانية والإنجليزية والأوكرانية والروسية والبولندية والإسبانية" };
    const hours = { de: "Mo–Sa 9–13 und 14–20 Uhr", en: "Mon–Sat 9am–1pm and 2–8pm", ar: "الاثنين–السبت، من 9 إلى 13 ومن 14 إلى 20" };
    for (const locale of LOCALES) {
      const blocks = pages[locale]?.blocks ?? [];
      const about = blocks.find((block) => block.type === "about");
      if (about?.type !== "about") throw new Error(locale);
      expect(about.text.split("\n")[0], locale).toBe(leads[locale]);
      // One paragraph: on a computer the facts stand beside it, with no gap under the motto.
      expect(paragraphs(about.text), locale).toHaveLength(1);
      expect(about.text, locale).toContain(languages[locale]);
      // His studies are named as studies, never as a title.
      expect(about.facts?.map((fact) => fact.value), locale).toContain({ de: "Physiotherapie in Polen", en: "Physiotherapy in Poland", ar: "العلاج الطبيعي في بولندا" }[locale]);
      // The hours stand once: with his number in Kontakt & mehr, the number itself the row's title.
      const call = blocks.find((block) => block.id === "call-hours");
      expect(call?.type === "link" && call.subtitle, locale).toContain(hours[locale]);
      expect(call?.type === "link" && call.title.replaceAll(/[\u200F\u2066\u2069]/gu, ""), locale).toBe("+49\u00A0176\u00A041412161");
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
