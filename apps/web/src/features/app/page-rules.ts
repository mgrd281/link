import type { Block, Page } from "@linkyo/blocks";
import { MAX_PROJECTS, PROJECT_SLUG, PROJECT_SLUG_MAX, PROJECT_SLUG_MIN, RESERVED_PROJECT_SLUGS } from "@linkyo/blocks/rules";

/*
 * The dashboard's own rules for a page and its blocks, without the schema: what the screens need before a sheet opens
 * (ADR 0137). The check of one block against the schema, which brings Zod, is `validateBlock` in ./validate.ts; only the
 * sheets that save a block load it.
 */

/**
 * Field errors by path ("title", "items.0.url"), as message keys under app.errors; keys that start
 * with "portfolio." are under app.portfolio ("portfolio.slugTaken"), keys that start with "mediaKit."
 * under app.mediaKit.errors ("mediaKit.count", ADR 0095), keys that start with "limits." under
 * app.limits ("limits.galleryTooMany", ADR 0096). The path "page" holds a problem of the page
 * as a whole (a 25th project, a second contact block).
 */
export type FieldErrors = Record<string, string>;

/** A schema's problem as Zod reports it: where, and what kind (the parts `zodFieldErrors` reads). */
export interface SchemaIssue {
  path: readonly PropertyKey[];
  code: string;
  origin?: string | undefined;
  format?: string | undefined;
}

/**
 * A schema's problems as field errors: the first per path, in the dashboard's words (required, too long, a
 * web address, "at least one", else "check this field"). Paths already in `errors` keep their message.
 */
export function zodFieldErrors(issues: readonly SchemaIssue[], errors: FieldErrors = {}): FieldErrors {
  for (const issue of issues) {
    const path = issue.path.map(String).join(".");
    if (errors[path]) continue;
    errors[path] =
      issue.code === "too_small"
        ? issue.origin === "array"
          ? "atLeastOne"
          : "required"
        : issue.code === "too_big"
          ? "tooLong"
          : issue.code === "invalid_format" && issue.format === "url"
            ? "url"
            : "invalid";
  }
  return errors;
}

/** At most this many lines in a project's code sample (the schema caps the characters). */
export const MAX_CODE_LINES = 30;

/**
 * The page a block is being edited on. The edit forms register every draft they hand on with
 * `inPage`, so the same check that runs on save can see the other blocks (a slug taken by another
 * project, a second contact block) without the save itself knowing about pages.
 */
const pages = new WeakMap<Block, readonly Block[]>();

/** Marks a draft as edited on a page with these blocks (the draft's own older version may be among them). */
export function inPage<B extends Block>(block: B, blocks: readonly Block[]): B {
  pages.set(block, blocks);
  return block;
}

/** The other blocks of the page a draft was registered on (`inPage`); undefined for one that never was. */
export const blocksOf = (block: Block): readonly Block[] | undefined => pages.get(block);

/** Why a slug cannot be used on this page, as an app.portfolio key; null when it can. */
export function slugProblem(slug: string, id: string, blocks: readonly Block[]): "slugInvalid" | "slugReserved" | "slugTaken" | null {
  if (slug.length < PROJECT_SLUG_MIN || slug.length > PROJECT_SLUG_MAX || !PROJECT_SLUG.test(slug)) return "slugInvalid";
  if (RESERVED_PROJECT_SLUGS.has(slug)) return "slugReserved";
  // Another project's current address is taken; one of its earlier addresses can be taken over.
  if (blocks.some((block) => block.type === "project" && block.id !== id && block.slug === slug)) return "slugTaken";
  return null;
}

/** A page-level problem, as a key under app.portfolio. */
export type PageProblem = "tooMany" | "oneContact" | "slugTaken" | "pageSize";

/** The page's size from which the editor warns (the database refuses a little over 1,000,000 bytes). */
export const PAGE_SIZE_WARNING = 800_000;

/** Pictures kept inside the page (the demo's data URLs) do not count: real accounts keep them in Storage. */
function withoutData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutData);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withoutData(inner)]));
  return typeof value === "string" && value.startsWith("data:") ? "" : value;
}

/** The UTF-8 size of what a real account stores for its page: page, look and legal details. */
export const storedSize = (parts: { page: Pick<Page, "profile" | "blocks">; theme?: unknown; legal?: unknown }): number =>
  new TextEncoder().encode(JSON.stringify(withoutData([parts.page, parts.theme ?? null, parts.legal ?? null]))).length;

/**
 * The page rules (at most 24 projects, every project address once, one contact block) and, with
 * real accounts only, a warning when the page gets close to the database's size limit. In the demo
 * nothing is measured: the browser's own storage is the limit there, and saving says so.
 */
export function validatePage(parts: { page: Pick<Page, "profile" | "blocks">; theme?: unknown; legal?: unknown }, { real }: { real: boolean }): PageProblem[] {
  const problems: PageProblem[] = [];
  const { blocks } = parts.page;
  if (blocks.filter((block) => block.type === "project").length > MAX_PROJECTS) problems.push("tooMany");
  if (blocks.filter((block) => block.type === "contact").length > 1) problems.push("oneContact");
  const addresses = blocks.flatMap((block) => (block.type === "project" ? [block.slug, ...(block.was ?? [])] : []));
  if (new Set(addresses).size !== addresses.length) problems.push("slugTaken");
  if (real && storedSize(parts) >= PAGE_SIZE_WARNING) problems.push("pageSize");
  return problems;
}
