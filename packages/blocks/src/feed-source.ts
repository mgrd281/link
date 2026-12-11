import type { Block, BlockOf } from "./schema";

/**
 * An events item's `source` (ADR 0104): where a synced show came from, set only by the merge in ./event-feeds, and the
 * render-only `offsale` mark. What drawing code needs of it without the merge: whether a row promises tickets, and a
 * stored block without the `source` a stored page must never carry. The Poster and the screens that strip a stored
 * page (the team's previews, the AI review's phone) import this, never the merge, so their chunks stay without it (ADR 0104, follow-up "An offsale state").
 *
 * Nothing here is imported at runtime (the schema types are type-only). It is published as the subpath
 * `@linkyo/blocks/feed-source` and re-exported by `@linkyo/blocks/event-feeds`, never from the package's index.
 */

type Show = BlockOf<"events">["items"][number];

/**
 * `source` as only a merge sets it: where a synced show came from, and `offsale` when the provider listed it as not on
 * sale. A type only: eventItemSchema has no `offsale`, so parsing a stored page drops it with the rest of a stored
 * `source` (withoutStoredSources), and the mark exists only on a page merged at render.
 */
export type MergedSource = NonNullable<Show["source"]> & { offsale?: true | undefined };

/**
 * Whether a row promises tickets: false for a show its owner marked sold out and for a synced show the provider
 * listed as not on sale (`source.offsale`, set only by the merge), true otherwise. Every look that draws a ticket
 * symbol or the word "Tickets" on a row asks this (ADR 0104, follow-up "An offsale state").
 */
export function promisesTickets(item: { status: Show["status"]; source?: MergedSource | undefined }): boolean {
  return item.status !== "soldout" && item.source?.offsale !== true;
}

/** A stored events block's items without `source` (only a merge may set it). Other blocks are returned as they are. */
export function withoutStoredSources(block: Block): Block {
  if (block.type !== "events" || block.items.every((item) => item.source === undefined)) return block;
  return { ...block, items: block.items.map(({ source: _source, ...item }) => item) };
}
