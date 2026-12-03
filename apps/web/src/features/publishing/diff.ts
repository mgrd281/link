import type { Block, Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

import type { Release } from "@/features/account/types";
import { canonical } from "@/lib/canonical-json";

import { LIVE_BLOCK_FIELDS, LIVE_PROFILE_KEYS, releaseCopy, SERVER_PROFILE_KEYS, shownPage } from "./release";

/*
 * What the publish sheet lists (ADR 0098). Loaded only with the sheet (publish-sheet.tsx), never by the shell.
 * Type-only imports from @linkyo/blocks and @linkyo/tokens, and no zod.
 */

/** What a publish changes for visitors, in the parts the sheet lists. */
export interface ReleaseDiff {
  /** Blocks visitors will see for the first time (a new block that is switched off is not one). */
  added: number;
  /** Blocks visitors will no longer see (one they do not see now, switched off, is not one). */
  removed: number;
  /** Blocks on both sides whose content differs, where visitors see at least one side (an unhide counts). */
  changed: number;
  /** The blocks visitors see on both sides are in another order. */
  moved: boolean;
  /** Name, photo, bio and the rest of the profile (the live settings and server keys aside). */
  profile: boolean;
  /** Template, colours, fonts. */
  theme: boolean;
}

const LIVE_PROFILE: readonly string[] = [...LIVE_PROFILE_KEYS, ...SERVER_PROFILE_KEYS];

const without = (value: object, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

/** A block's content without its live status (the fields visitors always get from the working copy). */
const blockKey = (block: Block): string =>
  canonical(without(block, Object.hasOwn(LIVE_BLOCK_FIELDS, block.type) ? LIVE_BLOCK_FIELDS[block.type as keyof typeof LIVE_BLOCK_FIELDS] : []));

/** The blocks by id, the first of each id (as shown_page matches them); blocks without an id are left out. */
const byId = (page: Page): Map<string, Block> => {
  const blocks = new Map<string, Block>();
  for (const block of page.blocks) if (block.id && !blocks.has(block.id)) blocks.set(block.id, block);
  return blocks;
};

/** Switched off: only an explicit false (stored JSON may lack `visible`, whose default is true), as release.ts reads it. */
const isOff = (block: { visible?: unknown }): boolean => block.visible === false;
/** Visitors see the block (public_page drops one that is switched off). */
const shows = (block: Block | undefined): block is Block => block !== undefined && !isOff(block);

/**
 * What a publish changes for visitors: shownPage(page, release) (now) against releaseCopy(page) (after), both without
 * live fields, by block id. Blocks switched off count only where visitors see the other side: a new block that is off
 * is not "added", a removed one that was hidden is not "removed", and an edit of a block hidden on both sides is
 * nothing (hasUnpublished agrees). A block counts as changed when its canonical JSON differs; moved when the blocks
 * visitors see on both sides are in another order. A working copy that differs only by a hide (already applied)
 * diffs to zero.
 */
export function releaseDiff(release: Release, page: Page, theme: CreatorThemeConfig): ReleaseDiff {
  const now = shownPage(page, release);
  const after = releaseCopy(page);
  const before = byId(now);
  const next = byId(after);
  let added = 0;
  let changed = 0;
  for (const [id, block] of next) {
    const old = before.get(id);
    if (!old) added += Number(shows(block));
    else if ((shows(old) || shows(block)) && blockKey(old) !== blockKey(block)) changed += 1;
  }
  const removed = [...before].filter(([id, block]) => !next.has(id) && shows(block)).length;
  const order = (blocks: Map<string, Block>, other: Map<string, Block>) =>
    JSON.stringify([...blocks].filter(([id, block]) => shows(block) && shows(other.get(id))).map(([id]) => id));
  return {
    added,
    removed,
    changed,
    moved: order(before, next) !== order(next, before),
    profile: canonical(without(now.profile, LIVE_PROFILE)) !== canonical(without(after.profile, LIVE_PROFILE)),
    theme: canonical(release.theme) !== canonical(theme),
  };
}

/** How many things the sheet lists: each block counted, and the order, profile and design once each. 0 = nothing to publish. */
export function diffCount(diff: ReleaseDiff): number {
  return diff.added + diff.removed + diff.changed + Number(diff.moved) + Number(diff.profile) + Number(diff.theme);
}
