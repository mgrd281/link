import type { Block, Page, Profile } from "./schema";

/**
 * One creator page in several languages (ADR 0124). The page keeps one main language (`profile.locale`); the creator
 * can add translations of the page's own texts into the other languages Linkyo's page chrome speaks (de, en, ar).
 * They live in the page document as `profile.translations`:
 *
 *   { en: { profile: { "<key>": "…" }, blocks: { "<block id>": { "<key>": "…" } }, ai?: true }, ar: { … } }
 *
 * A translation is keyed by the fingerprint of the text it translates (`textKey`, FNV-1a in base 36), inside its
 * scope (the profile, or one block by its id): sorting a block's shows never moves a translated name onto another
 * show, and a changed original falls back to itself instead of showing an outdated translation. Only the texts
 * `TRANSLATABLE` names are ever replaced: never an address, a price, a date, a picture, a name of a person or work.
 * A text without a translation shows in the main language.
 *
 * Nothing here imports Zod (the schema types are type-only): published as `@linkyo/blocks/translations`, never from
 * the package's index, so the dashboard's first load and the creator pages' islands carry none of it. The profile
 * schema keeps a stored value as it is (a type only, so it adds no code to whoever loads the schema); every reader goes
 * through `readTranslations` / `translationsOf` (tolerant: a bad entry drops alone, a bad language drops alone,
 * anything else drops the whole map, never the profile).
 */

/** The languages a page and its chrome can speak (the site's own: `routing.locales`). */
export const PAGE_LANGUAGES = ["de", "en", "ar"] as const;
export type PageLanguage = (typeof PAGE_LANGUAGES)[number];
export const isPageLanguage = (value: unknown): value is PageLanguage => typeof value === "string" && (PAGE_LANGUAGES as readonly string[]).includes(value);

/** Each language in its own words, for the page's switcher and the dashboard (never translated). */
export const LANGUAGE_NAMES: Readonly<Record<PageLanguage, string>> = { de: "Deutsch", en: "English", ar: "العربية" };

/** How much a stored translation may hold (per language). A longer text or a further entry drops alone. */
export const TRANSLATION_LIMITS = {
  /** One text: the longest field that can be translated (a text block) is 2,000 characters. */
  text: 2000,
  /** Entries of the profile's texts. */
  profile: 24,
  /** Blocks with translated texts. */
  blocks: 200,
  /** Entries of one block (a full date list repeats names and cities: 100 shows × 2). */
  perBlock: 250,
  /** Entries of one language, all scopes together. */
  total: 1000,
} as const;

/** One language's translations: texts by their key, per scope; `ai` once an AI suggestion was taken (AI Act Art. 50). */
export interface PageTranslation {
  profile?: Record<string, string> | undefined;
  blocks?: Record<string, Record<string, string>> | undefined;
  ai?: true | undefined;
}
export type Translations = Partial<Record<PageLanguage, PageTranslation>>;

/** A text's key inside its scope: FNV-1a (32 bit) of its UTF-16 code units, in base 36 (at most 7 characters). */
export function textKey(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

const KEY = /^[0-9a-z]{1,8}$/;
const BLOCK_ID_MAX = 100;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The entries of one scope that are a key and a non-empty text within the cap, at most `max` (and what is left of `budget`). */
function readEntries(raw: unknown, max: number, budget: { left: number }): Record<string, string> | undefined {
  if (!isRecord(raw)) return undefined;
  const entries: [string, string][] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (entries.length >= max || budget.left <= 0) break;
    if (!KEY.test(key) || typeof value !== "string") continue;
    const text = value.trim();
    if (text === "" || text.length > TRANSLATION_LIMITS.text) continue;
    entries.push([key, text]);
    budget.left -= 1;
  }
  return Object.fromEntries(entries);
}

