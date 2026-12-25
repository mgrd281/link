import "server-only";

import * as z from "zod";

import type { ReleaseRef } from "../identify";
import { keepFound, keepSearch, remember } from "./cache";
import { callJson, type Fetch } from "./http";
import { isoDay, normalizeName, sameName } from "./match";
import type { LookupContext, StoreProvider, WantedRelease } from "./store";

/**
 * YouTube Music through the YouTube Data API v3 (ADR 0123), off until YOUTUBE_API_KEY is set on the server.
 * The API names no ISRC or UPC, so YouTube Music is only ever found by name: a song is the video of the
 * artist's own "Artist - Topic" channel with exactly the title, an album its album playlist (OLAK5uy_…).
 * Every match is therefore marked "please check". A search costs 100 of the key's 10,000 daily units.
 */
const STORE = "youtubemusic";

const snippet = z.object({ title: z.string(), channelTitle: z.string().optional(), publishedAt: z.string().optional() });
const videos = z.object({ items: z.array(z.object({ id: z.string(), snippet }).loose()) });
const playlists = z.object({ items: z.array(z.object({ id: z.string(), snippet }).loose()) });
const searchSchema = z.object({
  items: z.array(z.object({ id: z.object({ videoId: z.string().optional(), playlistId: z.string().optional() }), snippet }).loose()),
});

/** "Mila Aurel - Topic" → "Mila Aurel": the channel YouTube makes for an artist's releases. */
const topicArtist = (channel: string | undefined): string | null => {
  const match = /^(.*)\s+-\s+Topic$/.exec(channel?.trim() ?? "");
  return match?.[1] ?? null;
};

/** Album playlists are called "Album - Title". */
const albumTitle = (title: string) => title.replace(/^Album\s+-\s+/i, "");

export function createYouTube({ base, key, fetch }: { base: string; key: string; fetch: Fetch }): StoreProvider {
  async function get(path: string, params: Readonly<Record<string, string>>, context: LookupContext): Promise<unknown> {
    const url = new URL(`${base}/${path}`);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    url.searchParams.set("key", key);
    return callJson(url, { store: STORE, fetch, signal: context.signal });
  }

  return {
    store: "youtubemusic",

    async read(ref: ReleaseRef, context) {
      if (ref.type === "track") {
        const found = await remember(`youtube:video:${ref.id}`, keepFound, async () => {
          const parsed = videos.safeParse(await get("videos", { part: "snippet", id: ref.id }, context));
          return parsed.success ? (parsed.data.items[0] ?? null) : null;
        });
        if (!found) return null;
        const releaseDate = isoDay(found.snippet.publishedAt);
        return {
          title: found.snippet.title,
          artist: topicArtist(found.snippet.channelTitle) ?? "",
          type: "track",
          kind: "single",
          url: `https://music.youtube.com/watch?v=${found.id}`,
          ...(releaseDate ? { releaseDate } : {}),
        };
      }
      const found = await remember(`youtube:playlist:${ref.id}`, keepFound, async () => {
        const parsed = playlists.safeParse(await get("playlists", { part: "snippet", id: ref.id }, context));
        return parsed.success ? (parsed.data.items[0] ?? null) : null;
      });
      if (!found) return null;
      return {
        title: albumTitle(found.snippet.title),
        artist: topicArtist(found.snippet.channelTitle) ?? "",
        type: "album",
        kind: "album",
        url: `https://music.youtube.com/playlist?list=${found.id}`,
      };
    },

    async find(wanted: WantedRelease, context) {
      if (!wanted.title.trim() || !wanted.artist.trim()) return null;
      const type = wanted.type === "track" ? "video" : "playlist";
      const q = `${wanted.artist} ${wanted.title}`.replace(/\s+/g, " ").trim();
      return remember(`youtube:search:${type}:${q.toLowerCase()}`, keepSearch, async () => {
        const parsed = searchSchema.safeParse(await get("search", { part: "snippet", type, maxResults: "10", q, regionCode: context.country.toUpperCase() }, context));
        if (!parsed.success) return null;
        for (const entry of parsed.data.items) {
          const artist = topicArtist(entry.snippet.channelTitle);
          if (artist === null || normalizeName(artist) !== normalizeName(wanted.artist)) continue;
          if (type === "video" && entry.id.videoId && sameName(entry.snippet.title, wanted.title)) {
            return { url: `https://music.youtube.com/watch?v=${entry.id.videoId}`, how: "name" as const };
          }
          if (type === "playlist" && entry.id.playlistId?.startsWith("OLAK5uy_") && sameName(albumTitle(entry.snippet.title), wanted.title)) {
            return { url: `https://music.youtube.com/playlist?list=${entry.id.playlistId}`, how: "name" as const };
          }
        }
        return null;
      });
    },
  };
}
