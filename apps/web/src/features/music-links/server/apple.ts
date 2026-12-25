import "server-only";

import * as z from "zod";

import { isProxiedImage } from "@/features/directions/shared/remote-images";

import type { ReleaseRef } from "../identify";
import { DAY_MS, keepFound, keepSearch, remember } from "./cache";
import { callJson } from "./http";
import { appleTitle, isoDay, sameArtist, sameName, upcVariants } from "./match";
import type { LookupContext, ProviderOptions, StoreMatch, StoreProvider, StoreRelease, WantedRelease } from "./store";

/**
 * Apple's iTunes Search and Lookup API (no key; ADR 0123). It names no ISRC and no UPC, but it looks an album
 * up by its barcode (`lookup?upc=`, with its songs), so a song is found through its album's barcode and an
 * exact title, and a pasted Apple link is confirmed once another store gave the barcode. Apple's errors are
 * real HTTP errors, so its 200 answers may sit in Next's shared data cache for a day (it allows about twenty
 * requests a minute from one address).
 */
const STORE = "applemusic";
const DAY_SECONDS = DAY_MS / 1000;

const item = z
  .object({
    wrapperType: z.string(),
    kind: z.string().optional(),
    collectionType: z.string().optional(),
    trackId: z.number().optional(),
    collectionId: z.number().optional(),
    trackName: z.string().optional(),
    collectionName: z.string().optional(),
    artistName: z.string().optional(),
    trackViewUrl: z.string().optional(),
    collectionViewUrl: z.string().optional(),
    artworkUrl100: z.string().optional(),
    releaseDate: z.string().optional(),
  })
  .loose();

type Item = z.infer<typeof item>;

const answerSchema = z.object({ results: z.array(z.unknown()) });

/** The items of an answer that parse; a strange one is skipped, not fatal. */
function items(body: unknown): Item[] {
  const answer = answerSchema.safeParse(body);
  if (!answer.success) return [];
  return answer.data.results.flatMap((entry) => {
    const parsed = item.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

const isSong = (entry: Item) => entry.wrapperType === "track" && entry.kind === "song" && entry.trackId !== undefined && entry.trackName !== undefined;
const isAlbum = (entry: Item) => entry.wrapperType === "collection" && entry.collectionId !== undefined && entry.collectionName !== undefined;

/** A store address without Apple's affiliate parameters (`uo`, `at`, `ct`); `i` (the song) stays. */
function storeUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || (url.hostname !== "music.apple.com" && url.hostname !== "itunes.apple.com")) return undefined;
    const song = url.searchParams.get("i");
    url.hostname = "music.apple.com";
    url.search = song ? `?i=${song}` : "";
    url.hash = "";
    return url.toString();
  } catch {
    return undefined;
  }
}

/** Apple's 100 px artwork, asked for at 600 px (same file name scheme on the same hosts). */
function artwork(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const large = value.replace(/\/\d+x\d+(bb|cc)?(\.\w+)$/, "/600x600bb$2");
  return isProxiedImage(large) ? large : undefined;
}

function fromSong(entry: Item): StoreRelease | null {
  const url = storeUrl(entry.trackViewUrl);
  if (!url || !entry.trackName) return null;
  const releaseDate = isoDay(entry.releaseDate);
  const image = artwork(entry.artworkUrl100);
  return {
    title: entry.trackName,
    artist: entry.artistName ?? "",
    type: "track",
    kind: "single",
    url,
    ...(releaseDate ? { releaseDate } : {}),
    ...(image ? { cover: image } : {}),
    ...(entry.collectionId === undefined ? {} : { albumId: String(entry.collectionId) }),
  };
}

function fromAlbum(entry: Item): StoreRelease | null {
  const url = storeUrl(entry.collectionViewUrl);
  if (!url || !entry.collectionName) return null;
  const { title, kind } = appleTitle(entry.collectionName);
  const releaseDate = isoDay(entry.releaseDate);
  const image = artwork(entry.artworkUrl100);
  return {
    title,
    artist: entry.artistName ?? "",
    type: "album",
    kind: kind ?? "album",
    url,
    ...(releaseDate ? { releaseDate } : {}),
    ...(image ? { cover: image } : {}),
  };
}

