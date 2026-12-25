import type { BlockOf } from "@linkyo/blocks";
import { NO_IMAGE } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import type { MusicLookupResult } from "@/features/music-links/types";

import { addable, applyLookup, fillable, MAX_LINKS, sameAddress } from "./apply";

type Music = BlockOf<"music">;

const fresh: Music = {
  id: "m1",
  type: "music",
  visible: true,
  title: "",
  artist: "Mila Aurel",
  kind: "single",
  cover: { src: NO_IMAGE, alt: "" },
  links: [{ platform: "spotify", url: "" }],
} as Music;

const RESULT: MusicLookupResult = {
  release: {
    title: "Glasland",
    artist: "Mila Aurel",
    type: "album",
    kind: "ep",
    releaseDate: "2025-06-13",
    cover: "https://cdn-images.dzcdn.net/images/cover/a1b2/1000x1000-000000-80-0-0.jpg",
    upc: "196922000017",
    source: "deezer",
  },
  suggestions: [
    { platform: "deezer", url: "https://www.deezer.com/album/900000200", how: "link", confidence: "high" },
    { platform: "spotify", url: "https://open.spotify.com/album/0GlaslandAlbum00000001", how: "upc", confidence: "high" },
    { platform: "applemusic", url: "https://music.apple.com/de/album/glasland/1900000200", how: "upc", confidence: "high" },
    { platform: "youtubemusic", url: "https://music.youtube.com/playlist?list=OLAK5uy_x", how: "name", confidence: "check" },
  ],
  stores: [],
};

const all = new Set(RESULT.suggestions.map((entry) => entry.url));

describe("adding the found links", () => {
  it("fills an empty block: the empty row makes room, and title, kind, day and cover come in", () => {
    const applied = applyLookup(fresh, RESULT, { urls: all, cover: true });
    expect(applied.block.links).toEqual(RESULT.suggestions.map(({ platform, url }) => ({ platform, url })));
    expect(applied.block).toMatchObject({ title: "Glasland", artist: "Mila Aurel", kind: "ep", releaseDate: "2025-06-13", cover: { src: RESULT.release.cover, alt: "" } });
    expect(applied.filled).toEqual(["title", "kind", "releaseDate", "cover"]);
    expect(applied.added).toHaveLength(4);
  });

  it("never overwrites what the creator typed or chose", () => {
    const typed: Music = { ...fresh, title: "Glasland (Tour Edition)", artist: "Mila", kind: "album", releaseDate: "2025-07-01", cover: { src: "https://example.supabase.co/storage/v1/object/public/media/u/cover.jpg", alt: "Cover" } };
    const applied = applyLookup(typed, RESULT, { urls: all, cover: true });
    expect(applied.block).toMatchObject({ title: "Glasland (Tour Edition)", artist: "Mila", kind: "album", releaseDate: "2025-07-01", cover: typed.cover });
    expect(applied.filled).toEqual([]);
    expect(fillable(typed, RESULT)).toEqual([]);
  });

  it("treats the placeholder a pasted link left as no title", () => {
    const pasted: Music = { ...fresh, title: "Musik" };
    expect(applyLookup(pasted, RESULT, { urls: new Set(), cover: false }, "Musik").block.title).toBe("Glasland");
    expect(applyLookup(pasted, RESULT, { urls: new Set(), cover: false }).block.title).toBe("Musik");
  });

  it("uses the cover only when ticked", () => {
    expect(applyLookup(fresh, RESULT, { urls: all, cover: false }).block.cover.src).toBe(NO_IMAGE);
  });

  it("keeps the creator's own links first; a store already listed keeps its link, an address is never added twice", () => {
    const own: Music = {
      ...fresh,
      links: [
        { platform: "spotify", url: "https://open.spotify.com/album/MyOwnSpotifyAlbum00001" },
        { platform: "website", url: "https://www.deezer.com/album/900000200/" },
      ],
    };
    const applied = applyLookup(own, RESULT, { urls: all, cover: false });
    expect(applied.block.links).toEqual([...own.links, { platform: "applemusic", url: RESULT.suggestions[2]?.url }, { platform: "youtubemusic", url: RESULT.suggestions[3]?.url }]);
    expect(applied.skipped.map((entry) => entry.platform)).toEqual(["deezer", "spotify"]);
    expect(addable(own, RESULT.suggestions).map((entry) => entry.platform)).toEqual(["applemusic", "youtubemusic"]);
  });

  it("adds only what was ticked, and nothing beyond the block's ten links", () => {
    const nine: Music = { ...fresh, links: Array.from({ length: 9 }, (_, n) => ({ platform: "website" as const, url: `https://example.com/${String(n)}` })) };
    const applied = applyLookup(nine, RESULT, { urls: all, cover: false });
    expect(applied.block.links).toHaveLength(MAX_LINKS);
    expect(applied.added.map((entry) => entry.platform)).toEqual(["deezer"]);
    expect(applied.skipped.map((entry) => entry.platform)).toEqual(["spotify", "applemusic", "youtubemusic"]);
    const one = applyLookup(fresh, RESULT, { urls: new Set([RESULT.suggestions[1]?.url ?? ""]), cover: false });
    expect(one.block.links).toEqual([{ platform: "spotify", url: RESULT.suggestions[1]?.url }]);
  });

  it("leaves the empty row when nothing is added (a music block needs one)", () => {
    expect(applyLookup(fresh, RESULT, { urls: new Set(), cover: false }).block.links).toEqual(fresh.links);
  });

  it("compares addresses without scheme, www, a trailing slash or tracking", () => {
    expect(sameAddress("https://www.deezer.com/album/1/", "http://deezer.com/album/1?utm_source=x")).toBe(true);
    expect(sameAddress("https://music.apple.com/de/album/x/1?i=2", "https://music.apple.com/de/album/x/1?i=3")).toBe(false);
    expect(sameAddress("https://music.youtube.com/watch?v=a", "https://music.youtube.com/watch?v=b")).toBe(false);
  });
});
