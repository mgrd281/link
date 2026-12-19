import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { pageSchema, profileSchema, type Block, type Page } from "@linkyo/blocks";
import { auditPalette, resolveCreatorTheme } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { edgeColumns, lumaBlocks, NEAR_BLACK } from "@/features/creator/jpeg-luma";
import { documentEligibility, documentLinks, splitFigure } from "@/features/documents/offer";
import { servePreviewDocument } from "@/features/documents/serve";
import { exampleMedia } from "@/features/examples/media";

import { CHILI_THEME } from "./chili";
import { forClaim } from "./claim";
import { previewMedia } from "./preview-media";
import { PREVIEWS, previewPage } from "./registry";

const LOCALES = ["de", "en", "ar"] as const;
const pages = Object.fromEntries(LOCALES.map((locale) => [locale, previewPage("chilimassage", locale)?.page])) as Record<(typeof LOCALES)[number], Page | undefined>;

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
      return [];
    }),
  ];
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
      "https://yipi.life/p/vitaliiquandt",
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
      // The unrelated business with the same name is never linked or named.
      expect(JSON.stringify(page)).not.toContain("chili-massage.de");
    }
  });

  it("shows only his own photo, the map we drew and our drawn clip, served by Linkyo, and none in which a client can be recognised", () => {
    for (const page of Object.values(pages)) {
      // His avatar (square) and About portrait (4:5), both his own photo; the head's plate: the drawn clip's still; the map.
      expect(page ? pictures(page) : []).toEqual(["sample:pv-chili-avatar", "sample:ex-clip-chili-massage", "sample:pv-chili-portrait", "sample:pv-chili-map"]);
      expect(page?.profile.avatar).toMatchObject({ w: 512, h: 512 });
      const about = page?.blocks.find((block) => block.type === "about");
      expect(about?.type === "about" && about.portrait).toMatchObject({ src: "sample:pv-chili-portrait", focal: [0.45, 0.28], w: 960, h: 1200 });
    }
    for (const src of ["sample:pv-chili-avatar", "sample:pv-chili-portrait", "sample:pv-chili-map"]) expect(Object.hasOwn(previewMedia, src), src).toBe(true);
    // The drawing is a Linkyo illustration, not his photo: it lives with the example pictures, never with his own.
    expect(Object.hasOwn(exampleMedia, "sample:ex-clip-chili-massage")).toBe(true);
    expect(Object.hasOwn(previewMedia, "sample:ex-clip-chili-massage")).toBe(false);
    // The photos with his client wait for her consent (KUG § 22): none of them is shipped, and the calf photo is gone.
    expect(Object.keys(previewMedia).filter((key) => key.startsWith("sample:pv-chili-")).sort()).toEqual([
      "sample:pv-chili-avatar",
      "sample:pv-chili-map",
      "sample:pv-chili-portrait",
    ]);
  });

  it("plays the drawn massage clip in the head's plate, its first frame the still, served by Linkyo", () => {
    for (const page of Object.values(pages)) {
      expect(page?.profile.motion).toEqual({ src: "sample:motion-chili-massage" });
      // No focal point: the clip is centred, so the still is too and nothing jumps when it starts.
      expect(page?.profile.hero).toMatchObject({ src: "sample:ex-clip-chili-massage", w: 1080, h: 1350 });
      expect(page?.profile.hero?.focal).toBeUndefined();
    }
    expect(pages.de?.profile.hero?.alt).toMatch(/^Illustration: /u);
    expect(pages.en?.profile.hero?.alt).toMatch(/^Illustration: /u);
    expect(pages.ar?.profile.hero?.alt).toMatch(/^رسم توضيحي: /u);
    expect(existsSync(join(process.cwd(), "public", "media", "motion", "chili-massage.mp4"))).toBe(true);
    const still = readFileSync(join(process.cwd(), "src", "assets", "examples", "ex-clip-chili-massage.jpg"));
    // Its real size, from the first SOF0/SOF2 marker (height, then width).
    const at = still.findIndex((byte, i) => byte === 0xff && (still[i + 1] === 0xc0 || still[i + 1] === 0xc2));
    expect(at).toBeGreaterThan(0);
    expect([still.readUInt16BE(at + 7), still.readUInt16BE(at + 5)]).toEqual([1080, 1350]);
    // Drawn to both edges: no band of pure black in the outer 2 % on either side (a phone shows the plate edge to edge).
    const blocks = lumaBlocks(still);
    for (const side of ["left", "right"] as const) {
      const columns = edgeColumns(blocks, side, 0.02);
      expect(columns.length, side).toBeGreaterThan(0);
      for (const luma of columns) expect(luma, `${side} edge`).toBeGreaterThan(NEAR_BLACK);
    }
  });

  it("credits OpenStreetMap under the map, in words a phone can read (ODbL)", () => {
    for (const page of Object.values(pages)) {
      const map = page?.blocks.find((block) => block.id === "map");
      expect(map?.type === "card" && map.description).toMatch(/©\s.*OpenStreetMap.*ODbL.*openstreetmap\.org\/copyright/u);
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

  it("shows no rating without its number of reviews", () => {
    for (const page of Object.values(pages)) {
      expect(JSON.stringify(page)).not.toMatch(/★|4[.,][79]/);
    }
  });

  it("makes no claim his listings do not make", () => {
    for (const page of Object.values(pages)) {
      // His booking profile's address carries "quandt": the words around it may not.
      const text = JSON.stringify(page).replaceAll("yipi.life/p/vitaliiquandt", "");
      // His surname is not settled (yipi says Perfiliev, its address quandt); a protected title is not claimed.
      expect(text).not.toMatch(/Perfiliev|Quandt|Physiotherapeut|physiotherapist|heilt|cures/i);
    }
  });

  it("is set like Sevag's page (Laufbahn) and keeps a readable palette", () => {
    expect(PREVIEWS.chilimassage?.theme).toBe(CHILI_THEME);
    expect(CHILI_THEME).toMatchObject({ template: "laufbahn", mode: "light" });
    // Laufbahn draws its own wide canvas: the canvas desktop layout is not asked for.
    expect(CHILI_THEME.desktop).toBeUndefined();
    for (const locale of LOCALES) {
      const theme = resolveCreatorTheme(CHILI_THEME, { rtlScript: locale === "ar" });
      expect(theme.layout.headings, locale).toBe("signpost");
      expect(auditPalette(theme.palette).filter((issue) => !issue.pass), locale).toEqual([]);
    }
  });

  it("sets each of his three figures as a number, so the row stands level in every language", () => {
    const figures = Object.fromEntries(LOCALES.map((locale) => [locale, (pages[locale]?.profile.stats ?? []).map((stat) => splitFigure(stat.value))]));
    for (const locale of LOCALES) {
      expect(figures[locale], locale).toHaveLength(3);
      for (const parts of figures[locale] ?? []) expect(parts.kind, locale).toBe("number");
      // The figures are not links on Laufbahn: none carries an address.
      for (const stat of pages[locale]?.profile.stats ?? []) expect(stat.url, locale).toBeUndefined();
    }
    const shown = (locale: (typeof LOCALES)[number]) => (figures[locale] ?? []).map((parts) => (parts.kind === "number" ? [parts.qualifier, parts.number, parts.unit] : [parts.text]));
    expect(shown("de")).toEqual([["ab", "39", "€"], ["bis", "20", "km"], ["", "6", ""]]);
    expect(shown("en")).toEqual([["from", "€39", ""], ["up to", "20", "km"], ["", "6", ""]]);
    expect(shown("ar")).toEqual([["من", "39", "يورو"], ["حتى", "20", "كم"], ["", "6", ""]]);
  });

  it("leads About with his motto, on its own", () => {
    const leads = { de: "„Den Menschen zu dienen ist die höchste Belohnung.“", en: "“Serving people is the highest reward.”", ar: "«خدمة الناس هي أعظم مكافأة.»" };
    for (const locale of LOCALES) {
      const about = pages[locale]?.blocks.find((block) => block.type === "about");
      expect(about?.type === "about" ? about.text.split("\n\n")[0] : "", locale).toBe(leads[locale]);
    }
  });

  it("is a studio, not an application: no generated Lebenslauf or Anschreiben, on the preview or once he claims it, and its PDF addresses answer 404", async () => {
    const at = { signposted: true, now: new Date() };
    for (const locale of LOCALES) expect(pages[locale]?.profile.documents, locale).toBe(false);
    for (const locale of ["de", "en"] as const) {
      const page = pages[locale];
      if (!page) throw new Error(locale);
      // Without the flag his German and English pages would offer a CV (Laufbahn with an about block): the flag is what stops it.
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
