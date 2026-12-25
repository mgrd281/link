import type { BlockOf } from "@linkyo/blocks";
import { hasImage } from "@linkyo/blocks/rules";

import type { MusicLookupResult, MusicSuggestion } from "@/features/music-links/types";

/**
 * The smart music link (ADR 0123): what "Add links" does to the music block in the sheet. One new block, so the sheet
 * gets one change (one undo step), and nothing goes live: it is the sheet's draft, saved like any other edit (and
 * under manual publishing it waits for Publish). Pure, so the rules are tested on their own:
 * - the creator's own links win: a store already listed keeps its link, an address already there is not added twice;
 * - an empty row (the new block's "Spotify, no address yet") makes room for what is added;
 * - at most `MAX_LINKS` links (the block's own limit);
 * - title, artist, kind and release day are filled only where the sheet has none yet (a title still showing the
 *   pasted link's placeholder counts as none); the kind only with the title, so a creator's choice is never undone;
 * - the cover only when the block has none and the creator ticked it.
 */
type Music = BlockOf<"music">;
type Link = Music["links"][number];

export const MAX_LINKS = 10;

export interface Choice {
  /** The suggestions the creator ticked (their addresses). */
  urls: ReadonlySet<string>;
  /** Whether to use the found cover (only offered when the block has none). */
  cover: boolean;
}

export type Filled = "title" | "artist" | "kind" | "releaseDate" | "cover";

export interface Applied {
  block: Music;
  added: MusicSuggestion[];
  filled: Filled[];
  /** Ticked suggestions left out: their store is already listed, or the block is full. */
  skipped: MusicSuggestion[];
}

/** An address compared without its scheme, "www.", a trailing slash or its query's tracking. */
export function sameAddress(a: string, b: string): boolean {
  const key = (value: string) => {
    try {
      const url = new URL(value.trim());
      return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}?${url.searchParams.get("i") ?? url.searchParams.get("v") ?? url.searchParams.get("list") ?? ""}`.toLowerCase();
    } catch {
      return value.trim().toLowerCase();
    }
  };
  return key(a) === key(b);
}

const blank = (link: Link) => link.url.trim() === "";

/** Whether a block's title is still empty for the lookup: nothing typed, or only the placeholder a pasted link left. */
export const emptyTitle = (title: string, placeholder?: string) => title.trim() === "" || title.trim() === placeholder?.trim();

/** What the lookup can fill in this block, before anything is ticked (the sheet says so). */
export function fillable(block: Music, result: MusicLookupResult, placeholder?: string): Filled[] {
  const { release } = result;
  const filled: Filled[] = [];
  const title = emptyTitle(block.title, placeholder);
  if (title && release.title.trim()) filled.push("title");
  if (block.artist.trim() === "" && release.artist.trim()) filled.push("artist");
  if (title && block.kind !== release.kind) filled.push("kind");
  if (!block.releaseDate && release.releaseDate) filled.push("releaseDate");
  if (!hasImage(block.cover) && release.cover) filled.push("cover");
  return filled;
}

/** The suggestions a creator can still add: not already on the block (by store or address). */
export function addable(block: Music, suggestions: readonly MusicSuggestion[]): MusicSuggestion[] {
  const present = block.links.filter((link) => !blank(link));
  return suggestions.filter((suggestion) => !present.some((link) => link.platform === suggestion.platform || sameAddress(link.url, suggestion.url)));
}

export function applyLookup(block: Music, result: MusicLookupResult, choice: Choice, placeholder?: string): Applied {
  const kept = block.links.filter((link) => !blank(link));
  const links: Link[] = [...kept];
  const added: MusicSuggestion[] = [];
  const skipped: MusicSuggestion[] = [];
  for (const suggestion of result.suggestions) {
    if (!choice.urls.has(suggestion.url)) continue;
    const taken = links.some((link) => link.platform === suggestion.platform || sameAddress(link.url, suggestion.url));
    if (taken || links.length >= MAX_LINKS) {
      skipped.push(suggestion);
      continue;
    }
    links.push({ platform: suggestion.platform, url: suggestion.url });
    added.push(suggestion);
  }

  const { release } = result;
  const fill = fillable(block, result, placeholder).filter((field) => field !== "cover" || choice.cover);
  const next: Music = {
    ...block,
    // Nothing added and nothing kept: the empty row stays, a music block needs one.
    links: links.length > 0 ? links : block.links,
    ...(fill.includes("title") ? { title: release.title } : {}),
    ...(fill.includes("artist") ? { artist: release.artist } : {}),
    ...(fill.includes("kind") ? { kind: release.kind } : {}),
    ...(fill.includes("releaseDate") && release.releaseDate ? { releaseDate: release.releaseDate } : {}),
    ...(fill.includes("cover") && release.cover ? { cover: { src: release.cover, alt: "" } } : {}),
  };
  return { block: next, added, filled: fill, skipped };
}
