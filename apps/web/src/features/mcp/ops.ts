import { AI_PROFILE_FIELDS, blockSchema, profileSchema, type AiProfileField, type Block, type Profile } from "@linkyo/blocks";
import { isTemplate, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import * as z from "zod";

import { validatePage } from "@/features/app/page-rules";
import { validateBlock } from "@/features/app/validate";

/**
 * A suggestion from an AI assistant (ADR 0126) as a list of changes, pure and shared by our server (which builds and
 * stores the list) and the dashboard (which shows it and applies the ticked changes to the page as it is then).
 *
 * Changes, not a whole page: the creator keeps editing while an assistant suggests, so each change is applied to the
 * page as it is when the creator applies it. A change that no longer fits (its block was removed, a second contact
 * block, a text too long) is left out and the review says so; nothing is applied half.
 */

/** Where an added block goes: first, last (the default), or right after or before a block. */
export type BlockPosition = "start" | "end" | `after:${string}` | `before:${string}`;

/** Profile texts an assistant may change. The photo itself never: only its description. */
export interface ProfileChanges {
  displayName?: string;
  tagline?: string;
  bio?: string;
  location?: string;
  avatarAlt?: string;
}

export type McpOp =
  | { op: "add"; block: Block; position: BlockPosition }
  /** Top-level fields of the block, replaced whole; `null` removes an optional field. */
  | { op: "update"; id: string; changes: Record<string, unknown> }
  | { op: "remove"; id: string }
  /** Block ids in their new order. */
  | { op: "order"; ids: string[] }
  | { op: "profile"; changes: ProfileChanges }
  /** A template (its own colours unless `accent` is given) and/or an accent (#RRGGBB, or null for the template's). */
  | { op: "theme"; template?: string; accent?: string | null };

export interface PageParts {
  profile: Profile;
  blocks: Block[];
  theme: CreatorThemeConfig;
}

/** Fields an assistant never sets on a block: who it is, where it came from, what a provider or Linkyo fills in. */
export const LOCKED_FIELDS = new Set(["id", "type", "origin", "feed", "isLive", "viewers", "was"]);

const HEX = /^#[0-9A-Fa-f]{6}$/;
const POSITION = /^(?:start|end|(?:after|before):.{1,200})$/;

const profileChangesSchema = z
  .object({
    displayName: profileSchema.shape.displayName,
    tagline: z.string().max(80),
    bio: profileSchema.shape.bio,
    location: z.string().max(60),
    avatarAlt: z.string().max(300),
  })
  .partial()
  .strict();

/** A stored change, checked again when it is read (the dashboard reads what our server wrote, but never trusts it). */
export const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), block: blockSchema, position: z.string().regex(POSITION) }),
  z.object({ op: z.literal("update"), id: z.string().min(1).max(200), changes: z.record(z.string(), z.unknown()) }),
  z.object({ op: z.literal("remove"), id: z.string().min(1).max(200) }),
  z.object({ op: z.literal("order"), ids: z.array(z.string().min(1).max(200)).max(200) }),
  z.object({ op: z.literal("profile"), changes: profileChangesSchema }),
  z.object({ op: z.literal("theme"), template: z.string().optional(), accent: z.string().regex(HEX).nullable().optional() }),
]);

/** The stored list as changes; one that does not parse is dropped (it would not apply anyway). */
export function readOps(value: unknown): McpOp[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = opSchema.safeParse(item);
    return parsed.success ? [parsed.data as McpOp] : [];
  });
}

/** A block's problems as validateBlock sees them, without "a picture is missing": the creator adds pictures later. */
export function blockProblems(block: Block): string[] {
  const errors = validateBlock(block) ?? {};
  return Object.entries(errors)
    .filter(([, message]) => message !== "imageRequired")
    .map(([path, message]) => `${path}: ${message}`);
}

