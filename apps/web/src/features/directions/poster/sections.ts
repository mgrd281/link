import type { Block, BlockOf } from "@linkyo/blocks";
import { selfTitle } from "@linkyo/blocks/project";
import { hasImage } from "@linkyo/blocks/rules";

/**
 * Poster pages are read as titled sections. Creators never build containers: a "header" block
 * starts a section, a titled list block (events, shorts, gallery, the portfolio sections) starts one
 * with its own title, consecutive videos become a swipeable row, consecutive products a two-up grid,
 * consecutive apps one list and consecutive projects one run of work.
 */
export type RowBlock = BlockOf<"music"> | BlockOf<"card"> | BlockOf<"link">;

export type PosterItem =
  | { kind: "block"; block: Block }
  | { kind: "videos"; blocks: BlockOf<"video">[] }
  | { kind: "products"; blocks: BlockOf<"product">[] }
  /** Consecutive apps: one card, one app per row, like a store's list. */
  | { kind: "apps"; blocks: BlockOf<"app">[] }
  /** Artwork-beside-title cards. Up to RAIL_THRESHOLD - 1 stack; more become a two-row swipe rail. */
  | { kind: "rows"; blocks: RowBlock[] }
  /** Consecutive projects: one run of work, laid out as a grid, a list or a row. */
  | { kind: "projects"; blocks: BlockOf<"project">[] };

/** From this many consecutive media rows on, a section becomes a two-row horizontal rail. */
export const RAIL_THRESHOLD = 4;

/**
 * Blocks shown as a media row: non-featured releases and cards, and links that carry an image. A link
 * with a code stays a button, whose code needs the room under it (a row in a rail has none; ADR 0094).
 */
export function isRowBlock(block: Block): block is RowBlock {
  if (block.type === "music" || block.type === "card") return !block.highlight;
  return block.type === "link" && block.thumbnail !== undefined && block.code === undefined;
}

export interface PosterSection {
  /** Stable key: the id of the block that opened the section ("top" before the first title). */
  id: string;
  title: string | null;
  items: PosterItem[];
  /**
   * On the wide canvas: "wide" sections put their content on the whole width, "text" sections keep
   * the reading column beside their title. Templates with the narrow column ignore it.
   */
  span: "wide" | "text";
  /**
   * The section's one action (ADR 0094, audit item 25), from the header block that opened it: a way to see more
   * where the section ends ("All products"). Sections a titled block opens have none.
   */
  action?: SectionAction | undefined;
}

/** A section's action as its header block holds it: the words on its button and where it leads. */
export type SectionAction = NonNullable<BlockOf<"header">["action"]>;

/** An action to draw: both its words and its address are there (a draft in the editor may hold one alone). */
export const drawnAction = (action: SectionAction | undefined): SectionAction | undefined =>
  action && action.label.trim() !== "" && action.url.trim() !== "" ? action : undefined;

// Which block brings a title for its own section is one rule, shared with the suggested order
// (`suggestBlockOrder`), so the two can never read a page differently.
export { selfTitle };

/**
 * Blocks whose content takes the whole width of the wide canvas: the work, pictures in a grid, the
 * about section with a portrait or facts to stand beside its words, quotes, clients and the contact
 * band. Everything else, an about of words alone included (P-09), is read in the column beside its
 * title, so the section still spans the canvas.
 */
const WIDE_BLOCKS: ReadonlySet<Block["type"]> = new Set<Block["type"]>(["gallery", "quotes", "brands", "contact"]);

/** An about section draws a grid of its own on the canvas only with a portrait or facts beside its words. */
export const aboutSpansCanvas = (block: BlockOf<"about">): boolean => hasImage(block.portrait) || (block.facts?.length ?? 0) > 0;

const wideBlock = (block: Block): boolean => WIDE_BLOCKS.has(block.type) || (block.type === "about" && aboutSpansCanvas(block));

const itemSpan = (item: PosterItem): PosterSection["span"] => (item.kind === "projects" || (item.kind === "block" && wideBlock(item.block)) ? "wide" : "text");

