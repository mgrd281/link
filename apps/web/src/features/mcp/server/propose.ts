import "server-only";

import { blockSchema, type Block, type BlockType } from "@linkyo/blocks";
import { SWATCH_NAMES, TEMPLATE_IDS } from "@linkyo/blocks/ai-plan";
import { slugFor } from "@linkyo/blocks/project";
import { NO_IMAGE } from "@linkyo/blocks/rules";
import { creatorTokens } from "@linkyo/tokens";

import { checkFreeText, factsFrom, type Facts } from "@/features/ai/content-rules";
import { validatePage } from "@/features/app/page-rules";

import { applyOp, blockProblems, LOCKED_FIELDS, withChanges, type BlockPosition, type McpOp, type PageParts, type ProfileChanges } from "../ops";
import type { LibraryImage } from "./page-view";
import { randomId } from "./oauth";

/**
 * From an assistant's tool arguments to one checked change (ADR 0126): the same block schema and limits as the
 * editor, the AI builder's content rules for free texts, and pictures only from the page itself. A problem is
 * answered in words the assistant can act on (`ToolInputError`), never half applied.
 */

export class ToolInputError extends Error {}

/** Block types an assistant may add: what the editor's Add sheet offers, without the newsletter (no sign-up list for real accounts yet) and the live block (its state comes from the platform). */
export const ADD_TYPES = [
  "link",
  "header",
  "text",
  "socials",
  "music",
  "video",
  "shorts",
  "events",
  "product",
  "app",
  "repo",
  "project",
  "about",
  "tools",
  "timeline",
  "quotes",
  "contact",
  "image",
  "gallery",
  "card",
  "brands",
  "divider",
] as const satisfies readonly BlockType[];

/** Pictures a block type cannot be without: left for the creator ("none:") when the assistant gives none. */
const REQUIRED_IMAGES: Partial<Record<BlockType, readonly string[]>> = {
  card: ["image"],
  image: ["image"],
  video: ["poster"],
  music: ["cover"],
  product: ["image"],
  app: ["icon"],
};

/** Fields that hold the creator's words: the content rules apply to them (no e-mail, phone, unknown address). */
const FREE_TEXT = new Set([
  "title",
  "subtitle",
  "description",
  "text",
  "summary",
  "label",
  "status",
  "badge",
  "caption",
  "quote",
  "name",
  "role",
  "client",
  "alt",
  "venue",
  "city",
  "note",
  "author",
  "steps",
  "artist",
  "developer",
  "displayName",
  "tagline",
  "bio",
  "location",
  "avatarAlt",
]);

/** The placeholders get_page shows for hidden contact details: never written back. */
const PLACEHOLDER = /\[(?:E-Mail|Telefon)\]/;

const PAGE_PROBLEMS: Record<string, string> = {
  tooMany: "A page holds at most 24 projects.",
  oneContact: "A page has one contact block; suggest changes to the existing one instead.",
  slugTaken: "This project address (slug) is already used on the page.",
  pageSize: "The page would get too large.",
};

export interface ProposeContext {
  draft: PageParts;
  library: ReadonlyMap<string, LibraryImage>;
}

/** Notes for the assistant about what was changed on the way in (texts cleaned). */
export type Notes = Set<string>;

const TEXT_CLEANED = "E-mail addresses, phone numbers and web addresses that are not on the page were left out of free texts (put them in a link or contact block's url instead).";

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function strings(value: unknown, into: string[], key = "", onlyUrls = false): string[] {
  if (typeof value === "string") {
    if (!onlyUrls || key === "url") into.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((item) => strings(item, into, key, onlyUrls));
  } else if (isObject(value)) {
    for (const [inner, field] of Object.entries(value)) strings(field, into, inner, onlyUrls);
  }
  return into;
}

/** What free texts may name: numbers and web hosts already on the page, and the hosts this change links to. */
function factsFor(draft: PageParts, input: unknown): Facts {
  return factsFrom([...strings(draft.profile, []), ...strings(draft.blocks, []), ...strings(input, [], "", true)]);
}