/** `record` with `changes` at the top level: a value replaces the field, null removes it; locked fields stay as they are. */
export function withChanges(record: Record<string, unknown>, changes: Record<string, unknown>): Record<string, unknown> {
  const open = Object.entries(changes).filter(([key]) => !LOCKED_FIELDS.has(key));
  const removed = new Set(open.filter(([, value]) => value === null).map(([key]) => key));
  return Object.fromEntries([...Object.entries(record).filter(([key]) => !removed.has(key)), ...open.filter(([, value]) => value !== null)]);
}

/** The block with `changes` merged in (top level; null removes), as the schema reads it, or null when it does not parse. */
export function mergeBlock(block: Block, changes: Record<string, unknown>): Block | null {
  const merged = withChanges({ ...block }, changes);
  // The text is now the assistant's (provenance, ADR 0065): "ai" like a block an AI draft wrote.
  const parsed = blockSchema.safeParse({ ...merged, id: block.id, type: block.type, origin: "ai" });
  if (!parsed.success) return null;
  return blockProblems(parsed.data).length === 0 ? parsed.data : null;
}

function insertAt(blocks: Block[], block: Block, position: string): Block[] {
  const anchor = position.startsWith("after:") || position.startsWith("before:") ? position.slice(position.indexOf(":") + 1) : null;
  const index = anchor === null ? -1 : blocks.findIndex((item) => item.id === anchor);
  // A block that went first stays first; an anchor that is gone puts the block last.
  if (position === "start") return [block, ...blocks];
  if (index < 0) return [...blocks, block];
  const at = position.startsWith("after:") ? index + 1 : index;
  return [...blocks.slice(0, at), block, ...blocks.slice(at)];
}

function applyProfile(profile: Profile, changes: ProfileChanges): Profile | null {
  if (!profileChangesSchema.safeParse(changes).success) return null;
  const { avatarAlt, ...texts } = changes;
  const next: Profile = { ...profile, ...texts };
  if (avatarAlt !== undefined) next.avatar = { ...profile.avatar, alt: avatarAlt };
  // Which texts now come from an assistant: the page's AI disclosure reads them (ADR 0065).
  const written = AI_PROFILE_FIELDS.filter((field: AiProfileField) => texts[field] !== undefined);
  if (written.length > 0) next.aiFields = [...new Set([...(profile.aiFields ?? []), ...written])];
  return next;
}

function applyTheme(theme: CreatorThemeConfig, op: Extract<McpOp, { op: "theme" }>): CreatorThemeConfig | null {
  if (op.template !== undefined && !isTemplate(op.template)) return null;
  if (op.accent && !HEX.test(op.accent)) return null;
  // A new look starts from the template, as the Design screen's choice does; the canvas desktop is a setting and stays.
  const kept = theme.desktop ? { desktop: theme.desktop } : {};
  const next: CreatorThemeConfig = op.template !== undefined ? { template: op.template, ...kept } : { ...theme };
  if (op.accent === null) {
    delete next.accent;
    delete next.neutral;
    delete next.tint;
  } else if (op.accent) {
    next.accent = op.accent.toUpperCase();
  }
  return next;
}

/** One change applied to the page, or null when it no longer fits. */
export function applyOp(parts: PageParts, op: McpOp): PageParts | null {
  switch (op.op) {
    case "add": {
      if (parts.blocks.some((block) => block.id === op.block.id)) return null;
      if (blockProblems(op.block).length > 0) return null;
      return { ...parts, blocks: insertAt(parts.blocks, op.block, op.position) };
    }
    case "update": {
      const index = parts.blocks.findIndex((block) => block.id === op.id);
      const block = parts.blocks[index];
      if (!block) return null;
      const merged = mergeBlock(block, op.changes);
      if (!merged) return null;
      return { ...parts, blocks: parts.blocks.map((item, at) => (at === index ? merged : item)) };
    }
    case "remove": {
      if (!parts.blocks.some((block) => block.id === op.id)) return null;
      return { ...parts, blocks: parts.blocks.filter((block) => block.id !== op.id) };
    }
    case "order": {
      // Blocks named take that order; blocks the creator added since keep theirs, after them.
      const byId = new Map(parts.blocks.map((block) => [block.id, block]));
      const named = [...new Set(op.ids)].flatMap((id) => {
        const block = byId.get(id);
        return block ? [block] : [];
      });
      if (named.length === 0) return null;
      const listed = new Set(named.map((block) => block.id));
      return { ...parts, blocks: [...named, ...parts.blocks.filter((block) => !listed.has(block.id))] };
    }
    case "profile": {
      const profile = applyProfile(parts.profile, op.changes);
      return profile ? { ...parts, profile } : null;
    }
    case "theme": {
      const theme = applyTheme(parts.theme, op);
      return theme ? { ...parts, theme } : null;
    }
  }
}

