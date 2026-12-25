import { blockTexts, pageLanguages, profileTexts, translationProgress } from "@linkyo/blocks/translations";
import { describe, expect, it } from "vitest";

import { EXAMPLES } from "@/features/examples/catalog";

import { previewPage, PREVIEWS } from "./registry";
import { EXAMPLE_TRANSLATIONS } from "./translated-examples";

// Examples in several languages (ADR 0124): their lines stay in step with the catalogue, and the gallery's page stays
// the catalogue's own ("Use this template" never carries another person's translations).

describe("examples in several languages", () => {
  for (const [slug, languages] of Object.entries(EXAMPLE_TRANSLATIONS)) {
    const page = EXAMPLES[slug];

    it(`${slug}: every original is a text of the page, and every translation fits its field`, () => {
      if (!page) throw new Error(`${slug} is no example`);
      const texts = [...profileTexts(page.profile), ...page.blocks.flatMap(blockTexts)];
      for (const [language, words] of Object.entries(languages)) {
        for (const [original, translation] of Object.entries(words)) {
          const found = texts.filter((text) => text.source === original);
          expect(found.length, `${language}: ${original}`).toBeGreaterThan(0);
          for (const text of found) expect(Array.from(translation).length, `${language}: ${original}`).toBeLessThanOrEqual(text.max);
        }
      }
      expect(page.profile.translations).toBeUndefined();
    });

    it(`${slug}: answers at each language's address, as visitors see it there`, () => {
      const preview = PREVIEWS[slug];
      expect(preview?.languages).toEqual([page?.profile.locale, ...Object.keys(languages)]);
      for (const language of preview?.languages ?? []) {
        const found = previewPage(slug, language);
        expect(found?.page.profile.locale).toBe(language);
      }
      const main = previewPage(slug, page?.profile.locale ?? "de")?.page;
      if (!main) throw new Error("no main page");
      expect(pageLanguages(main)).toEqual(preview?.languages);
      for (const language of Object.keys(languages) as ("en" | "ar")[]) expect(translationProgress(main, language).done).toBeGreaterThan(0);
    });
  }

  it("Nela Voss reads in English and Arabic, names untouched", () => {
    const en = previewPage("nela-voss", "en")?.page;
    const ar = previewPage("nela-voss", "ar")?.page;
    expect(en?.profile.tagline).toBe("Singer · Songwriter · Founder");
    expect(en?.profile.displayName).toBe("Nela Voss");
    expect(en?.profile.translations).toBeUndefined();
    expect(ar?.profile.location).toBe("هامبورغ");
    expect(JSON.stringify(ar?.blocks)).toContain("White Line Hoodie");
  });
});