function picture(record: Record<string, unknown>, library: ReadonlyMap<string, LibraryImage>, facts: Facts, notes: Notes): Record<string, unknown> {
  const src = record.src;
  const alt = typeof record.alt === "string" ? cleanText(record.alt, facts, notes) : undefined;
  if (src === NO_IMAGE || src === "" || src === undefined) return { src: NO_IMAGE, alt: alt ?? "" };
  if (typeof src === "string" && src.startsWith("img:")) {
    const found = library.get(src);
    if (!found) throw new ToolInputError(`Unknown picture ${src}. Use a reference from get_page's "images", or "none:" to leave the picture for the creator.`);
    const { src: stored, w, h, tone, top, focal } = found.image;
    return Object.fromEntries(Object.entries({ src: stored, w, h, tone, top, focal, alt: alt ?? found.alt }).filter(([, value]) => value !== undefined));
  }
  throw new ToolInputError(
    'Pictures can only be ones already on the page (a reference like "img:…" from get_page) or "none:" for the creator to add one in Linkyo. Linkyo never fetches pictures from web addresses.',
  );
}

function cleanText(text: string, facts: Facts, notes: Notes): string {
  const checked = checkFreeText(text, facts);
  if (checked.changed) notes.add(TEXT_CLEANED);
  return checked.text;
}

/** The assistant's values as stored: placeholders refused, free texts cleaned, picture references resolved. */
function prepare(value: unknown, key: string, context: { library: ReadonlyMap<string, LibraryImage>; facts: Facts; notes: Notes }): unknown {
  if (typeof value === "string") {
    if (PLACEHOLDER.test(value)) {
      throw new ToolInputError(`"${key}" holds a hidden value ([E-Mail] or [Telefon]). Leave out fields you do not change; the creator fills in contact details in Linkyo.`);
    }
    return FREE_TEXT.has(key) ? cleanText(value, context.facts, context.notes) : value;
  }
  if (Array.isArray(value)) return value.map((item) => prepare(item, key, context));
  if (!isObject(value)) return value;
  if ("src" in value) return picture(value, context.library, context.facts, context.notes);
  return Object.fromEntries(Object.entries(value).map(([inner, field]) => [inner, prepare(field, inner, context)]));
}

/** Zod's problems, as a short list the assistant can fix. */
function explain(issues: readonly { path: readonly PropertyKey[]; message: string }[]): string {
  return issues
    .slice(0, 8)
    .map((issue) => `${issue.path.map(String).join(".") || "(block)"}: ${issue.message}`)
    .join("; ");
}

function checkBlock(candidate: Record<string, unknown>): Block {
  const parsed = blockSchema.safeParse(candidate);
  if (!parsed.success) throw new ToolInputError(`The block does not fit Linkyo's rules: ${explain(parsed.error.issues)}. See list_block_types with this type.`);
  const problems = blockProblems(parsed.data);
  if (problems.length > 0) throw new ToolInputError(`The block does not fit Linkyo's rules: ${problems.join("; ")}.`);
  return parsed.data;
}

/** The page rules for the page the change would make, in words. */
export function pageProblems(parts: PageParts): string[] {
  if (parts.blocks.length > 200) return ["A page holds at most 200 blocks."];
  return validatePage({ page: { profile: parts.profile, blocks: parts.blocks } }, { real: false }).map((problem) => PAGE_PROBLEMS[problem] ?? problem);
}

function readPosition(value: unknown, draft: PageParts): BlockPosition {
  if (value === undefined || value === null || value === "" || value === "end") return "end";
  if (value === "start") return "start";
  if (typeof value === "string" && /^(?:after|before):/.test(value)) {
    const id = value.slice(value.indexOf(":") + 1);
    if (draft.blocks.some((block) => block.id === id)) return value as BlockPosition;
    throw new ToolInputError(`No block with id "${id}" on the page (see get_page).`);
  }
  throw new ToolInputError('position is "start", "end", "after:<block id>" or "before:<block id>".');
}

