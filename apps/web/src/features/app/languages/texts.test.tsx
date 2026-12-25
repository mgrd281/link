import type { Block } from "@linkyo/blocks";
import { TRANSLATABLE, TRANSLATABLE_PROFILE, translationOf, translationProgress, translatedByAi, withLanguage, withoutLanguage } from "@linkyo/blocks/translations";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { initialEditorState } from "@/features/directions/editor/state";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { siteReducer, type SiteDoc } from "../site-context";

import { committed, FIELD_WORDS, fieldWord, sampleSuggestions, textGroups, textId, textsToAsk, withTaken } from "./texts";
import { AREA_FROM, TranslationField } from "./translation-field";

/*
 * The Languages screen's flow (ADR 0124) without a browser: which texts it lists, that leaving a field is one step in
 * the page's history (and visiting one is none), that taking suggestions is one step, and what the AI is asked for.
 */

const blocks: Block[] = [
  { id: "l1", type: "link", visible: true, highlight: false, title: "Neues Album", url: "https://example.com/album", subtitle: "Jetzt hören" },
  { id: "d1", type: "divider", visible: true, highlight: false },
  {
    id: "e1",
    type: "events",
    visible: true,
    highlight: false,
    title: "Konzerte",
    items: [
      { date: "2027-03-01", city: "Köln", venue: "Gloria", url: "https://example.com/t/1", status: "onsale" },
      { date: "2027-03-08", city: "Berlin", venue: "Lido", url: "https://example.com/t/2", status: "few" },
    ],
  },
];

const doc: SiteDoc = {
  profile: { username: "mila", displayName: "Mila Aurel", bio: "Songs aus Köln. Booking: mila@example.com", tagline: "Sängerin", avatar: { src: "/a.jpg", alt: "" }, verified: false, locale: "de" },
  blocks,
  sizes: {},
  theme: { template: "nocturne" },
};

const withEnglish: SiteDoc = { ...doc, profile: { ...doc.profile, translations: withLanguage(doc.profile, "en") } };

describe("the texts the screen lists", () => {
  it("groups them by profile and block, in the page's order, and leaves out blocks without text", () => {
    const groups = textGroups(doc);
    expect(groups.map((group) => group.scope)).toEqual(["profile", "l1", "e1"]);
    expect(groups[0]?.texts.map((text) => text.field)).toEqual(["tagline", "bio"]);
    expect(groups[2]?.texts.map((text) => [text.field, text.source])).toEqual([
      ["title", "Konzerte"],
      ["items.*.city", "Köln"],
      ["items.*.city", "Berlin"],
    ]);
  });

  it("has a word for every translatable field, in all three languages", () => {
    const fields = [...TRANSLATABLE_PROFILE.map(([field]) => field), ...Object.values(TRANSLATABLE).flatMap((specs) => specs.map(([field]) => field))];
    for (const field of fields) expect(Object.hasOwn(FIELD_WORDS, field), field).toBe(true);
    for (const catalogue of [de, en, ar]) for (const word of Object.values(FIELD_WORDS)) expect(catalogue.app.languages.fields[word].length, word).toBeGreaterThan(0);
    expect(fieldWord("unknown.field")).toBe("text");
  });
});

describe("one field, one step", () => {
  const [, link] = textGroups(withEnglish);
  const title = link?.texts[0];
  if (!title) throw new Error("the link has a title");

  it("writes a changed field through the store as one profile change, undone in one step", () => {
    const next = committed(withEnglish, "en", title, "  New album ");
    expect(next).not.toBeNull();
    let state = initialEditorState(withEnglish);
    state = siteReducer(state, { type: "profile", patch: { translations: next ?? undefined } });
    expect(translationOf(state.present.profile, "en", title)).toBe("New album");
    expect(state.past).toHaveLength(1);
    state = siteReducer(state, { type: "undo" });
    expect(translationOf(state.present.profile, "en", title)).toBe("");
    expect(state.present).toBe(withEnglish);
  });

  it("writes nothing for a field that was only visited", () => {
    expect(committed(withEnglish, "en", title, "")).toBeNull();
    const translated = { ...withEnglish, profile: { ...withEnglish.profile, translations: committed(withEnglish, "en", title, "New album") ?? undefined } };
    expect(committed(translated, "en", title, " New album ")).toBeNull();
    // Emptied: the translation goes, the language stays.
    const emptied = committed(translated, "en", title, "");
    expect(emptied).not.toBeNull();
    expect(translationOf({ translations: emptied ?? undefined }, "en", title)).toBe("");
    expect(emptied?.en).toEqual({});
  });

  it("adds and removes a language as one step each", () => {
    let state = initialEditorState(doc);
    state = siteReducer(state, { type: "profile", patch: { translations: withLanguage(state.present.profile, "ar") } });
    expect(Object.keys(state.present.profile.translations ?? {})).toEqual(["ar"]);
    state = siteReducer(state, { type: "profile", patch: { translations: withoutLanguage(state.present.profile, "ar") } });
    expect(state.present.profile.translations).toBeUndefined();
    // Nothing left: stored as the page was (no key in the saved JSON).
    expect(JSON.parse(JSON.stringify(state.present.profile))).toEqual(JSON.parse(JSON.stringify(doc.profile)));
    expect(state.past).toHaveLength(2);
  });
});