function readLanguage(raw: unknown): PageTranslation | undefined {
  if (!isRecord(raw)) return undefined;
  const budget = { left: TRANSLATION_LIMITS.total };
  const profile = readEntries(raw.profile, TRANSLATION_LIMITS.profile, budget);
  const blocks: [string, Record<string, string>][] = [];
  if (isRecord(raw.blocks)) {
    for (const [id, entries] of Object.entries(raw.blocks)) {
      if (blocks.length >= TRANSLATION_LIMITS.blocks) break;
      if (id.length === 0 || id.length > BLOCK_ID_MAX) continue;
      const read = readEntries(entries, TRANSLATION_LIMITS.perBlock, budget);
      if (read && Object.keys(read).length > 0) blocks.push([id, read]);
    }
  }
  return {
    ...(profile && Object.keys(profile).length > 0 ? { profile } : {}),
    ...(blocks.length > 0 ? { blocks: Object.fromEntries(blocks) } : {}),
    ...(raw.ai === true ? { ai: true as const } : {}),
  };
}

/**
 * A stored `profile.translations` as far as it is sound, or undefined: only the three languages, each an object
 * (an added language with nothing in it yet is `{}`), each entry a key and a trimmed text of at most 2,000 characters.
 */
export function readTranslations(raw: unknown): Translations | undefined {
  if (!isRecord(raw)) return undefined;
  const read: [PageLanguage, PageTranslation][] = [];
  for (const language of PAGE_LANGUAGES) {
    const entry = Object.hasOwn(raw, language) ? readLanguage(raw[language]) : undefined;
    if (entry) read.push([language, entry]);
  }
  return read.length > 0 ? Object.fromEntries(read) : undefined;
}

// ─── What can be translated ───────────────────────────────────────────────────────────────────

/**
 * The texts of each block type that a translation may replace, as paths (`*`: every item of a list) with each
 * field's own maximum. Never an address, a price, a date, a picture, a platform, a code, nor the name of a person,
 * a work or a brand (a song's title, an artist, a client, a quote's author, a brand's name, an app's or repository's
 * name). Types without an entry have no text of their own (a divider, socials, an image, music).
 */
export const TRANSLATABLE: Readonly<Partial<Record<Block["type"], readonly (readonly [string, number])[]>>> = {
  link: [["title", 120], ["subtitle", 80], ["badge", 16], ["barLabel", 16]],
  card: [["title", 120], ["description", 240]],
  header: [["title", 80], ["action.label", 40]],
  text: [["text", 2000]],
  gallery: [["title", 80]],
  video: [["title", 120]],
  shorts: [["title", 80], ["items.*.title", 120]],
  events: [["title", 80], ["items.*.name", 120], ["items.*.city", 80]],
  product: [["title", 120]],
  newsletter: [["title", 80], ["description", 200], ["button", 30]],
  brands: [["title", 80], ["items.*.role", 80]],
  app: [["description", 140], ["category", 40]],
  repo: [["description", 240]],
  live: [["title", 140]],
  project: [
    ["title", 60],
    ["summary", 140],
    ["role", 60],
    ["tags.*", 24],
    ["results.*.label", 24],
    ["story.about", 600],
    ["story.problem", 600],
    ["story.solution", 600],
    ["story.result", 600],
    ["pictures.*.caption", 120],
    ["links.*.label", 30],
  ],
  about: [["title", 80], ["text", 1000], ["facts.*.label", 24], ["facts.*.value", 40]],
  tools: [["title", 80], ["items.*", 32]],
  timeline: [["title", 80], ["items.*.role", 60], ["items.*.note", 120]],
  quotes: [["title", 80], ["items.*.text", 280], ["items.*.role", 80]],
  // The booking block's own title; its services are the account's data, read at render and never stored on the page (ADR 0110).
  booking: [["title", 80]],
  contact: [["title", 80], ["text", 160], ["status", 40], ["primary.label", 40], ["links.*.label", 40], ["steps.*", 80]],
};

