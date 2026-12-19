import { pageSchema, type Block, type Page } from "@linkyo/blocks";
import { auditPalette, resolveCreatorTheme } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { CHILI_THEME } from "./chili";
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

  it("shows only his own photos and the map we drew, served by Linkyo, and none in which a client can be recognised", () => {
    for (const page of Object.values(pages)) {
      const sources = page ? pictures(page) : [];
      // Avatar and About: his portrait; the hero: his studio; and the map.
      expect(sources).toHaveLength(4);
      for (const src of sources) expect(Object.hasOwn(previewMedia, src), src).toBe(true);
    }
    // The photos with his client wait for her consent (KUG § 22): none of them is shipped.
    expect(Object.keys(previewMedia).filter((key) => key.startsWith("sample:pv-chili-")).sort()).toEqual([
      "sample:pv-chili-calf",
      "sample:pv-chili-map",
      "sample:pv-chili-portrait",
    ]);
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

  it("keeps a readable palette in his studio's colours", () => {
    for (const locale of LOCALES) {
      const theme = resolveCreatorTheme(CHILI_THEME, { rtlScript: locale === "ar" });
      expect(auditPalette(theme.palette).filter((issue) => !issue.pass), locale).toEqual([]);
    }
  });
});
