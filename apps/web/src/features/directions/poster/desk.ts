import type { DrawnLayout, HeroStyle } from "@linkyo/tokens/creator";

import type { PosterSection } from "./sections";

/**
 * The split desktop layout (ADR 0093): from layout.work, a page that asks for it (`layout.desktop`
 * "split") pins its profile in a column beside its sections. Only the column canvas with a hero this
 * layout is tuned for (portrait, mono, duotone) and no signposts draws it; every other page reads it as
 * the column. Below layout.work nothing changes. Class names here stay whole literals for the Tailwind
 * scanner.
 */
const SPLIT_HEROES: ReadonlySet<HeroStyle> = new Set<HeroStyle>(["portrait", "mono", "duotone"]);

export const splitDesktop = (layout: DrawnLayout): boolean =>
  layout.desktop === "split" && layout.canvas === "column" && layout.headings !== "signpost" && SPLIT_HEROES.has(layout.hero);

/** At most this many links stand pinned in the profile column. */
export const PROFILE_LINKS = 3;

/**
 * The links that open the page (its untitled first section) when they are plain links only, one to
 * `PROFILE_LINKS` of them: on a split page they stand under the profile, pinned with it, so the
 * page's primary action never scrolls out of view. Anything else stays with the sections.
 */
export function profileLinks(sections: readonly PosterSection[]): PosterSection | undefined {
  const first = sections[0];
  if (first?.id !== "top" || first.title !== null) return undefined;
  if (first.items.length < 1 || first.items.length > PROFILE_LINKS) return undefined;
  return first.items.every((item) => item.kind === "block" && item.block.type === "link") ? first : undefined;
}

/** How a run of pictures or videos stands on a split page: a grid (optionally with a lead), or the rail. */
export type DeskGrid = { kind: "grid"; columns: 1 | 2 | 3 | 4; lead: boolean } | { kind: "rail" };

/**
 * A gallery on a split page: a mouse cannot swipe, so pictures that fit stand in a grid. Five or nine
 * make a bento (the first spans two columns and two rows of four); counts no grid takes evenly stay a
 * rail with buttons.
 */
export function galleryDesk(count: number): DeskGrid {
  if (count >= 2 && count <= 4) return { kind: "grid", columns: count as 2 | 3 | 4, lead: false };
  if (count === 5 || count === 9) return { kind: "grid", columns: 4, lead: true };
  if (count === 6) return { kind: "grid", columns: 3, lead: false };
  if (count === 8 || count === 12) return { kind: "grid", columns: 4, lead: false };
  return { kind: "rail" };
}

/**
 * Videos on a split page: with a highlighted first video, that one across the column and the others
 * in a row under it; without, an even grid. Counts that do not fit stay a rail with buttons.
 */
export function videoDesk(count: number, lead: boolean): DeskGrid {
  const rest = lead ? count - 1 : count;
  if (lead && rest === 1) return { kind: "grid", columns: 1, lead: true };
  if (rest === 2 || rest === 4) return { kind: "grid", columns: 2, lead };
  if (rest === 3 || rest === 6) return { kind: "grid", columns: 3, lead };
  return { kind: "rail" };
}

export const DESK_COLUMNS = { 1: "@work:grid-cols-1", 2: "@work:grid-cols-2", 3: "@work:grid-cols-3", 4: "@work:grid-cols-4" } as const;
export const DESK_SPAN = { 1: "@work:col-span-1", 2: "@work:col-span-2", 3: "@work:col-span-3", 4: "@work:col-span-4" } as const;
