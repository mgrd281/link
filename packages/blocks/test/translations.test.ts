import { describe, expect, it } from "vitest";

import { pageSchema, profileSchema, type Block, type Page } from "../src/schema";
import {
  addedLanguages,
  blockTexts,
  LANGUAGE_NAMES,
  pageLanguages,
  profileTexts,
  prunedTranslations,
  readTranslations,
  shownPage,
  textKey,
  TRANSLATION_LIMITS,
  translatedByAi,
  translationOf,
  translationProgress,
  withLanguage,
  withoutLanguage,
  withTranslation,
  withTranslations,
} from "../src/translations";

const avatar = { src: "/a.jpg", alt: "" };
const profile = { username: "mila", displayName: "Mila Aurel", bio: "Songs aus Köln.", tagline: "Sängerin · Köln", avatar, verified: false, locale: "de" as const };

const blocks: Block[] = [
  { id: "l1", type: "link", visible: true, highlight: false, title: "Neues Album", url: "https://example.com/album", subtitle: "Jetzt hören" },
  {
    id: "e1",
    type: "events",
    visible: true,
    highlight: false,
    title: "Konzerte",
    items: [
      { date: "2027-03-01", city: "Köln", venue: "Gloria", url: "https://example.com/t/1", status: "onsale", name: "Release-Abend" },
      { date: "2027-03-08", city: "Berlin", venue: "Lido", url: "https://example.com/t/2", status: "few" },
      { date: "2027-03-15", city: "Köln", venue: "Stadtgarten", url: "https://example.com/t/3", status: "onsale" },
    ],
  },
  { id: "m1", type: "music", visible: true, highlight: false, title: "Morgenlicht", artist: "Mila Aurel", kind: "single", cover: avatar, links: [{ platform: "spotify", url: "https://open.spotify.com/x" }] },
  { id: "p1", type: "product", visible: true, highlight: false, title: "Tour-Shirt", price: 25, currency: "EUR", url: "https://example.com/shop", image: avatar },
];

const page: Page = { profile, blocks };

/** The page with English for the tagline, the link's title and the city "Köln", and Arabic for the bio only. */
function translatedPage(): Page {
  const translations = {
    en: {
      profile: { [textKey("Sängerin · Köln")]: "Singer · Cologne" },
      blocks: { l1: { [textKey("Neues Album")]: "New album" }, e1: { [textKey("Köln")]: "Cologne", [textKey("Konzerte")]: "Concerts" } },
    },
    ar: { profile: { [textKey("Songs aus Köln.")]: "أغانٍ من كولونيا." } },
  };
  return { profile: { ...profile, translations }, blocks };
}

describe("a page in several languages (ADR 0124): the stored model", () => {
  it("is optional, and a page saved without it parses exactly as before (no key appears)", () => {
    const parsed = pageSchema.parse({ profile, blocks });
    expect("translations" in parsed.profile).toBe(false);
    expect(JSON.stringify(profileSchema.parse(profile))).toBe(JSON.stringify(profileSchema.parse({ ...profile })));
  });

  it("is kept by the profile schema as stored, never failing the profile, whatever it holds", () => {
    for (const odd of ["en", 12, null, [1, 2], { en: "x" }, { fr: {} }]) {
      const parsed = profileSchema.safeParse({ ...profile, translations: odd });
      expect(parsed.success, JSON.stringify(odd)).toBe(true);
      expect(parsed.data?.displayName).toBe("Mila Aurel");
    }
  });

  it("reads only sound entries: a bad entry, key, language or text drops alone", () => {
    const read = readTranslations({
      en: { profile: { [textKey("a")]: " Hello ", BAD: "x", ok: 3, [textKey("b")]: "   " }, blocks: { l1: { [textKey("c")]: "Fine" }, l2: "nope", "": { a: "x" } }, ai: "yes" },
      ar: "nope",
      fr: { profile: { a: "x" } },
      de: {},
    });
    expect(read).toEqual({ de: {}, en: { profile: { [textKey("a")]: "Hello" }, blocks: { l1: { [textKey("c")]: "Fine" } } } });
    expect(readTranslations("x")).toBeUndefined();
    expect(readTranslations({})).toBeUndefined();
    expect(readTranslations({ fr: {} })).toBeUndefined();
  });

  it("caps a text at 2,000 characters and a language at its entries", () => {
    const long = readTranslations({ en: { profile: { a: "x".repeat(TRANSLATION_LIMITS.text + 1), b: "y".repeat(TRANSLATION_LIMITS.text) } } });
    expect(long?.en?.profile).toEqual({ b: "y".repeat(TRANSLATION_LIMITS.text) });
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [index.toString(36), "t"]));
    const capped = readTranslations({ en: { profile: many, blocks: Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`b${String(index)}`, many])) } });
    expect(Object.keys(capped?.en?.profile ?? {})).toHaveLength(TRANSLATION_LIMITS.profile);
    expect(Object.keys(capped?.en?.blocks?.b0 ?? {})).toHaveLength(TRANSLATION_LIMITS.perBlock);
    const total = Object.values(capped?.en?.blocks ?? {}).reduce<number>((sum, entries) => sum + Object.keys(entries).length, TRANSLATION_LIMITS.profile);
    expect(total).toBe(TRANSLATION_LIMITS.total);
  });

  it("keys a text by a fingerprint of its words (stable, short, case and space sensitive)", () => {
    expect(textKey("Köln")).toBe(textKey("Köln"));
    expect(textKey("Köln")).not.toBe(textKey("köln"));
    expect(textKey("Köln")).toMatch(/^[0-9a-z]{1,7}$/);
  });
});