function blockById(draft: PageParts, id: unknown): Block {
  const block = typeof id === "string" ? draft.blocks.find((item) => item.id === id) : undefined;
  if (!block) throw new ToolInputError(`No block with id ${JSON.stringify(id)} on the page (see get_page; blocks you suggested to add count too).`);
  return block;
}

export function buildAdd(args: Record<string, unknown>, context: ProposeContext, notes: Notes): McpOp {
  const input = args.block;
  if (!isObject(input)) throw new ToolInputError("block must be an object with the block's type and fields.");
  const type = input.type;
  if (typeof type !== "string" || !(ADD_TYPES as readonly string[]).includes(type)) {
    throw new ToolInputError(`type must be one of: ${ADD_TYPES.join(", ")}.`);
  }
  const fields = Object.fromEntries(Object.entries(input).filter(([key]) => !LOCKED_FIELDS.has(key) && key !== "type"));
  for (const key of REQUIRED_IMAGES[type as BlockType] ?? []) if (fields[key] === undefined) fields[key] = { src: NO_IMAGE, alt: "" };
  const prepared = prepare(fields, "", { library: context.library, facts: factsFor(context.draft, fields), notes }) as Record<string, unknown>;
  if (type === "project" && typeof prepared.slug !== "string" && typeof prepared.title === "string") {
    const taken = context.draft.blocks.flatMap((block) => (block.type === "project" ? [block.slug, ...(block.was ?? [])] : []));
    prepared.slug = slugFor(prepared.title, taken, context.draft.profile.locale === "de" ? "projekt" : "project");
  }
  const id = `${type}-ai-${randomId(6).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  const block = checkBlock({ ...prepared, type, id, origin: "ai" });
  return { op: "add", block, position: readPosition(args.position, context.draft) };
}

export function buildUpdate(args: Record<string, unknown>, context: ProposeContext, notes: Notes): McpOp {
  const block = blockById(context.draft, args.id);
  const changes = args.changes;
  if (!isObject(changes) || Object.keys(changes).length === 0) throw new ToolInputError("changes must name at least one field to change.");
  const locked = Object.keys(changes).filter((key) => LOCKED_FIELDS.has(key));
  if (locked.length > 0) throw new ToolInputError(`These fields cannot be changed: ${locked.join(", ")}. To change a block's type, suggest a new block and the removal of this one.`);
  const prepared = prepare(changes, "", { library: context.library, facts: factsFor(context.draft, changes), notes }) as Record<string, unknown>;
  const merged = withChanges({ ...block }, prepared);
  checkBlock({ ...merged, id: block.id, type: block.type, origin: "ai" });
  return { op: "update", id: block.id, changes: prepared };
}

export function buildRemove(args: Record<string, unknown>, context: ProposeContext): McpOp {
  return { op: "remove", id: blockById(context.draft, args.id).id };
}

export function buildOrder(args: Record<string, unknown>, context: ProposeContext): McpOp {
  const ids = args.ids;
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === "string")) throw new ToolInputError("ids must be a list of block ids.");
  const page = context.draft.blocks.map((block) => block.id);
  const missing = page.filter((id) => !ids.includes(id));
  const unknown = ids.filter((id) => !page.includes(id));
  if (missing.length > 0 || unknown.length > 0 || new Set(ids).size !== ids.length) {
    throw new ToolInputError(
      `ids must list every block of the page once, in the new order.${missing.length > 0 ? ` Missing: ${missing.join(", ")}.` : ""}${unknown.length > 0 ? ` Not on the page: ${unknown.join(", ")}.` : ""}`,
    );
  }
  return { op: "order", ids };
}

const PROFILE_FIELDS = ["displayName", "tagline", "bio", "location", "avatarAlt"] as const;

