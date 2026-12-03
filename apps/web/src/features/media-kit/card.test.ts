import type { Page } from "@linkyo/blocks";
import { MEDIA_KIT_PLATFORMS } from "@linkyo/blocks/rules";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { platformName } from "@/features/directions/shared/platforms";
import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { KIT_CARD_FIGURES, KIT_PLATFORM_NAMES, kitCard, kitCardFigures } from "./card";
import { sampleKitPage } from "./sample";

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;

// The words as the server would read them, from the real message files.
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: Locale; namespace: string }) => Promise.resolve(createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as "mediaKit" })),
}));

function elijah(locale: Locale) {
  const found = previewPage("elijahbuchan", locale);
  if (!found) throw new Error(`no ${locale} page`);
  return found;
}

const wordsOf = (locale: Locale) => {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "mediaKit" });
  return { thousands: t("units.thousands"), metric: (metric: "followers" | "subscribers" | "listeners") => t(`metric.${metric}`) };
};

/** A figure as one string, its no-break space read as a space, without the marks Intl may set around Arabic units. */
const written = (runs: readonly { text: string }[]) => runs.map((run) => run.text).join("").replace(/\u00a0/g, " ").replace(/[\u200e\u200f]/g, "");

describe("the media kit's card figures (ADR 0095)", () => {
  it("names every kit platform as the page does", () => {
    for (const platform of MEDIA_KIT_PLATFORMS) expect(KIT_PLATFORM_NAMES[platform], platform).toBe(platformName(platform));
  });

  it("shows Elijah's first three figures as his kit writes them, the brand's under its own name", () => {
    const expected = {
      en: ["83.1K", "68K", "678K"],
      de: ["83,1 Tsd.", "68 Tsd.", "678 Tsd."],
      ar: ["83.1 ألف", "68 ألف", "678 ألف"],
    } as const;
    for (const locale of ["en", "de", "ar"] as const) {
      const figures = kitCardFigures(elijah(locale).page, wordsOf(locale));
      expect(figures.map((figure) => written(figure.runs))).toEqual(expected[locale]);
      // His TikTok and Instagram, then BUCHAN's Instagram: never read as his own followers.
      expect(figures.map((figure) => [figure.platform, figure.group])).toEqual([
        ["TikTok", null],
        ["Instagram", null],
        ["Instagram", "BUCHAN"],
      ]);
      expect(figures.map((figure) => figure.metric)).toEqual(Array(3).fill(MESSAGES[locale].mediaKit.metric.followers));
    }
  });

  it("leaves out an account without its number and never shows more than three", () => {
    const { page } = elijah("en");
    const kit = page.profile.mediaKit;
    // The YouTube channel has no number: it is skipped, not shown as zero.
    expect(kitCardFigures(page, wordsOf("en")).some((figure) => figure.platform === "YouTube")).toBe(false);
    const sample = sampleKitPage("de");
    expect(sample.profile.mediaKit?.reach?.length ?? 0).toBeGreaterThan(KIT_CARD_FIGURES);
    expect(kitCardFigures(sample, wordsOf("de"))).toHaveLength(KIT_CARD_FIGURES);
    const none: Page = { ...page, profile: { ...page.profile, mediaKit: { ...kit, reach: (kit?.reach ?? []).map(({ value: _value, ...account }) => account) } } };
    expect(kitCardFigures(none, wordsOf("en"))).toEqual([]);
  });
});

describe("the media kit's card picture", () => {
  it("draws Elijah's card in every language as a JPEG well under 300 KB", { timeout: 60_000 }, async () => {
    for (const locale of ["en", "de", "ar"] as const) {
      const { page, preview } = elijah(locale);
      const theme = resolveCreatorTheme(preview.theme, { rtlScript: locale === "ar" });
      const response = await kitCard({ page, theme, address: "linkyo.app/elijahbuchan/media-kit" });
      expect(response.headers.get("content-type")).toBe("image/jpeg");
      const bytes = new Uint8Array(await response.arrayBuffer());
      expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
      expect(bytes.length, locale).toBeLessThan(300_000);
    }
  });

  it("draws the sample kit at its limits under every template, with a badge, in German and Arabic", { timeout: 120_000 }, async () => {
    for (const locale of ["de", "ar"] as const) {
      const page = sampleKitPage(locale);
      for (const template of TEMPLATE_IDS) {
        const theme = resolveCreatorTheme({ template }, { rtlScript: locale === "ar" });
        const response = await kitCard({ page, theme, address: "linkyo.app/mila/media-kit", badge: "Beispiel" });
        expect((await response.arrayBuffer()).byteLength, `${locale} ${template}`).toBeLessThan(300_000);
      }
    }
  });
});