export function createApple({ base, fetch }: ProviderOptions): StoreProvider {
  async function ask(path: "lookup" | "search", params: Readonly<Record<string, string>>, context: LookupContext): Promise<Item[]> {
    const url = new URL(`${base}/${path}`);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    url.searchParams.set("country", context.country);
    const body = await callJson(url, { store: STORE, fetch, signal: context.signal, revalidate: DAY_SECONDS });
    return body === null ? [] : items(body);
  }

  /** The album (and its songs) under a barcode, trying the forms stores keep it under. */
  async function byUpc(upc: string, context: LookupContext): Promise<Item[]> {
    for (const form of upcVariants(upc)) {
      const found = await remember(`apple:upc:${context.country}:${form}`, (value: Item[] | null) => keepFound(value), async () => {
        const answer = await ask("lookup", { upc: form, entity: "song" }, context);
        return answer.some(isAlbum) ? answer : null;
      });
      if (found) return found;
    }
    return [];
  }

  async function byName(wanted: WantedRelease, context: LookupContext): Promise<StoreMatch | null> {
    if (!wanted.title.trim() || !wanted.artist.trim()) return null;
    const entity = wanted.type === "track" ? "song" : "album";
    const term = `${wanted.artist} ${wanted.title}`.replace(/\s+/g, " ").trim();
    return remember(`apple:search:${context.country}:${entity}:${term.toLowerCase()}`, keepSearch, async () => {
      const answer = await ask("search", { term, entity, limit: "10" }, context);
      for (const entry of answer) {
        const release = wanted.type === "track" ? (isSong(entry) ? fromSong(entry) : null) : isAlbum(entry) ? fromAlbum(entry) : null;
        if (release && sameName(release.title, wanted.title) && sameArtist(release.artist, wanted.artist)) return { url: release.url, how: "name" as const };
      }
      return null;
    });
  }

  return {
    store: "applemusic",

    async read(ref: ReleaseRef, context) {
      const where = ref.store === "applemusic" && ref.country ? { ...context, country: ref.country } : context;
      const entries = await remember(`apple:id:${where.country}:${ref.id}`, (value: Item[] | null) => keepFound(value), async () => {
        const answer = await ask("lookup", { id: ref.id }, where);
        return answer.length > 0 ? answer : null;
      });
      const entry = entries?.find((candidate) => (ref.type === "track" ? isSong(candidate) : isAlbum(candidate)));
      if (!entry) return null;
      return ref.type === "track" ? fromSong(entry) : fromAlbum(entry);
    },

    async find(wanted, context) {
      const upc = wanted.type === "album" ? wanted.upc : wanted.albumUpc;
      if (upc) {
        const entries = await byUpc(upc, context);
        if (wanted.type === "album") {
          const album = entries.find(isAlbum);
          const release = album ? fromAlbum(album) : null;
          if (release) return { url: release.url, how: "upc" };
        } else {
          // The song on that album with exactly this title; two of them (a remix, a live take) leave it to the name search.
          const songs = entries.filter((entry) => isSong(entry) && sameName(entry.trackName ?? "", wanted.title));
          const release = songs.length === 1 && songs[0] ? fromSong(songs[0]) : null;
          if (release) return { url: release.url, how: "upc" };
        }
      }
      return byName(wanted, context);
    },

    async confirm(release, ref, upc, context) {
      const where = ref.store === "applemusic" && ref.country ? { ...context, country: ref.country } : context;
      const entries = await byUpc(upc, where);
      const albumId = ref.type === "album" ? ref.id : release.albumId;
      if (ref.type === "track") return entries.some((entry) => isSong(entry) && String(entry.trackId) === ref.id);
      return albumId !== undefined && entries.some((entry) => isAlbum(entry) && String(entry.collectionId) === albumId);
    },
  };
}