/** The profile's texts a translation may replace (the name stays: it is a name). */
export const TRANSLATABLE_PROFILE: readonly (readonly [string, number])[] = [
  ["tagline", 80],
  ["bio", 160],
  ["location", 60],
  ["stats.*.label", 24],
  ["visibility.title", 60],
  ["visibility.description", 160],
];

type Path = readonly (string | number)[];

/** Every non-empty text under `value` at `pattern` ("items.*.name"), with its path. */
function textsAt(value: unknown, pattern: readonly string[], at: Path = []): { path: Path; text: string }[] {
  if (pattern.length === 0) return typeof value === "string" && value.trim() !== "" ? [{ path: at, text: value }] : [];
  const [head, ...rest] = pattern;
  if (head === "*") return Array.isArray(value) ? value.flatMap((item, index) => textsAt(item, rest, [...at, index])) : [];
  if (!isRecord(value) || head === undefined || !Object.hasOwn(value, head)) return [];
  return textsAt(value[head], rest, [...at, head]);
}

/** `value` with `text` at `path` (copied along the path only). */
function withTextAt<T>(value: T, path: Path, text: string): T {
  const [head, ...rest] = path;
  if (head === undefined) return text as T;
  if (Array.isArray(value) && typeof head === "number") return value.map((item: unknown, index) => (index === head ? withTextAt(item, rest, text) : item)) as T;
  if (isRecord(value) && typeof head === "string") return { ...value, [head]: withTextAt(value[head], rest, text) };
  return value;
}

/** One text of the page that can be translated. */
export interface TranslatableText {
  /** "profile", or the block's id. */
  scope: string;
  /** `textKey(source)`: where its translation is stored inside the scope. */
  key: string;
  source: string;
  /** The field's own maximum: a longer translation is not shown. */
  max: number;
  /** The field it stands in, as its spec names it ("title", "items.*.name"). */
  field: string;
  /** Its item in a list field (the first one when the same text stands in several). */
  index?: number | undefined;
}

function textsOf(scope: string, value: unknown, specs: readonly (readonly [string, number])[]): TranslatableText[] {
  const seen = new Set<string>();
  return specs.flatMap(([field, max]) =>
    textsAt(value, field.split(".")).flatMap(({ path, text }): TranslatableText[] => {
      const key = textKey(text);
      if (seen.has(key)) return [];
      seen.add(key);
      const index = path.find((part): part is number => typeof part === "number");
      return [{ scope, key, source: text, max, field, ...(index === undefined ? {} : { index }) }];
    }),
  );
}

/** The profile's texts that can be translated, each once (the same text in two places has one translation). */
export const profileTexts = (profile: Profile): TranslatableText[] => textsOf("profile", profile, TRANSLATABLE_PROFILE);

/** A block's texts that can be translated, each once. */
export const blockTexts = (block: Block): TranslatableText[] => textsOf(block.id, block, TRANSLATABLE[block.type] ?? []);

/** A scope's texts with `entries` put in: each one that has a translation within its field's maximum. */
function translated<T>(value: T, specs: readonly (readonly [string, number])[], entries: Record<string, string> | undefined): T {
  if (!entries) return value;
  let next = value;
  for (const [field, max] of specs) {
    for (const { path, text } of textsAt(value, field.split("."))) {
      const translation = Object.hasOwn(entries, textKey(text)) ? entries[textKey(text)] : undefined;
      if (translation !== undefined && translation.length <= max) next = withTextAt(next, path, translation);
    }
  }
  return next;
}

// ─── Which languages a page has ──────────────────────────────────────────────────────────────

/** The stored translations of a profile (tolerant: the dashboard keeps the page as it was saved, unparsed). */
export const translationsOf = (profile: Pick<Profile, "translations">): Translations => readTranslations(profile.translations) ?? {};