describe("what can be translated", () => {
  it("names the profile's line, bio and numbers' words, never the name", () => {
    expect(profileTexts({ ...profile, stats: [{ value: "12K", label: "Hörer" }] }).map((text) => text.field)).toEqual(["tagline", "bio", "stats.*.label"]);
  });

  it("names a block's words, never its addresses, prices, dates, pictures, or the name of a work or an artist", () => {
    const [link, events, music, product] = blocks.map(blockTexts);
    expect(link?.map((text) => text.source)).toEqual(["Neues Album", "Jetzt hören"]);
    // Each text once: the two shows in Köln share one translation.
    expect(events?.map((text) => text.source)).toEqual(["Konzerte", "Release-Abend", "Köln", "Berlin"]);
    expect(music).toEqual([]);
    expect(product?.map((text) => text.source)).toEqual(["Tour-Shirt"]);
  });

  it("names a booking block's own title, and nothing else of it (its services are read at render, ADR 0110)", () => {
    const block: Block = { id: "book", type: "booking", visible: true, highlight: false, title: "Termine", hours: true };
    expect(blockTexts(block)).toMatchObject([{ field: "title", source: "Termine" }]);
    expect(blockTexts({ id: "book", type: "booking", visible: true, highlight: false })).toEqual([]);
  });
});

