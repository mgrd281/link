import type { Block, Page } from "@linkyo/blocks";
import {
  blockTexts,
  profileTexts,
  translationOf,
  withTranslation,
  withTranslations,
  type PageLanguage,
  type TranslatableText,
  type Translations,
} from "@linkyo/blocks/translations";

import { TRANSLATE_CHARACTERS_MAX, TRANSLATE_TEXTS_MAX } from "@/features/ai/translate-request";

/*
 * The Languages screen's model (ADR 0124), apart from React: which texts it lists and how, what one change writes,
 * and what the AI is asked for. Every change goes through the page's store as one `profile` patch (one undo step).
 */

type PageLike = Pick<Page, "profile" | "blocks">;

/** The word (under `app.languages.fields`) for each translatable field of the spec (`TRANSLATABLE`, `TRANSLATABLE_PROFILE`). */
export const FIELD_WORDS = {
  tagline: "tagline",
  bio: "bio",
  location: "location",
  "stats.*.label": "stat",
  "visibility.title": "pauseTitle",
  "visibility.description": "pauseText",
  title: "title",
  subtitle: "subtitle",
  badge: "badge",
  barLabel: "barLabel",
  description: "description",
  "action.label": "button",
  text: "text",
  "items.*.title": "itemTitle",
  "items.*.name": "event",
  "items.*.city": "city",
  button: "button",
  "items.*.role": "role",
  category: "category",
  summary: "summary",
  role: "role",
  "tags.*": "tag",
  "results.*.label": "result",
  "story.about": "storyAbout",
  "story.problem": "storyProblem",
  "story.solution": "storySolution",
  "story.result": "storyResult",
  "pictures.*.caption": "caption",
  "links.*.label": "linkLabel",
  "facts.*.label": "factLabel",
  "facts.*.value": "factValue",
  "items.*": "item",
  "items.*.note": "note",
  "items.*.text": "quote",
  status: "status",
  "primary.label": "button",
  "steps.*": "step",
} as const satisfies Record<string, string>;

export type FieldWord = (typeof FIELD_WORDS)[keyof typeof FIELD_WORDS];

/** A field's word; a field the table does not know yet reads as "Text". */
export const fieldWord = (field: string): FieldWord => (Object.hasOwn(FIELD_WORDS, field) ? FIELD_WORDS[field as keyof typeof FIELD_WORDS] : "text");

/** One group of the screen: the profile, or one block, with its texts. */
export interface TextGroup {
  scope: string;
  /** The block (none for the profile): its name comes from the dashboard's `label`. */
  block: Block | null;
  texts: TranslatableText[];
}

/** The page's texts by group, in the page's order (profile first); groups without a text are left out. */
export function textGroups(page: PageLike): TextGroup[] {
  const groups: TextGroup[] = [{ scope: "profile", block: null, texts: profileTexts(page.profile) }, ...page.blocks.map((block) => ({ scope: block.id, block, texts: blockTexts(block) }))];
  return groups.filter((group) => group.texts.length > 0);
}

/** The key a text has in the screen, in a suggestion and in the AI request. */
export const textId = (text: Pick<TranslatableText, "scope" | "key">): string => `${text.scope}:${text.key}`;

/**
 * What an added language's row says: that the page has no text to translate yet (never "0 of 0"), how much is
 * translated, or that none is yet and visitors do not see the language.
 */
export const languageStatus = ({ done, total }: { done: number; total: number }): "noTexts" | "progress" | "waiting" =>
  total === 0 ? "noTexts" : done > 0 ? "progress" : "waiting";

/**
 * The translations after a field is left with `value` in it, or null when nothing changed (no undo step for a
 * field that was only visited).
 */
export function committed(page: PageLike, language: PageLanguage, text: TranslatableText, value: string): Translations | undefined | null {
  if (value.trim() === translationOf(page.profile, language, text)) return null;
  return withTranslation(page, language, text, value);
}

/** The translations with suggestions taken (all of them at once is one change). `ai`: they came from the AI. */
export function withTaken(page: PageLike, language: PageLanguage, texts: readonly TranslatableText[], suggestions: ReadonlyMap<string, string>, ai: boolean): Translations | undefined {
  const changes = texts.flatMap((text) => {
    const suggestion = suggestions.get(textId(text));
    return suggestion !== undefined && translationOf(page.profile, language, text) === "" ? [{ ...text, text: suggestion }] : [];
  });
  return withTranslations(page, language, changes, { ai });
}

/** The texts still empty in `language`, as many as one AI request carries (in the page's order). */
export function textsToAsk(page: PageLike, language: PageLanguage): { key: string; text: string; max: number }[] {
  const asked: { key: string; text: string; max: number }[] = [];
  let characters = 0;
  for (const group of textGroups(page)) {
    for (const text of group.texts) {
      if (translationOf(page.profile, language, text) !== "") continue;
      const source = text.source.trim();
      if (source === "" || asked.length >= TRANSLATE_TEXTS_MAX || characters + source.length > TRANSLATE_CHARACTERS_MAX) continue;
      characters += source.length;
      asked.push({ key: textId(text), text: source, max: text.max });
    }
  }
  return asked;
}

/**
 * The demo's sample (no AI is asked there, and nothing leaves the browser): each empty text's original, copied, cut
 * to its field. The screen labels it as a sample; taking one is not marked as AI-written.
 */
export function sampleSuggestions(page: PageLike, language: PageLanguage): Map<string, string> {
  return new Map(textsToAsk(page, language).map((text) => [text.key, Array.from(text.text).slice(0, text.max).join("")]));
}
