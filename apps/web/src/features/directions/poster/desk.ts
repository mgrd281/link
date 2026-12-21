import type { Block, BlockOf } from "@linkyo/blocks";
import { HERO_LINKS } from "@linkyo/blocks/rules";
import type { DrawnLayout, HeroStyle } from "@linkyo/tokens/creator";

import { aboutSpansCanvas, type PosterItem, type PosterSection } from "./sections";

/**
 * The canvas desktop layout (ADR 0093): from layout.work, a page that asks for it (`layout.desktop`
 * "canvas") takes the portfolio's division of the wide canvas. Its profile's words stand in the first
 * five of twelve columns beside a large photo, with the page's opening links under them; every section
 * then runs across the canvas under its title, its media in grids a mouse can see whole. Only the column
 * canvas with a hero this layout is tuned for (portrait, mono, duotone) and no signposts draws it; every
 * other page reads it as the column. Below layout.work nothing changes. Class names here stay whole
 * literals for the Tailwind scanner.
 */
const CANVAS_HEROES: ReadonlySet<HeroStyle> = new Set<HeroStyle>(["portrait", "mono", "duotone"]);

export const canvasDesktop = (layout: DrawnLayout): boolean =>
  layout.desktop === "canvas" && layout.canvas === "column" && layout.headings !== "signpost" && CANVAS_HEROES.has(layout.hero);

/**
 * A hero that opens with the page's actions (ADR 0094, audit item 1): the portrait, mono and duotone heroes (the
 * canvas's own) set the page's opening links (`profileLinks`) and its contact action under the profile's words, so
 * that on a phone the first view holds something to tap: the name, the role, the line about the work, the actions,
 * then the profiles and the numbers, under a photo never taller than the screen allows. Every other hero keeps its
 * own order. The renderer also needs a photo (without one the hero is the monogram).
 */
export const opensWithActions = (layout: DrawnLayout): boolean => layout.headings !== "signpost" && CANVAS_HEROES.has(layout.hero);

/** At most this many links stand under the profile's words (one rule with the derived booking action, ADR 0110 §7). */
export { HERO_LINKS };

/**
 * The links that open the page (its untitled first section) when they are plain links only, one to
 * `HERO_LINKS` of them: on a hero that opens with actions (`opensWithActions`) they stand under the profile's
 * words (beside the photo on a canvas page), so the page's primary action is in the first view. Anything else
 * stays with the sections.
 */
export function profileLinks(sections: readonly PosterSection[]): PosterSection | undefined {
  const first = sections[0];
  if (first?.id !== "top" || first.title !== null) return undefined;
  if (first.items.length < 1 || first.items.length > HERO_LINKS) return undefined;
  return first.items.every((item) => item.kind === "block" && item.block.type === "link") ? first : undefined;
}

/** Blocks a canvas page lets run across the canvas, beyond the wide canvas's own (`groupSections`' span). */
const CANVAS_MEDIA: ReadonlySet<Block["type"]> = new Set<Block["type"]>(["card", "shorts", "gallery", "brands", "quotes", "contact", "booking"]);

/** A moving picture: an image block that carries a clip (ADR 0024). On a canvas page it may lead a feature (`deskRuns`). */
export const isFilm = (item: PosterItem | undefined): boolean => item?.kind === "block" && item.block.type === "image" && item.block.motion !== undefined;

/**
 * Media: what takes the canvas's width on a canvas page. A run of one video or product is drawn alone
 * (a player, a row), so it keeps the reading column. So do projects: their grid is drawn for the
 * creator column (ProjectsGroup reads the template's canvas), so it stays one at the reading start.
 * A moving picture is a picture of the column; with words or links after it, it leads a feature (`deskRuns`).
 */
export const isCanvasMedia = (item: PosterItem): boolean => {
  if (item.kind === "videos" || item.kind === "products") return item.blocks.length > 1;
  if (item.kind !== "block") return false;
  return CANVAS_MEDIA.has(item.block.type) || (item.block.type === "about" && aboutSpansCanvas(item.block));
};

/**
 * A section's items on a canvas page, in runs: media each on their own, and consecutive items of the creator column
 * together, so they share one column (and its rhythm) under the canvas's media. A moving picture with items of the
 * column after it leads a feature: its `lead` items (the film, and the text right after it, its line) stand in the
 * canvas's first five columns, the column's items that follow (up to the next media or film) beside them in the other
 * seven, as a price list beside its film. A film with nothing after it stays in the column. Phones and tablets keep
 * one column in the same order.
 */
export interface DeskRun {
  column: boolean;
  items: PosterItem[];
  /** A feature: how many of its items lead (the film, and its line). */
  lead?: number;
}

