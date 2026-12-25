import "server-only";

import * as z from "zod";

import { isProxiedImage } from "@/features/directions/shared/remote-images";

import type { ReleaseRef } from "../identify";
import { keepFound, keepSearch, remember } from "./cache";
import { callJson, type Fetch, StoreFailed, tokenKeeper } from "./http";
import { isoDay, isrcOf, kindOf, sameArtist, sameName, upcOf, upcVariants } from "./match";
import type { LookupContext, StoreMatch, StoreProvider, StoreRelease, WantedRelease } from "./store";

/**
 * Spotify's Web API (ADR 0123), off until SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are set on the server
 * (client credentials: no user, no Spotify account of the creator). A track names its ISRC, an album its
 * UPC, and search takes `isrc:` and `upc:`. Without the key a pasted Spotify link is still read through
 * Spotify's keyless oEmbed (oembed.ts), which names the title but not the artist.
 */
const STORE = "spotify";

const image = z.object({ url: z.string(), width: z.number().nullable().optional() });
const artists = z.array(z.object({ name: z.string() })).min(1);

const albumSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  album_type: z.string().optional(),
  total_tracks: z.number().optional(),
  release_date: z.string().optional(),
  release_date_precision: z.string().optional(),
  images: z.array(image).optional(),
  artists,
  external_ids: z.object({ upc: z.string().optional() }).optional(),
});

const trackSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  artists,
  external_ids: z.object({ isrc: z.string().optional() }).optional(),
  album: albumSchema.omit({ external_ids: true }).partial({ artists: true }),
});

const searchSchema = z.object({
  tracks: z.object({ items: z.array(z.unknown()) }).optional(),
  albums: z.object({ items: z.array(z.unknown()) }).optional(),
});

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });

type Album = z.infer<typeof albumSchema>;

export interface SpotifyOptions {
  api: string;
  accounts: string;
  clientId: string;
  clientSecret: string;
  fetch: Fetch;
}

const largest = (images: Album["images"]): string | undefined =>
  [...(images ?? [])].sort((a, b) => (b.width ?? 0) - (a.width ?? 0)).find((candidate) => isProxiedImage(candidate.url))?.url;

const day = (album: { release_date?: string | undefined; release_date_precision?: string | undefined }) =>
  album.release_date_precision === undefined || album.release_date_precision === "day" ? isoDay(album.release_date) : undefined;

/** The search phrase for exact names; quotes inside a name would end it. */
const quoted = (value: string) => `"${value.replace(/"/g, " ").trim()}"`;