describe("the page in a language", () => {
  it("offers its main language first and every language that translates something", () => {
    expect(pageLanguages(page)).toEqual(["de"]);
    expect(pageLanguages(translatedPage())).toEqual(["de", "en", "ar"]);
    // An added language with nothing in it yet stays in the dashboard only.
    const added: Page = { profile: { ...profile, translations: { en: {} } }, blocks };
    expect(pageLanguages(added)).toEqual(["de"]);
    expect(addedLanguages(added.profile)).toEqual(["en"]);
  });

  it("replaces the translated texts, keeps every other one in the main language, and speaks the language", () => {
    const en = shownPage(translatedPage(), "en");
    expect(en.profile.locale).toBe("en");
    expect(en.profile.tagline).toBe("Singer · Cologne");
    // Untranslated: the main language's words.
    expect(en.profile.bio).toBe("Songs aus Köln.");
    expect(en.profile.displayName).toBe("Mila Aurel");
    const [link, events, music, product] = en.blocks;
    expect(link).toMatchObject({ title: "New album", subtitle: "Jetzt hören", url: "https://example.com/album" });
    expect(events?.type === "events" && events.items.map((item) => item.city)).toEqual(["Cologne", "Berlin", "Cologne"]);
    expect(events?.type === "events" && events.title).toBe("Concerts");
    expect(music).toEqual(blocks[2]);
    expect(product).toEqual(blocks[3]);
    expect("translations" in en.profile).toBe(false);
  });

  it("keeps a translation on its show when the shows are sorted (texts are keyed by their words, not their place)", () => {
    const base = translatedPage();
    const events = base.blocks[1] as Extract<Block, { type: "events" }>;
    const sorted: Page = { ...base, blocks: base.blocks.map((block) => (block.id === "e1" ? { ...events, items: [...events.items].reverse() } : block)) };
    const shown = shownPage(sorted, "en").blocks[1] as Extract<Block, { type: "events" }>;
    expect(shown.items.map((item) => [item.venue, item.city])).toEqual([["Stadtgarten", "Cologne"], ["Lido", "Berlin"], ["Gloria", "Cologne"]]);
  });

  it("falls back to the changed original instead of an outdated translation", () => {
    const base = translatedPage();
    const changed: Page = { ...base, blocks: base.blocks.map((block) => (block.id === "l1" && block.type === "link" ? { ...block, title: "Neues Album – jetzt" } : block)) };
    expect(shownPage(changed, "en").blocks[0]).toMatchObject({ title: "Neues Album – jetzt" });
  });

  it("never shows a translation longer than its field allows", () => {
    const long: Page = { profile: { ...profile, translations: { en: { profile: { [textKey("Sängerin · Köln")]: "x".repeat(81) } } } }, blocks };
    expect(shownPage(long, "en").profile.tagline).toBe("Sängerin · Köln");
  });

  it("gives the main language for the main language, an unknown one or one the page does not have, without the map", () => {
    for (const language of ["de", "fr", "", "ar-EG"]) {
      const shown = shownPage(translatedPage(), language);
      expect(shown.profile.locale, language).toBe("de");
      expect(shown.profile.tagline).toBe("Sängerin · Köln");
      expect("translations" in shown.profile).toBe(false);
    }
    const added: Page = { profile: { ...profile, translations: { en: {} } }, blocks };
    expect(shownPage(added, "en").profile.locale).toBe("de");
  });

  it("returns a page without translations as it is (the same object)", () => {
    expect(shownPage(page, "en")).toBe(page);
  });

  it("counts what is translated, of all texts", () => {
    expect(translationProgress(translatedPage(), "en")).toEqual({ done: 4, total: 9 });
    expect(translationProgress(translatedPage(), "ar")).toEqual({ done: 1, total: 9 });
    expect(translationProgress(page, "en")).toEqual({ done: 0, total: 9 });
  });

  it("knows a language with AI-written texts", () => {
    expect(translatedByAi({ translations: { en: { ai: true } } }, "en")).toBe(true);
    expect(translatedByAi({ translations: { en: { ai: true } } }, "ar")).toBe(false);
  });

  it("names each language in its own words", () => {
    expect(LANGUAGE_NAMES).toEqual({ de: "Deutsch", en: "English", ar: "العربية" });
  });
});

describe("changes from the dashboard", () => {
  const link = blockTexts(blocks[0]!)[0];
  if (!link) throw new Error("no text");

  it("adds and removes a language; the last one removed leaves no map", () => {
    const added = withLanguage(profile, "en");
    expect(added).toEqual({ en: {} });
    expect(withLanguage({ ...profile, translations: added }, "de")).toEqual({ en: {} });
    expect(withoutLanguage({ translations: added }, "en")).toBeUndefined();
    expect(withoutLanguage({ translations: { en: {}, ar: {} } }, "en")).toEqual({ ar: {} });
  });

  it("sets a text trimmed and cut to its field, takes it out when emptied, and reads it back", () => {
    const set = withTranslation({ profile: { ...profile, translations: { en: {} } }, blocks }, "en", link, `  ${"N".repeat(130)} `);
    expect(set?.en?.blocks?.l1?.[link.key]).toBe("N".repeat(120));
    const next = { ...profile, translations: set };
    expect(translationOf(next, "en", link)).toBe("N".repeat(120));
    expect(withTranslation({ profile: next, blocks }, "en", link, "  ")).toEqual({ en: {} });
  });

  it("marks a language whose texts came from an AI suggestion", () => {
    const texts = blockTexts(blocks[1]!).map((text) => ({ ...text, text: `EN ${text.source}` }));
    const set = withTranslations({ profile, blocks }, "en", texts, { ai: true });
    expect(set?.en?.ai).toBe(true);
    expect(Object.keys(set?.en?.blocks?.e1 ?? {})).toHaveLength(4);
  });

  it("prunes what the page can no longer show: removed blocks and changed originals", () => {
    const base = translatedPage();
    const without: Page = { ...base, blocks: base.blocks.filter((block) => block.id !== "l1") };
    expect(prunedTranslations(without)?.en?.blocks).toEqual({ e1: { [textKey("Köln")]: "Cologne", [textKey("Konzerte")]: "Concerts" } });
    expect(prunedTranslations(page)).toBeUndefined();
  });
});
