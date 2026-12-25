import "server-only";

import * as z from "zod";

import { isProxiedImage } from "@/features/directions/shared/remote-images";

import type { ReleaseRef } from "../identify";
import { keepFound, keepSearch, remember } from "./cache";
import { callJson, StoreFailed } from "./http";
import { isoDay, isrcOf, kindOf, sameArtist, sameName, upcOf, upcVariants } from "./match";
import type { LookupContext, ProviderOptions, StoreMatch, StoreProvider, StoreRelease, WantedRelease } from "./store";

/**
 * Deezer's public API (no key; ADR 0123): a track by id names its ISRC, an album its UPC, and both can be
 * looked up by those codes (`track/isrc:…`, `album/upc:…`). Deezer answers its errors with HTTP 200 and
 * an `error` object (800: no such data; 4: over the quota), so its answers never go into Next's shared
 * data cache (a quota error would be kept a day): only this instance's memory keeps the good ones.
 */
const STORE = "deezer";

const deezerError = z.object({ error: z.object({ code: z.number().optional(), type: z.string().optional() }) });
const artist = z.object({ name: z.string().min(1) });
const albumRef = z.object({ id: z.number(), title: z.string().optional(), cover_xl: z.string().optional(), cover_big: z.string().optional() });

const trackSchema = z.object({
  id: z.number(),
  title: z.string().min(1),
  isrc: z.string().optional(),
  release_date: z.string().optional(),
  artist,
  album: albumRef.optional(),
});

const albumSchema = z.object({
  id: z.number(),
  title: z.string().min(1),
  upc: z.string().optional(),
  release_date: z.string().optional(),
  record_type: z.string().optional(),
  nb_tracks: z.number().optional(),
  cover_xl: z.string().optional(),
  cover_big: z.string().optional(),
  artist,
});

const searchSchema = z.object({
  data: z.array(z.object({ id: z.number(), title: z.string(), artist: z.object({ name: z.string() }).optional() }).loose()),
});

type Track = z.infer<typeof trackSchema>;
type Album = z.infer<typeof albumSchema>;

const trackUrl = (id: number | string) => `https://www.deezer.com/track/${String(id)}`;
const albumUrl = (id: number | string) => `https://www.deezer.com/album/${String(id)}`;

const cover = (...candidates: (string | undefined)[]): string | undefined => candidates.find((src) => src !== undefined && isProxiedImage(src));

/** A search phrase in Deezer's advanced syntax; quotes inside a name would end the phrase. */
const phrase = (value: string) => `"${value.replace(/"/g, " ").trim()}"`;

export function createDeezer({ base, fetch }: ProviderOptions): StoreProvider {
  /** A Deezer object, null for "no such data", StoreFailed for anything else. */
  async function get<T>(path: string, schema: z.ZodType<T>, context: LookupContext): Promise<T | null> {
    const url = new URL(`${base}/${path}`);
    const body = await callJson(url, { store: STORE, fetch, signal: context.signal });
    if (body === null) return null;
    const problem = deezerError.safeParse(body);
    if (problem.success) {
      if (problem.data.error.code === 800) return null;
      throw new StoreFailed(STORE, problem.data.error.code === 4 ? "rateLimited" : "upstream");
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new StoreFailed(STORE, "upstream");
    return parsed.data;
  }

  const track = (id: string, context: LookupContext) => remember(`deezer:track:${id}`, keepFound, () => get(`track/${encodeURIComponent(id)}`, trackSchema, context));
  const album = (id: string, context: LookupContext) => remember(`deezer:album:${id}`, keepFound, () => get(`album/${encodeURIComponent(id)}`, albumSchema, context));

  function fromTrack(found: Track, albumUpc: string | undefined): StoreRelease {
    const releaseDate = isoDay(found.release_date);
    const image = cover(found.album?.cover_xl, found.album?.cover_big);
    const isrc = isrcOf(found.isrc);
    return {
      title: found.title,
      artist: found.artist.name,
      type: "track",
      kind: "single",
      url: trackUrl(found.id),
      ...(releaseDate ? { releaseDate } : {}),
      ...(image ? { cover: image } : {}),
      ...(isrc ? { isrc } : {}),
      ...(albumUpc ? { albumUpc } : {}),
    };
  }

  function fromAlbum(found: Album): StoreRelease {
    const releaseDate = isoDay(found.release_date);
    const image = cover(found.cover_xl, found.cover_big);
    const upc = upcOf(found.upc);
    return {
      title: found.title,
      artist: found.artist.name,
      type: "album",
      kind: kindOf(found.record_type, found.nb_tracks),
      url: albumUrl(found.id),
      ...(releaseDate ? { releaseDate } : {}),
      ...(image ? { cover: image } : {}),
      ...(upc ? { upc } : {}),
    };
  }

  /** Exact title and artist among the first results of an advanced search. */
  async function byName(wanted: WantedRelease, context: LookupContext): Promise<StoreMatch | null> {
    if (!wanted.title.trim() || !wanted.artist.trim()) return null;
    const kind = wanted.type === "track" ? "track" : "album";
    const query = `artist:${phrase(wanted.artist)} ${kind}:${phrase(wanted.title)}`;
    return remember(`deezer:search:${kind}:${query.toLowerCase()}`, keepSearch, async () => {
      const url = `search/${kind}?q=${encodeURIComponent(query)}&limit=10`;
      const answer = await get(url, searchSchema, context);
      const hit = answer?.data.find((item) => sameName(item.title, wanted.title) && item.artist !== undefined && sameArtist(item.artist.name, wanted.artist));
      if (!hit) return null;
      return { url: kind === "track" ? trackUrl(hit.id) : albumUrl(hit.id), how: "name" as const, ref: { store: "deezer" as const, type: kind, id: String(hit.id) } };
    });
  }

  return {
    store: "deezer",

    async read(ref: ReleaseRef, context) {
      if (ref.type === "track") {
        const found = await track(ref.id, context);
        if (!found) return null;
        // The album's barcode lets Apple find the song inside it; without it Apple is searched by name.
        let albumUpc: string | undefined;
        if (found.album) {
          try {
            albumUpc = upcOf((await album(String(found.album.id), context))?.upc);
          } catch {
            albumUpc = undefined;
          }
        }
        return fromTrack(found, albumUpc);
      }
      const found = await album(ref.id, context);
      return found ? fromAlbum(found) : null;
    },

    async find(wanted, context) {
      if (wanted.type === "track" && wanted.isrc) {
        const isrc = wanted.isrc;
        const found = await remember(`deezer:isrc:${isrc}`, keepFound, () => get(`track/isrc:${encodeURIComponent(isrc)}`, trackSchema, context));
        if (found) return { url: trackUrl(found.id), how: "isrc", ref: { store: "deezer", type: "track", id: String(found.id) } };
      }
      if (wanted.type === "album" && wanted.upc) {
        for (const upc of upcVariants(wanted.upc)) {
          const found = await remember(`deezer:upc:${upc}`, keepFound, () => get(`album/upc:${encodeURIComponent(upc)}`, albumSchema, context));
          if (found) return { url: albumUrl(found.id), how: "upc", ref: { store: "deezer", type: "album", id: String(found.id) } };
        }
      }
      return byName(wanted, context);
    },
  };
}