/** How many of the page's texts a language translates, of how many there are (the dashboard's "12 of 18"). */
export function translationProgress(page: Pick<Page, "profile" | "blocks">, language: PageLanguage): { done: number; total: number } {
  const entry = translationsOf(page.profile)[language];
  const texts = [...profileTexts(page.profile), ...page.blocks.flatMap(blockTexts)];
  const done = texts.filter((text) => {
    const entries = text.scope === "profile" ? entry?.profile : entry?.blocks?.[text.scope];
    const value = entries && Object.hasOwn(entries, text.key) ? entries[text.key] : undefined;
    return value !== undefined && value.length <= text.max;
  }).length;
  return { done, total: texts.length };
}

/**
 * The languages the page speaks to visitors: its main language first, then every other one that translates at least
 * one of its texts (in the order de, en, ar). A language added in the dashboard with nothing translated yet stays
 * there: visitors are never offered a page that is all in another language.
 */
export function pageLanguages(page: Pick<Page, "profile" | "blocks">): PageLanguage[] {
  const main = page.profile.locale;
  const stored = translationsOf(page.profile);
  return [main, ...PAGE_LANGUAGES.filter((language) => language !== main && stored[language] !== undefined && translationProgress(page, language).done > 0)];
}

/** The languages added to the page, translated or not yet (the dashboard's list), main language excluded. */
export const addedLanguages = (profile: Pick<Profile, "locale" | "translations">): PageLanguage[] => {
  const stored = translationsOf(profile);
  return PAGE_LANGUAGES.filter((language) => language !== profile.locale && stored[language] !== undefined);
};

/** Whether the AI wrote any of a language's texts (taken as a suggestion and kept): its page is marked as partly AI-written. */
export const translatedByAi = (profile: Pick<Profile, "translations">, language: PageLanguage): boolean => translationsOf(profile)[language]?.ai === true;

/**
 * The page as visitors see it in `language`: every text with a translation in it replaced (each within its field's
 * maximum), every other text as it is, `profile.locale` set to `language` (so the chrome, the direction and the
 * fonts follow), and no `translations` left in it. The main language, or one the page does not have, gives the page
 * in its main language, without `translations`; a page without any is returned as it is.
 */
export function shownPage<T extends Pick<Page, "profile" | "blocks">>(page: T, language: string): T {
  if (page.profile.translations === undefined) return page;
  const { translations: _stored, ...profile } = page.profile;
  const entry = isPageLanguage(language) && language !== page.profile.locale && pageLanguages(page).includes(language) ? translationsOf(page.profile)[language] : undefined;
  if (!entry || !isPageLanguage(language)) return { ...page, profile };
  return {
    ...page,
    profile: { ...translated(profile, TRANSLATABLE_PROFILE, entry.profile), locale: language },
    blocks: page.blocks.map((block) => translated(block, TRANSLATABLE[block.type] ?? [], entry.blocks?.[block.id])),
  };
}

// ─── Changes (the dashboard's) ────────────────────────────────────────────────────────────────

/** What is stored for no language at all: nothing (the profile then has no `translations` key). */
const stored = (translations: Translations): Translations | undefined => (Object.keys(translations).length > 0 ? translations : undefined);

/** Adds a language with nothing translated yet (`{}`). Already there, or the main language: unchanged. */
export function withLanguage(profile: Pick<Profile, "locale" | "translations">, language: PageLanguage): Translations | undefined {
  const current = translationsOf(profile);
  if (language === profile.locale || current[language] !== undefined) return readTranslations(profile.translations);
  return { ...current, [language]: {} };
}

/** Takes a language and all its texts off the page; undefined when none is left. */
export function withoutLanguage(profile: Pick<Profile, "translations">, language: PageLanguage): Translations | undefined {
  const { [language]: _removed, ...rest } = translationsOf(profile);
  return stored(rest);
}

/**
 * Keeps only what the page can still show: entries of texts the page still has (a changed original has a new key; its
 * old translation would never show again), and blocks still on the page. The dashboard writes through this.
 */
