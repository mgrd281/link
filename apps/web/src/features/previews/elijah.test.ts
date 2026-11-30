import { pageSchema, type Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { isProxiedImage } from "../directions/shared/remote-images";
import { findPrepared } from "./claim";
import { previewPage } from "./registry";

/** Every picture a page shows: avatar, hero, products, the lookbook, video and short posters. */
function pictures(page: Page): string[] {
  const { avatar, hero } = page.profile;
  return [
    avatar.src,
    ...(hero ? [hero.src] : []),
    ...page.blocks.flatMap((block) => {
      switch (block.type) {
        case "product":
        case "card":
          return [block.image.src];
        case "about":
          return block.portrait ? [block.portrait.src] : [];
        case "gallery":
          return block.images.map((image) => image.src);
        case "video":
          return [block.poster.src];
        case "shorts":
          return block.items.map((item) => item.poster.src);
        default:
          return [];
      }
    }),
  ];
}

describe("Elijah Buchan's preview", () => {
  const pages = { en: previewPage("elijahbuchan", "en")?.page, de: previewPage("elijahbuchan", "de")?.page, ar: previewPage("elijahbuchan", "ar")?.page };

  it("is valid in English, German and Arabic; Arabic only on the Arabic page", () => {
    for (const [locale, page] of Object.entries(pages)) {
      expect(pageSchema.safeParse(page).success, locale).toBe(true);
      expect(page?.profile.locale).toBe(locale);
      const arabic = /[\u0600-\u06FF]/.test(JSON.stringify(page));
      expect(arabic, locale).toBe(locale === "ar");
    }
  });

  it("shows only pictures our optimizer re-serves (his channel, his brand's shop)", () => {
    for (const page of Object.values(pages)) {
      const sources = page ? pictures(page) : [];
      expect(sources.length).toBeGreaterThan(20);
      for (const src of sources) expect(isProxiedImage(src), src).toBe(true);
      // Never an animated GIF (the shop's first product pictures are): the optimizer passes those through whole.
      for (const src of sources) expect(new URL(src).pathname).not.toMatch(/\.gif$/i);
    }
  });

  it("links to his own channels and his brand's shop, and holds nothing that expires this week", () => {
    for (const page of Object.values(pages)) {
      const text = JSON.stringify(page);
      expect(text).toContain("https://buchan.store/");
      expect(text).toContain("https://www.tiktok.com/@elijah_buchan");
      // The Black Friday sale and the Porsche giveaway end on 30 Nov 2026.
      expect(text).not.toMatch(/black ?friday|1\+1|porsche|giveaway/i);
    }
  });

  it("has the same blocks in both languages, each page in its own language", () => {
    expect(pages.de?.blocks.map((block) => block.id)).toEqual(pages.en?.blocks.map((block) => block.id));
    expect(pages.ar?.blocks.map((block) => block.id)).toEqual(pages.en?.blocks.map((block) => block.id));
    // Every text a visitor reads differs between the pages, except names, handles and words German uses as they are.
    const same = new Set(["Elijah Buchan", "Lookbook", "Shorts", "Instagram", "TikTok", "info@buchan-official.com"]);
    const texts = (page: Page | undefined): string[] =>
      page
        ? [page.profile.bio, page.profile.tagline ?? "", ...(page.profile.stats ?? []).map((stat) => stat.label), ...page.blocks.flatMap((block) => ("title" in block && typeof block.title === "string" ? [block.title] : []))]
        : [];
    const de = new Set(texts(pages.de));
    const shared = texts(pages.en).filter((text) => de.has(text) && !same.has(text));
    expect(shared).toEqual([]);
  });

  it("opens as his own account with his business e-mail, without the example badge", () => {
    const result = findPrepared({ email: "Info@Buchan-Official.com", username: "x", locale: "en" });
    expect(result.kind).toBe("match");
    if (result.kind !== "match") return;
    expect(result.username).toBe("elijahbuchan");
    expect(result.page.profile.verified).toBe(false);
    // Anyone else asking for his address finds it reserved for him.
    expect(findPrepared({ email: "someone@example.com", username: "ElijahBuchan", locale: "en" }).kind).toBe("reserved");
  });
});
