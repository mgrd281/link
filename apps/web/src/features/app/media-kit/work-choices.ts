import type { MediaKitWork, Page } from "@linkyo/blocks";
import { kitWork, type KitWorkItem } from "@linkyo/blocks/media-kit";
import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";

/*
 * The kit's selected work, as the editor offers and orders it (ADR 0095). The kit refers to the page's own
 * blocks and copies nothing; which of them can stand as a tile is the renderer's own rule (`kitWork`): a video, an
 * item of a shorts block, a project that leads somewhere, a card with a picture, each shown and with a title and a
 * picture. The editor asks that same rule, so it never offers a tile the kit would leave out.
 */

type KitPage = Pick<Page, "profile" | "blocks">;

/** A tile the creator can choose: the reference the kit stores, and the tile it makes. */
export interface WorkChoice {
  ref: MediaKitWork;
  item: KitWorkItem;
}

/** The key a reference and its tile share (`KitWorkItem.key`): the block id, and a shorts item's address after it. */
export const workRefKey = (ref: MediaKitWork): string => (ref.item === undefined ? ref.block : `${ref.block} ${ref.item}`);

/** The reference a tile was made from. */
const refOf = (item: KitWorkItem): MediaKitWork => (item.key === item.blockId ? { block: item.blockId } : { block: item.blockId, item: item.key.slice(item.blockId.length + 1) });

/** Every reference the page could make: each video, project and card, and each web address of a shorts block. */
function everyRef(page: KitPage): MediaKitWork[] {
  return page.blocks.flatMap((block): MediaKitWork[] => {
    switch (block.type) {
      case "video":
      case "project":
      case "card":
        return [{ block: block.id }];
      case "shorts":
        // The kit stores a short by its address, and only a web address (the schema's `item`).
        return block.items.filter((item) => /^https?:\/\//i.test(item.url) && item.url.length <= MEDIA_KIT_LIMITS.url).map((item) => ({ block: block.id, item: item.url }));
      default:
        return [];
    }
  });
}

/** The page with a kit that names these references, so `kitWork` resolves them. */
const withWork = (page: KitPage, work: MediaKitWork[]): KitPage => ({ ...page, profile: { ...page.profile, mediaKit: { ...page.profile.mediaKit, work } } });

/** Every tile the page offers, in page order: what "Choose from my page" lists. */
export function workChoices(page: KitPage, now: Date = new Date()): WorkChoice[] {
  return kitWork(withWork(page, everyRef(page)), { base: "", now }).map((item) => ({ ref: refOf(item), item }));
}

/** The tiles the kit shows now, in its order (the references that no longer make one are left out). */
export function chosenWork(page: KitPage, now: Date = new Date()): WorkChoice[] {
  return kitWork(page, { base: "", now }).map((item) => ({ ref: refOf(item), item }));
}

/**
 * The chosen references after a tap on one: chosen, it leaves the list; not chosen, it joins at the end (the order
 * the creator chose them in), unless the list is full (`MEDIA_KIT_LIMITS.work`).
 */
export function toggleWork(chosen: readonly MediaKitWork[], ref: MediaKitWork): MediaKitWork[] {
  const key = workRefKey(ref);
  if (chosen.some((candidate) => workRefKey(candidate) === key)) return chosen.filter((candidate) => workRefKey(candidate) !== key);
  return chosen.length >= MEDIA_KIT_LIMITS.work ? [...chosen] : [...chosen, ref];
}

/**
 * What "Choose from my page" saves: the ticked references in the order they were ticked, then the stored ones the
 * sheet could not offer (a block switched off or out of its schedule for now: they come back with their block, as
 * when a tile is moved), eight at most, the ticked ones first. A reference whose block is gone is dropped.
 */
export function savedWork(page: KitPage, chosen: readonly MediaKitWork[], now: Date = new Date()): MediaKitWork[] {
  const offered = new Set(workChoices(page, now).map((choice) => workRefKey(choice.ref)));
  const ids = new Set(page.blocks.map((block) => block.id));
  const resting = (page.profile.mediaKit?.work ?? []).filter((ref) => !offered.has(workRefKey(ref)) && ids.has(ref.block));
  return [...chosen, ...resting].slice(0, MEDIA_KIT_LIMITS.work);
}

/**
 * The kit's stored references with one tile moved by one place among the tiles shown. References that make no tile
 * now (a block switched off or out of its schedule) keep their places: they come back with their block.
 */
export function moveWork(stored: readonly MediaKitWork[], shown: readonly WorkChoice[], index: number, delta: -1 | 1): MediaKitWork[] {
  const from = shown[index];
  const to = shown[index + delta];
  if (!from || !to) return [...stored];
  const a = stored.findIndex((ref) => workRefKey(ref) === from.item.key);
  const b = stored.findIndex((ref) => workRefKey(ref) === to.item.key);
  if (a < 0 || b < 0) return [...stored];
  return stored.map((ref, index) => (index === a ? (stored[b] ?? ref) : index === b ? (stored[a] ?? ref) : ref));
}