export function buildProfile(args: Record<string, unknown>, context: ProposeContext, notes: Notes): McpOp {
  const given = PROFILE_FIELDS.filter((key) => args[key] !== undefined);
  if (given.length === 0) throw new ToolInputError(`Give at least one of: ${PROFILE_FIELDS.join(", ")}.`);
  const facts = factsFor(context.draft, {});
  const changes: ProfileChanges = {};
  for (const key of given) {
    const value = args[key];
    if (typeof value !== "string") throw new ToolInputError(`${key} must be text.`);
    changes[key] = prepare(value.trim(), key, { library: context.library, facts, notes }) as string;
  }
  const limits: Record<(typeof PROFILE_FIELDS)[number], [number, number]> = { displayName: [1, 60], tagline: [0, 80], bio: [0, 160], location: [0, 60], avatarAlt: [0, 300] };
  for (const key of given) {
    const [min, max] = limits[key];
    // As the editor's schema counts (UTF-16 units).
    const length = (changes[key] ?? "").length;
    if (length < min || length > max) throw new ToolInputError(`${key} must be ${String(min)} to ${String(max)} characters (it has ${String(length)}).`);
  }
  return { op: "profile", changes };
}

export function buildTheme(args: Record<string, unknown>): McpOp {
  const { template, accent } = args;
  if (template === undefined && accent === undefined) throw new ToolInputError("Give a template, an accent, or both.");
  if (template !== undefined && (typeof template !== "string" || !(TEMPLATE_IDS as readonly string[]).includes(template))) {
    throw new ToolInputError(`template must be one of: ${TEMPLATE_IDS.join(", ")}.`);
  }
  if (accent !== undefined && accent !== "template" && (typeof accent !== "string" || !(SWATCH_NAMES as readonly string[]).includes(accent))) {
    throw new ToolInputError(`accent must be "template" or one of: ${SWATCH_NAMES.join(", ")}.`);
  }
  const hex = typeof accent === "string" && accent !== "template" ? creatorTokens.swatches[accent as keyof typeof creatorTokens.swatches].toUpperCase() : null;
  return {
    op: "theme",
    ...(typeof template === "string" ? { template } : {}),
    ...(accent === undefined ? {} : { accent: hex }),
  };
}

/** At most this many blocks in one `propose_page` call (a suggestion holds 50 changes). */
export const MAX_PAGE_BLOCKS = 40;

/**
 * A whole page in one call (ADR 0144): profile texts, the look and the blocks in their order, each held to the same rules
 * as a change of its own. All or nothing: every problem is named with its place, so the assistant puts them right in one
 * go. The profile is checked last (its texts may name the web addresses the blocks link to) and listed first.
 */
export function buildPage(args: Record<string, unknown>, context: ProposeContext, notes: Notes): McpOp[] {
  const { profile, theme, blocks } = args;
  if (profile === undefined && theme === undefined && blocks === undefined) throw new ToolInputError("Give at least one of: profile, theme, blocks.");
  if (blocks !== undefined && !Array.isArray(blocks)) throw new ToolInputError("blocks must be a list of blocks, in their order on the page.");
  const list: unknown[] = blocks ?? [];
  if (list.length > MAX_PAGE_BLOCKS) throw new ToolInputError(`Send at most ${String(MAX_PAGE_BLOCKS)} blocks in one call.`);
  const problems: string[] = [];
  let draft = context.draft;
  const step = (place: string, build: (input: ProposeContext) => McpOp): McpOp[] => {
    try {
      const op = build({ draft, library: context.library });
      const next = applyOp(draft, op);
      const wrong = next ? pageProblems(next) : ["It does not fit the page."];
      if (next && wrong.length === 0) {
        draft = next;
        return [op];
      }
      problems.push(`${place}: ${wrong.join(" ")}`);
    } catch (error) {
      if (!(error instanceof ToolInputError)) throw error;
      problems.push(`${place}: ${error.message}`);
    }
    return [];
  };
  const added = list.flatMap((block, index) => step(`blocks[${String(index)}]`, (input) => buildAdd({ block }, input, notes)));
  const look = theme === undefined ? [] : step("theme", () => buildTheme(isObject(theme) ? theme : {}));
  const texts = profile === undefined ? [] : step("profile", (input) => buildProfile(isObject(profile) ? profile : {}, input, notes));
  if (problems.length > 0) throw new ToolInputError(`Nothing was saved. Put these right and send the whole call again:\n${problems.map((problem) => `- ${problem}`).join("\n")}`);
  return [...texts, ...look, ...added];
}