describe("suggestions", () => {
  it("asks only for the empty texts of the language, with their keys and maximums", () => {
    const [, link] = textGroups(withEnglish);
    const title = link?.texts[0];
    if (!title) throw new Error("the link has a title");
    const translated = { ...withEnglish, profile: { ...withEnglish.profile, translations: committed(withEnglish, "en", title, "New album") ?? undefined } };
    const asked = textsToAsk(translated, "en");
    expect(asked.map((text) => text.key)).not.toContain(textId(title));
    expect(asked[0]).toEqual({ key: textId(textGroups(doc)[0]?.texts[0] ?? title), text: "Sängerin", max: 80 });
    expect(asked).toHaveLength(translationProgress(translated, "en").total - 1);
  });

  it("takes them all in one step, keeps what was typed meanwhile, and marks the language as partly AI-written", () => {
    const texts = textGroups(withEnglish).flatMap((group) => group.texts);
    const suggestions = new Map(texts.map((text) => [textId(text), `EN ${text.source}`]));
    const [first] = texts;
    if (!first) throw new Error("the page has texts");
    const typed = { ...withEnglish, profile: { ...withEnglish.profile, translations: committed(withEnglish, "en", first, "Singer") ?? undefined } };
    const taken = withTaken(typed, "en", texts, suggestions, true);
    expect(translationOf({ translations: taken }, "en", first)).toBe("Singer");
    expect(translationProgress({ ...typed, profile: { ...typed.profile, translations: taken } }, "en")).toEqual({ done: texts.length, total: texts.length });
    expect(translatedByAi({ translations: taken }, "en")).toBe(true);
    // The demo's sample is not the AI's.
    expect(translatedByAi({ translations: withTaken(withEnglish, "en", texts, suggestions, false) }, "en")).toBe(false);
  });

  it("gives the demo a sample of the originals, cut to each field", () => {
    const sample = sampleSuggestions(withEnglish, "en");
    expect([...sample.values()]).toContain("Sängerin");
    expect(sample.size).toBe(translationProgress(withEnglish, "en").total);
  });
});

describe("the field's markup", () => {
  const field = (max: number, language: "en" | "ar", locale: "de" | "ar" = "de") =>
    renderToStaticMarkup(
      <NextIntlClientProvider locale={locale} messages={locale === "de" ? de : ar} timeZone="UTC">
        <TranslationField label="Titel auf Englisch" stored="New album" max={max} language={language} describedBy="original-1" onCommit={() => undefined} />
      </NextIntlClientProvider>,
    );

  it("names the language it is written in and the original it translates", () => {
    const input = field(120, "en");
    expect(input).toMatch(/<input[^>]*lang="en"/);
    expect(input).toMatch(/<input[^>]*dir="ltr"/);
    expect(input).toMatch(/<input[^>]*aria-describedby="original-1 [^"]+-message"/);
    expect(input).toMatch(/<input[^>]*maxLength="120"/);
    expect(input).toContain('value="New album"');
    const area = field(AREA_FROM, "ar", "ar");
    expect(area).toMatch(/<textarea[^>]*lang="ar"/);
    expect(area).toMatch(/<textarea[^>]*dir="rtl"/);
    expect(area).toMatch(/<textarea[^>]*aria-describedby="original-1 [^"]+-message"/);
  });
});
