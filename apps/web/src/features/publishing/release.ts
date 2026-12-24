import type { Block, Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

import type { Release, Site } from "@/features/account/types";
import type { SiteDoc } from "@/features/app/site-context";
import { canonical } from "@/lib/canonical-json";

/*
 * Manual publishing (ADR 0098): what visitors see while it is on. The rules mirror the SQL helpers of
 * supabase/migrations/20261204100000_manual_publishing.sql (release_copy and shown_page), which public_page() serves;
 * mirror.test.ts reads the migration and checks the lists below against its literal arrays.
 *
 * This file is imported by the dashboard's shell, so it stays small: type-only imports from @linkyo/blocks and
 * @linkyo/tokens, and no zod (ADR 0098, budgets).
 */

type Profile = Page["profile"];
type Fields = Record<string, unknown>;

/**
 * D1 (OD-2): accounts that finish the welcome flow start with manual publishing on. False = opt-in for everyone.
 * Typed as a boolean, not as `true`, so the code that reads it stays checked for both answers.
 */
export const MANUAL_FOR_NEW_ACCOUNTS = true as boolean;
/** The profile keys visitors always get from the working copy (mirrors release_copy and shown_page). */
export const LIVE_PROFILE_KEYS = ["visibility", "mediaKit"] as const;
/** Written by the server from profiles (sites_guard); shown_page copies them from the working copy, never content. */
export const SERVER_PROFILE_KEYS = ["username", "verified"] as const;
/**
 * Block fields visitors always get from the working copy, by block type, for blocks published under the same id.
 * live: status only. title, startsAt, channel, url, platform (and playback once twitch-embed adds it, I-10) are content.
 */
export const LIVE_BLOCK_FIELDS = { live: ["isLive", "viewers"] } as const;

/** Every profile key shown_page takes from the working copy (its literal array). */
const WORKING_PROFILE_KEYS: readonly string[] = [...LIVE_PROFILE_KEYS, ...SERVER_PROFILE_KEYS];

/** The fields a block of this type takes from the working copy (none for most types). */
const liveFieldsOf = (type: string): readonly string[] => (Object.hasOwn(LIVE_BLOCK_FIELDS, type) ? LIVE_BLOCK_FIELDS[type as keyof typeof LIVE_BLOCK_FIELDS] : []);

/** A shallow copy of `value` without `keys`. */
const omit = (value: object, keys: readonly string[]): Fields => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

/** Only those of `keys` that `value` has (JSON has no undefined: an undefined property counts as absent). */
const pick = (value: object, keys: readonly string[]): Fields => Object.fromEntries(Object.entries(value).filter(([key, field]) => keys.includes(key) && field !== undefined));

/**
 * Switched off in the editor. Stored JSON may lack `visible` (the schema's default is true), so only an explicit false
 * counts, as shown_page's `->> 'visible' = 'false'`.
 */
const isOff = (block: { visible?: unknown }): boolean => block.visible === false;

/** The working copy's blocks by id, the first of each id (shown_page's `limit 1`); blocks without an id match nothing. */
const blocksById = (page: Page): Map<string, Block> => {
  const byId = new Map<string, Block>();
  for (const block of page.blocks) if (block.id && !byId.has(block.id)) byId.set(block.id, block);
  return byId;
};

/** The page as publishing stores it (release_copy): without the live settings, which visitors always get from the working copy. */
export function releaseCopy(page: Page): Page {
  return { ...page, profile: omit(page.profile, LIVE_PROFILE_KEYS) as Profile };
}

/** A published block as visitors see it: its working block's live status (same type), and hidden when that one is switched off. */
function shownBlock(block: Block, current: Block | undefined): Block {
  if (!current) return block;
  const fields = current.type === block.type ? liveFieldsOf(block.type) : [];
  const shown = fields.length > 0 ? ({ ...omit(block, fields), ...pick(current, fields) } as Block) : block;
  // Hide wins: taking a block off the page never waits for a publish. Showing one the release hides does.
  return isOff(current) ? { ...shown, visible: false } : shown;
}

/**
 * What visitors see (shown_page): the release with the working copy's live settings, server keys and live status,
 * and hide wins (a release block whose working block has visible === false is hidden). `working` when no release.
 */
export function shownPage(working: Page, release: Pick<Release, "page"> | undefined): Page {
  if (!release) return working;
  const published = releaseCopy(release.page);
  const profile: Fields = { ...published.profile };
  const settings = working.profile as Fields;
  for (const key of WORKING_PROFILE_KEYS) if (settings[key] !== undefined) profile[key] = settings[key];
  const current = blocksById(working);
  const blocks = published.blocks.map((block) => shownBlock(block, block.id ? current.get(block.id) : undefined));
  return { ...published, profile: profile as Profile, blocks };
}

/** A canonical key of a page and theme without live settings, server keys and live status (named apart from supabase-store's contentKey). */
export function releaseKey(page: Page, theme: CreatorThemeConfig): string {
  return canonical({
    page: { ...page, profile: omit(page.profile, WORKING_PROFILE_KEYS), blocks: page.blocks.map((block) => omit(block, liveFieldsOf(block.type))) },
    theme,
  });
}

/** Ids of the release's blocks that the working copy switches off, whether or not the release shows them. */
const switchedOff = (page: Page, release: Release["page"]): string[] => {
  const current = blocksById(page);
  return release.blocks
    .filter((block) => {
      const working = block.id ? current.get(block.id) : undefined;
      return working !== undefined && isOff(working);
    })
    .map((block) => block.id);
};

/**
 * The page as visitors could see it: without the blocks switched off (public_page's block_is_public drops them). A
 * block switched off is nothing to publish while it stays off: adding one, changing one or moving one changes nothing
 * visitors see, and switching it on is a change of its own. The publish sheet's diff counts the same way (diff.ts).
 */
const visibleOnly = (page: Page): Page => (page.blocks.some(isOff) ? { ...page, blocks: page.blocks.filter((block) => !isOff(block)) } : page);

// hasUnpublished runs on every snapshot (each save): the working side is kept per page and theme object, the
// release side per release object and the set of blocks the working copy hides (the only thing it takes from it).
const workingKeys = new WeakMap<Page, WeakMap<CreatorThemeConfig, string>>();
const releaseKeys = new WeakMap<Release, { hidden: string; key: string }>();

function workingKey(page: Page, theme: CreatorThemeConfig): string {
  let byTheme = workingKeys.get(page);
  if (!byTheme) workingKeys.set(page, (byTheme = new WeakMap()));
  let key = byTheme.get(theme);
  if (key === undefined) byTheme.set(theme, (key = releaseKey(visibleOnly(page), theme)));
  return key;
}

function shownKey(page: Page, release: Release): string {
  const hidden = JSON.stringify(switchedOff(page, release.page));
  const known = releaseKeys.get(release);
  if (known?.hidden === hidden) return known.key;
  const key = releaseKey(visibleOnly(shownPage(page, release)), release.theme);
  releaseKeys.set(release, { hidden, key });
  return key;
}

/**
 * True while manual publishing is on and publishing would change what visitors see: the working copy against
 * shownPage(site.page, release), both as releaseKey reads them and without the blocks switched off (`visibleOnly`).
 * A working copy that differs only by a hide (already applied), or only in blocks that are switched off (a new one, an
 * edit of one, its place), is not "unpublished". Switching a block on that the release hides is.
 */
export function hasUnpublished(site: Pick<Site, "page" | "theme" | "release">): boolean {
  const release = site.release;
  if (!release) return false;
  return workingKey(site.page, site.theme) !== shownKey(site.page, release);
}

/**
 * Ids of published blocks that the working copy switched off (hide wins): the blocks visitors stop seeing without a
 * publish. A block the release already hides is not listed (switching it off changes nothing visitors see). The
 * refresh key of useHideRefresh.
 */
export function hiddenReleased(site: Pick<Site, "page" | "release">): string[] {
  const release = site.release;
  if (!release) return [];
  const off = new Set(switchedOff(site.page, release.page));
  return release.page.blocks.filter((block) => off.has(block.id) && !isOff(block)).map((block) => block.id);
}

/**
 * The working document a discard writes: what visitors see now (shownPage of the current doc, so the live settings,
 * the live status and the hides stay), with release.theme and sizes {}. `current` itself without a release.
 */
export function discardDoc(site: Pick<Site, "release">, current: SiteDoc): SiteDoc {
  const release = site.release;
  if (!release) return current;
  const shown = shownPage({ profile: current.profile, blocks: current.blocks }, release);
  return { profile: shown.profile, blocks: shown.blocks, sizes: {}, theme: release.theme };
}

/** The two documents hold the same page and theme, whatever the key order (`sizes` aside): a discard to it changes nothing. */
export function sameContent(a: SiteDoc, b: SiteDoc): boolean {
  return canonical({ profile: a.profile, blocks: a.blocks, theme: a.theme }) === canonical({ profile: b.profile, blocks: b.blocks, theme: b.theme });
}
