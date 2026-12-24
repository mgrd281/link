import type { Block } from "@linkyo/blocks";

/**
 * Tour dates (ADR 0104, spec §3.3): what a pasted Ticketmaster artist link tells the events form's panel. The Add sheet
 * attaches it to the block it opens (`ticketDoor`) when the paste held exactly one artist link; the panel then offers to
 * connect that artist, the search filled in with the link. Kept beside the block, never in it: the block that is saved
 * carries no hint, and a draft made from it later (a new object) has none either, like `inPage` in `page-rules.ts`.
 */
export interface FeedHint {
  /** The artist's name as the link spells it ("nachtfalter"), or "" when the address holds none. */
  query: string;
  /** The link's numeric artist id. */
  artistId: string;
  /** The pasted link itself (the undated row that holds it is taken over by a successful connect). */
  url: string;
}

const hints = new WeakMap<Block, FeedHint>();

/** Attaches `hint` to `block` (null takes any hint away) and answers the block. */
export function setFeedHint<B extends Block>(block: B, hint: FeedHint | null): B {
  if (hint) hints.set(block, hint);
  else hints.delete(block);
  return block;
}

/** The hint attached to this very block object, if any. */
export const feedHint = (block: Block): FeedHint | undefined => hints.get(block);