export function deskRuns(items: readonly PosterItem[], inColumn: (item: PosterItem) => boolean): DeskRun[] {
  const runs: DeskRun[] = [];
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (!item) continue;
    if (isFilm(item)) {
      const line = items[index + 1];
      const lead = line?.kind === "block" && line.block.type === "text" && inColumn(line) ? 2 : 1;
      let end = index + lead;
      for (let next = items[end]; next && inColumn(next) && !isFilm(next); next = items[end]) end++;
      if (end > index + lead) {
        runs.push({ column: false, items: items.slice(index, end), lead });
        index = end - 1;
        continue;
      }
    }
    const column = inColumn(item);
    const last = runs.at(-1);
    if (column && last?.column) last.items.push(item);
    else runs.push({ column, items: [item] });
  }
  return runs;
}

/** Whether a section holds a feature (`deskRuns`), its items read as a section across the canvas would read them. */
const leadsFeature = (section: PosterSection): boolean => deskRuns(section.items, (item) => !isCanvasMedia(item)).some((run) => run.lead !== undefined);

/**
 * A section on a canvas page: across the canvas when it holds media or a feature (its words, links and text then keep
 * the creator column, at the reading start), else its title in the first four columns and its content in the reading
 * column beside it, as on the wide canvas.
 */
export const deskSpan = (section: PosterSection): PosterSection["span"] => (section.items.some(isCanvasMedia) || leadsFeature(section) ? "wide" : section.span);

/** At least this many links in a row make a list that takes the canvas in two columns (`linkList`). */
export const LIST_LINKS = 4;

/**
 * A long list of links among the items a canvas page keeps in its creator column (a price list under a row of
 * clips): the first run of `LIST_LINKS` or more plain links in a row, with what stands before and after it. Beside
 * the canvas's media such a list stands in two columns across it, where the column would leave its far half empty.
 */
export function linkList(items: readonly PosterItem[]): { before: PosterItem[]; links: PosterItem[]; after: PosterItem[] } | undefined {
  const isLink = (item: PosterItem | undefined) => item?.kind === "block" && item.block.type === "link";
  for (let start = 0; start < items.length; start++) {
    if (!isLink(items[start])) continue;
    let end = start;
    while (isLink(items[end])) end++;
    if (end - start >= LIST_LINKS) return { before: items.slice(0, start), links: items.slice(start, end), after: items.slice(end) };
    start = end;
  }
  return undefined;
}

/** How a gallery stands on a canvas page: a grid (optionally a bento, its first picture leading), or the rail. */
export type GalleryPlan = { kind: "grid"; columns: 2 | 3 | 4; lead: boolean } | { kind: "rail" };

/** How a run of videos stands on a canvas page: a feature (the first leads, the rest in a row of `columns`), an even row, or the rail. */
export type VideoPlan = { kind: "feature" | "grid"; columns: 2 | 3 | 4 } | { kind: "rail" };

/**
 * A gallery on a canvas page: a mouse cannot swipe, so pictures that fit stand in a grid across the
 * canvas. Five or nine make a bento (the first spans two columns and two rows of four); counts no grid
 * takes evenly stay a rail with buttons.
 */
export function galleryDesk(count: number): GalleryPlan {
  if (count >= 2 && count <= 4) return { kind: "grid", columns: count as 2 | 3 | 4, lead: false };
  if (count === 5 || count === 9) return { kind: "grid", columns: 4, lead: true };
  if (count === 6) return { kind: "grid", columns: 3, lead: false };
  if (count === 8 || count === 12) return { kind: "grid", columns: 4, lead: false };
  return { kind: "rail" };
}

/** An even row for `count` cards: as many columns as fit evenly, four at most. */
function evenColumns(count: number): 2 | 3 | 4 | undefined {
  if (count === 2 || count === 3 || count === 4) return count;
  if (count === 6) return 3;
  if (count === 8) return 4;
  return undefined;
}

/**
 * Videos on a canvas page. A highlighted first video is a feature: the player in eight columns with its
 * title beside it, the others in an even row under it. Without one, an even row. Counts no row takes
 * evenly stay a rail with buttons.
 */
export function videoDesk(count: number, lead: boolean): VideoPlan {
  // Two videos stand side by side, highlighted or not: a feature of one beside one would be a lone tile.
  if (lead && count === 2) return { kind: "grid", columns: 2 };
  const columns = evenColumns(lead ? count - 1 : count);
  if (columns === undefined) return { kind: "rail" };
  return { kind: lead ? "feature" : "grid", columns };
}

/** Products on a canvas page: four to a row; three or six in threes, two side by side. */
export const productColumns = (count: number): 2 | 3 | 4 => (count === 2 ? 2 : count === 3 || count === 6 ? 3 : 4);

/** Shorts that one row of the canvas shows whole (a longer row pages with buttons). */
export const SHORTS_ROW = 6;

/** Brand tiles on a canvas page: wide tiles (with a role) four to a row, small ones six. */
export const brandColumns = (block: BlockOf<"brands">): 4 | 6 => (block.columns === 2 ? 4 : 6);

export const DESK_COLUMNS = { 2: "@work:grid-cols-2", 3: "@work:grid-cols-3", 4: "@work:grid-cols-4", 6: "@work:grid-cols-6" } as const;