export function createSpotify(options: SpotifyOptions): StoreProvider {
  const { api, accounts, fetch } = options;
  const basic = Buffer.from(`${options.clientId}:${options.clientSecret}`).toString("base64");

  const token = tokenKeeper(async (signal) => {
    const body = await callJson(new URL(`${accounts}/api/token`), {
      store: STORE,
      fetch,
      signal,
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    const parsed = tokenSchema.safeParse(body);
    if (!parsed.success) throw new StoreFailed(STORE, "unauthorized");
    return { token: parsed.data.access_token, seconds: parsed.data.expires_in };
  });

  async function get(path: string, params: Readonly<Record<string, string>>, context: LookupContext): Promise<unknown> {
    const url = new URL(`${api}/${path}`);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    const bearer = await token.get(context.signal);
    try {
      return await callJson(url, { store: STORE, fetch, signal: context.signal, headers: { Authorization: `Bearer ${bearer}` } });
    } catch (error) {
      // A token Spotify no longer takes: the next lookup asks for a new one.
      if (error instanceof StoreFailed && error.code === "unauthorized") token.forget();
      throw error;
    }
  }

  const market = (context: LookupContext) => context.country.toUpperCase();

  function fromAlbum(album: Album): StoreRelease {
    const releaseDate = day(album);
    const cover = largest(album.images);
    const upc = upcOf(album.external_ids?.upc);
    return {
      title: album.name,
      artist: album.artists[0]?.name ?? "",
      type: "album",
      kind: kindOf(album.album_type, album.total_tracks),
      url: `https://open.spotify.com/album/${album.id}`,
      ...(releaseDate ? { releaseDate } : {}),
      ...(cover ? { cover } : {}),
      ...(upc ? { upc } : {}),
    };
  }

  async function album(id: string, context: LookupContext): Promise<Album | null> {
    return remember(`spotify:album:${id}`, keepFound, async () => {
      const parsed = albumSchema.safeParse(await get(`albums/${encodeURIComponent(id)}`, { market: market(context) }, context));
      return parsed.success ? parsed.data : null;
    });
  }

  async function search(query: string, type: "track" | "album", context: LookupContext): Promise<{ id: string; name: string; artist: string }[]> {
    const body = searchSchema.safeParse(await get("search", { q: query, type, limit: "10", market: market(context) }, context));
    if (!body.success) throw new StoreFailed(STORE, "upstream");
    const list = (type === "track" ? body.data.tracks?.items : body.data.albums?.items) ?? [];
    return list.flatMap((entry) => {
      const parsed = z.object({ id: z.string(), name: z.string(), artists }).safeParse(entry);
      return parsed.success ? [{ id: parsed.data.id, name: parsed.data.name, artist: parsed.data.artists[0]?.name ?? "" }] : [];
    });
  }

  const address = (type: "track" | "album", id: string) => `https://open.spotify.com/${type}/${id}`;

  async function byName(wanted: WantedRelease, context: LookupContext): Promise<StoreMatch | null> {
    if (!wanted.title.trim() || !wanted.artist.trim()) return null;
    const query = `${wanted.type === "track" ? "track" : "album"}:${quoted(wanted.title)} artist:${quoted(wanted.artist)}`;
    return remember(`spotify:search:${wanted.type}:${query.toLowerCase()}`, keepSearch, async () => {
      const hit = (await search(query, wanted.type, context)).find((entry) => sameName(entry.name, wanted.title) && sameArtist(entry.artist, wanted.artist));
      return hit ? { url: address(wanted.type, hit.id), how: "name" as const } : null;
    });
  }

  return {
    store: "spotify",

    async read(ref: ReleaseRef, context) {
      if (ref.type === "album") {
        const found = await album(ref.id, context);
        return found ? fromAlbum(found) : null;
      }
      const found = await remember(`spotify:track:${ref.id}`, keepFound, async () => {
        const parsed = trackSchema.safeParse(await get(`tracks/${encodeURIComponent(ref.id)}`, { market: market(context) }, context));
        return parsed.success ? parsed.data : null;
      });
      if (!found) return null;
      let albumUpc: string | undefined;
      try {
        albumUpc = upcOf((await album(found.album.id, context))?.external_ids?.upc);
      } catch {
        albumUpc = undefined;
      }
      const releaseDate = day(found.album);
      const cover = largest(found.album.images);
      const isrc = isrcOf(found.external_ids?.isrc);
      return {
        title: found.name,
        artist: found.artists[0]?.name ?? "",
        type: "track",
        kind: "single",
        url: address("track", found.id),
        ...(releaseDate ? { releaseDate } : {}),
        ...(cover ? { cover } : {}),
        ...(isrc ? { isrc } : {}),
        ...(albumUpc ? { albumUpc } : {}),
      };
    },

    async find(wanted, context) {
      // A barcode is tried in each form stores keep it under (with or without a leading zero).
      const codes = wanted.type === "track" ? (wanted.isrc ? [`isrc:${wanted.isrc}`] : []) : wanted.upc ? upcVariants(wanted.upc).map((upc) => `upc:${upc}`) : [];
      for (const code of codes) {
        const hit = await remember(`spotify:code:${code}`, keepFound, async () => (await search(code, wanted.type, context))[0] ?? null);
        if (hit) return { url: address(wanted.type, hit.id), how: wanted.type === "track" ? "isrc" : "upc" };
      }
      return byName(wanted, context);
    },
  };
}