export function prunedTranslations(page: Pick<Page, "profile" | "blocks">): Translations | undefined {
  const current = translationsOf(page.profile);
  const keys = new Map<string, Set<string>>([["profile", new Set(profileTexts(page.profile).map((text) => text.key))]]);
  for (const block of page.blocks) keys.set(block.id, new Set(blockTexts(block).map((text) => text.key)));
  const keep = (scope: string, entries: Record<string, string> | undefined) => Object.fromEntries(Object.entries(entries ?? {}).filter(([key]) => keys.get(scope)?.has(key) === true));
  const next = Object.fromEntries(
    Object.entries(current).map(([language, entry]) => {
      const profile = keep("profile", entry.profile);
      const blocks = Object.fromEntries(Object.entries(entry.blocks ?? {}).flatMap(([id, entries]) => {
        const kept = keep(id, entries);
        return Object.keys(kept).length > 0 ? [[id, kept]] : [];
      }));
      return [language, { ...(Object.keys(profile).length > 0 ? { profile } : {}), ...(Object.keys(blocks).length > 0 ? { blocks } : {}), ...(entry.ai ? { ai: true as const } : {}) }];
    }),
  ) as Translations;
  return stored(next);
}

/**
 * The page's translations with one text in `language` set (`text`, trimmed and cut to the field's maximum) or, empty,
 * taken out, and with what the page can no longer show pruned. `ai`: the text came from an AI suggestion the creator
 * took (the language is then marked as partly AI-written until it is removed).
 */
export function withTranslation(
  page: Pick<Page, "profile" | "blocks">,
  language: PageLanguage,
  target: Pick<TranslatableText, "scope" | "key" | "max">,
  text: string,
  { ai = false }: { ai?: boolean } = {},
): Translations | undefined {
  return withTranslations(page, language, [{ ...target, text }], { ai });
}

/** As `withTranslation`, for several texts in one change (an AI suggestion taken whole: one undo step). */
export function withTranslations(
  page: Pick<Page, "profile" | "blocks">,
  language: PageLanguage,
  changes: readonly (Pick<TranslatableText, "scope" | "key" | "max"> & { text: string })[],
  { ai = false }: { ai?: boolean } = {},
): Translations | undefined {
  const current = readTranslations(prunedTranslations(page)) ?? {};
  const entry: PageTranslation = { ...(current[language] ?? {}) };
  for (const { scope, key, max, text } of changes) {
    const value = Array.from(text.trim()).slice(0, Math.min(max, TRANSLATION_LIMITS.text)).join("").trim();
    if (scope === "profile") {
      const { [key]: _old, ...rest } = entry.profile ?? {};
      entry.profile = value === "" ? rest : { ...rest, [key]: value };
    } else {
      const { [key]: _old, ...rest } = entry.blocks?.[scope] ?? {};
      const blocks = { ...(entry.blocks ?? {}), [scope]: value === "" ? rest : { ...rest, [key]: value } };
      // A block left without texts goes (the spread keeps every other block in its place).
      entry.blocks = Object.fromEntries(Object.entries(blocks).filter(([, texts]) => Object.keys(texts).length > 0));
    }
  }
  const next: PageTranslation = {
    ...(entry.profile && Object.keys(entry.profile).length > 0 ? { profile: entry.profile } : {}),
    ...(entry.blocks && Object.keys(entry.blocks).length > 0 ? { blocks: entry.blocks } : {}),
    ...(entry.ai || ai ? { ai: true as const } : {}),
  };
  return readTranslations({ ...current, [language]: next });
}

/** A text's stored translation in `language`, or "" (the dashboard's field). */
export function translationOf(profile: Pick<Profile, "translations">, language: PageLanguage, target: Pick<TranslatableText, "scope" | "key">): string {
  const entry = translationsOf(profile)[language];
  const entries = target.scope === "profile" ? entry?.profile : entry?.blocks?.[target.scope];
  return entries && Object.hasOwn(entries, target.key) ? (entries[target.key] ?? "") : "";
}