/** The page rules (one contact block, at most 24 projects, project addresses once). */
const pageFits = (parts: PageParts) => validatePage({ page: { profile: parts.profile, blocks: parts.blocks } }, { real: false }).length === 0;

/**
 * The changes applied one after another, each to the page the ones before left. A change that does not fit, or would
 * break the page rules, is left out (`applied[i]` false) and the next one goes on from the page before it.
 */
export function applyOps(parts: PageParts, ops: readonly McpOp[]): { parts: PageParts; applied: boolean[] } {
  let current = parts;
  const applied = ops.map((op) => {
    const next = applyOp(current, op);
    if (!next || !pageFits(next)) return false;
    current = next;
    return true;
  });
  return { parts: current, applied };
}

/**
 * The suggestion's list with one more change, kept short: a change to a block the suggestion adds goes into that
 * block, removing it drops the addition, changes to one block or to the profile merge, a new order or look replaces
 * the last. The caller checked the change against the page the list makes.
 */
export function foldOp(ops: readonly McpOp[], op: McpOp): McpOp[] {
  const added = (id: string) => ops.findIndex((item) => item.op === "add" && item.block.id === id);
  switch (op.op) {
    case "update": {
      const index = added(op.id);
      const addition = ops[index];
      if (addition?.op === "add") {
        const block = mergeBlock(addition.block, op.changes) ?? addition.block;
        return ops.map((item, at) => (at === index ? { ...addition, block } : item));
      }
      const earlier = ops.findIndex((item) => item.op === "update" && item.id === op.id);
      const before = ops[earlier];
      if (before?.op === "update") return ops.map((item, at) => (at === earlier ? { ...before, changes: { ...before.changes, ...op.changes } } : item));
      return [...ops, op];
    }
    case "remove": {
      const without = ops.filter((item) => !(item.op === "update" && item.id === op.id));
      if (added(op.id) >= 0) return without.filter((item) => !(item.op === "add" && item.block.id === op.id));
      return without.some((item) => item.op === "remove" && item.id === op.id) ? without : [...without, op];
    }
    case "order":
      return [...ops.filter((item) => item.op !== "order"), op];
    case "profile": {
      const index = ops.findIndex((item) => item.op === "profile");
      const before = ops[index];
      if (before?.op === "profile") return ops.map((item, at) => (at === index ? { op: "profile", changes: { ...before.changes, ...op.changes } } : item));
      return [...ops, op];
    }
    case "theme": {
      const index = ops.findIndex((item) => item.op === "theme");
      const before = ops[index];
      if (before?.op !== "theme") return [...ops, op];
      // A new template starts over (its own colours); an accent alone keeps the template suggested before.
      const merged: McpOp = op.template !== undefined ? op : { ...before, ...(op.accent !== undefined ? { accent: op.accent } : {}) };
      return ops.map((item, at) => (at === index ? merged : item));
    }
    case "add":
      return [...ops, op];
  }
}

/** The block a change is about (on the page before it, or the one it adds), for the review's list. */
export function opBlock(op: McpOp, blocks: readonly Block[]): Block | undefined {
  if (op.op === "add") return op.block;
  if (op.op === "update" || op.op === "remove") return blocks.find((block) => block.id === op.id);
  return undefined;
}