export function groupSections(blocks: readonly Block[], featured?: string): PosterSection[] {
  const sections: PosterSection[] = [{ id: "top", title: null, items: [], span: "text" }];
  // The contact band stands alone: whatever follows it starts a new run of its own.
  let closed = false;
  for (const block of blocks) {
    if (block.type === "socials") continue; // rendered in the hero
    if (block.type === "header") {
      const action = drawnAction(block.action);
      sections.push({ id: block.id, title: block.title, items: [], span: "text", ...(action ? { action } : {}) });
      closed = false;
      continue;
    }
    const ownTitle = selfTitle(block);
    if (ownTitle) {
      sections.push({ id: block.id, title: ownTitle, items: [{ kind: "block", block }], span: "text" });
      closed = false;
      continue;
    }
    // The contact band runs across the canvas under its own line: always a section of its own,
    // never an item under the title before it.
    if (block.type === "contact") {
      sections.push({ id: block.id, title: null, items: [{ kind: "block", block }], span: "text" });
      closed = true;
      continue;
    }
    if (closed) {
      sections.push({ id: `after-${block.id}`, title: null, items: [], span: "text" });
      closed = false;
    }
    const current = sections.at(-1);
    if (!current) continue;
    const last = current.items.at(-1);
    if (block.type === "video") {
      if (last?.kind === "videos") last.blocks.push(block);
      else current.items.push({ kind: "videos", blocks: [block] });
    } else if (block.type === "product") {
      if (last?.kind === "products") last.blocks.push(block);
      else current.items.push({ kind: "products", blocks: [block] });
    } else if (block.type === "app" && block.id !== featured) {
      if (last?.kind === "apps") last.blocks.push(block);
      else current.items.push({ kind: "apps", blocks: [block] });
    } else if (block.type === "project") {
      if (last?.kind === "projects") last.blocks.push(block);
      else current.items.push({ kind: "projects", blocks: [block] });
    } else if (isRowBlock(block)) {
      if (last?.kind === "rows") last.blocks.push(block);
      else current.items.push({ kind: "rows", blocks: [block] });
    } else {
      current.items.push({ kind: "block", block });
    }
  }
  // An empty titled section still renders its title (the creator just added it); an empty top does not.
  return sections
    .filter((section) => section.items.length > 0 || section.title !== null)
    .map((section) => (section.items.some((item) => itemSpan(item) === "wide") ? { ...section, span: "wide" } : section));
}

/**
 * An address as a destination: the host without "www.", the path without a closing slash, and the query (it can
 * name a variant); the scheme and the fragment do not change where a visitor lands. Not an address: as written.
 */
function destination(url: string): string {
  try {
    const parsed = new URL(url.trim());
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
  } catch {
    return url.trim();
  }
}

/**
 * What a highlighted card sells (ADR 0094, audit item 8): the first product on the page that leads where the card
 * leads. The card ends in the way to it with the product's own title and price ("Shop the Rain Jacket · €139"), so
 * a price is never typed twice, and the product is not drawn again as a tile: one way to it, not two. A product is
 * sold by one card at most (the first); a card in a row of cards (not highlighted) sells nothing. Keyed by card id.
 */
export function cardSales(blocks: readonly Block[]): Map<string, BlockOf<"product">> {
  const products = blocks.filter((block): block is BlockOf<"product"> => block.type === "product");
  const sales = new Map<string, BlockOf<"product">>();
  if (products.length === 0) return sales;
  const taken = new Set<string>();
  for (const block of blocks) {
    if (block.type !== "card" || !block.highlight) continue;
    const product = products.find((candidate) => !taken.has(candidate.id) && destination(candidate.url) === destination(block.url));
    if (!product) continue;
    sales.set(block.id, product);
    taken.add(product.id);
  }
  return sales;
}

/** The blocks a page draws on their own: every block but the products its cards sell (`cardSales`). */
export function unsold(blocks: readonly Block[], sales: ReadonlyMap<string, BlockOf<"product">>): readonly Block[] {
  if (sales.size === 0) return blocks;
  const sold = new Set([...sales.values()].map((product) => product.id));
  return blocks.filter((block) => !sold.has(block.id));
}

/** Where a link leads, shown under its title so visitors know before they tap. */
export function linkDestination(url: string): string {
  // The address only: a mailto query (`?subject=…`) is part of the link, not of what visitors read.
  const scheme = ["mailto:", "tel:"].find((prefix) => url.startsWith(prefix));
  if (scheme) {
    const raw = url.slice(scheme.length).split("?")[0] ?? "";
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * The one app on a page that shows the official store badges (Apple allows one App Store badge per
 * layout): the first highlighted app, or the only app on the page. Web-only apps have no badges.
 */
export function featuredApp(blocks: readonly Block[]): string | undefined {
  const apps = blocks.filter((block): block is BlockOf<"app"> => block.type === "app" && block.stores.some((store) => store.store !== "web"));
  return (apps.find((app) => app.highlight) ?? (apps.length === 1 ? apps[0] : undefined))?.id;
}

/** A text's paragraphs: split at blank lines; a single line break stays a line break inside its paragraph. */
export const paragraphs = (text: string): string[] =>
  text
    .split(/\n\s*\n/u)
    .map((part) => part.trim())
    .filter(Boolean);
