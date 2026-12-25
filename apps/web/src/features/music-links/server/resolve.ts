import "server-only";

import { isProxiedImage } from "@/features/directions/shared/remote-images";

import { identifyRelease } from "../identify";
import { MUSIC_STORES, type MusicLookupError, type MusicLookupResult, type MusicRelease, type MusicStore, type MusicSuggestion, type StoreOutcome } from "../types";
import { StoreFailed } from "./http";
import { MANUAL_STORES, type MusicProviders } from "./provider";
import type { LookupContext, StoreMatch, StoreRelease, WantedRelease } from "./store";

/**
 * The smart music link's lookup (ADR 0123), at edit time only:
 * 1. read the pasted release from its own store (its title, artist, cover, day and codes);
 * 2. a release without codes (an Apple link, Spotify without its key, YouTube Music) is anchored by its exact
 *    name on Deezer, which names the codes; Apple confirms the barcode for its own links, which makes it a
 *    code match again, otherwise everything stays "please check";
 * 3. ask every other store at once, each within its own deadline: one slow or failing store finds nothing
 *    there and never holds up the others.
 * Nothing is stored about the creator; nothing goes live (the sheet adds what the creator ticks to the draft).
 */
export const DEFAULT_COUNTRY = "de";
/** Each store gets this long for its two or three calls. */
export const STORE_DEADLINE_MS = 6_000;
/** The whole lookup, whatever the stores do. */
export const LOOKUP_DEADLINE_MS = 15_000;

export interface ResolveInput {
  url: string;
  /** The artist typed in the sheet: used when the pasted link names none. */
  artist?: string;
}

export type ResolveOutcome = { ok: true; result: MusicLookupResult } | { ok: false; error: MusicLookupError; store?: string };

const warn = (store: string, error: unknown) => {
  console.warn("music_lookup_failed", { store, code: error instanceof StoreFailed ? error.code : "upstream" });
};

/** `work` within `ms`, also when it ignores its signal: one slow store never blocks the others. */
async function bounded<T>(parent: AbortSignal, country: string, ms: number, store: string, work: (context: LookupContext) => Promise<T>): Promise<T> {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(ms)]);
  let stop: (() => void) | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    const onAbort = () => {
      reject(new StoreFailed(store, "timeout"));
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    stop = () => {
      signal.removeEventListener("abort", onAbort);
    };
  });
  try {
    return await Promise.race([work({ signal, country }), timedOut]);
  } finally {
    stop?.();
  }
}

const codeOf = (release: Pick<StoreRelease, "type" | "isrc" | "upc">) => (release.type === "track" ? release.isrc : release.upc);

export interface Deadlines {
  store: number;
  total: number;
}

export async function resolveMusicLink(
  input: ResolveInput,
  setup: MusicProviders,
  signal: AbortSignal,
  deadlines: Deadlines = { store: STORE_DEADLINE_MS, total: LOOKUP_DEADLINE_MS },
): Promise<ResolveOutcome> {
  const identified = identifyRelease(input.url);
  if (!identified.ok) return { ok: false, error: identified.error, ...(identified.store ? { store: identified.store } : {}) };
  const { ref } = identified;
  const country = ref.store === "applemusic" && ref.country ? ref.country : DEFAULT_COUNTRY;
  const overall = AbortSignal.any([signal, AbortSignal.timeout(deadlines.total)]);
  const within = <T>(store: string, work: (context: LookupContext) => Promise<T>) => bounded(overall, country, deadlines.store, store, work);
  const hint = input.artist?.replace(/\s+/g, " ").trim() ?? "";
  const { providers, oembed } = setup;

  // 1. The pasted release, from its own store (or Spotify's oEmbed without the Spotify key).
  const own = providers[ref.store];
  let source: StoreRelease | null;
  let byName = false;
  try {
    if (own?.read) {
      const read = own.read;
      source = await within(ref.store, (context) => read(ref, context));
    } else if (ref.store === "spotify" && oembed) {
      const embed = await within(ref.store, (context) => oembed(identified.url, context.signal));
      source = embed
        ? { title: embed.title, artist: "", type: ref.type, kind: ref.type === "track" ? "single" : "album", url: identified.url, ...(embed.cover ? { cover: embed.cover } : {}) }
        : null;
    } else {
      return { ok: false, error: "sourceOff", store: ref.store };
    }
  } catch (error) {
    warn(ref.store, error);
    return { ok: false, error: "failed", store: ref.store };
  }
  if (!source) return { ok: false, error: "notFound", store: ref.store };
  if (!source.artist) {
    if (!hint) return { ok: false, error: "needArtist", store: ref.store };
    source = { ...source, artist: hint };
  }
  // Without a code of its own the release is known by its name only, until a store confirms a code.
  byName = codeOf(source) === undefined;

  // 2. The name anchor: Deezer names the codes of the release with exactly this title and artist.
  const matches = new Map<MusicStore, StoreMatch>();
  const deezer = providers.deezer;
  const anchored = byName && deezer?.read !== undefined && ref.store !== "deezer";
  if (anchored) {
    const wanted: WantedRelease = { type: source.type, title: source.title, artist: source.artist };
    try {
      const match = await within("deezer", (context) => deezer.find(wanted, context));
      if (match) {
        matches.set("deezer", match);
        const anchorRef = match.ref;
        const read = deezer.read;
        const anchor = anchorRef && read ? await within("deezer", (context) => read(anchorRef, context)) : null;
        if (anchor) {
          source = {
            ...source,
            ...(anchor.isrc && source.type === "track" ? { isrc: anchor.isrc } : {}),
            ...(anchor.upc && source.type === "album" ? { upc: anchor.upc } : {}),
            ...(anchor.albumUpc ? { albumUpc: anchor.albumUpc } : {}),
            ...(source.releaseDate ? {} : anchor.releaseDate ? { releaseDate: anchor.releaseDate } : {}),
            ...(source.cover ? {} : anchor.cover ? { cover: anchor.cover } : {}),
            ...(source.type === "album" && !own?.read ? { kind: anchor.kind } : {}),
          };
          // Apple checks the barcode against the pasted link: the same album (or the song on it) makes it a code match.
          const barcode = source.type === "album" ? source.upc : source.albumUpc;
          const confirm = own?.confirm;
          if (barcode && confirm) {
            const current = source;
            const confirmed = await within(ref.store, (context) => confirm(current, ref, barcode, context)).catch((error: unknown) => {
              warn(ref.store, error);
              return false;
            });
            if (confirmed) {
              byName = false;
              matches.set("deezer", { ...match, how: "upc" });
            }
          }
        }
      }
    } catch (error) {
      warn("deezer", error);
    }
  }

  // 3. Every other store at once.
  const wanted: WantedRelease = {
    type: source.type,
    title: source.title,
    artist: source.artist,
    ...(source.isrc ? { isrc: source.isrc } : {}),
    ...(source.upc ? { upc: source.upc } : {}),
    ...(source.albumUpc ? { albumUpc: source.albumUpc } : {}),
  };
  const targets = MUSIC_STORES.filter((store) => store !== ref.store && !MANUAL_STORES.includes(store) && providers[store] && !(anchored && store === "deezer"));
  await Promise.all(
    targets.map(async (store) => {
      const provider = providers[store];
      if (!provider) return;
      try {
        const match = await within(store, (context) => provider.find(wanted, context));
        if (match) matches.set(store, match);
      } catch (error) {
        warn(store, error);
      }
    }),
  );

  // The pasted link first, then the stores in their order.
  const suggestions: MusicSuggestion[] = [{ platform: ref.store, url: identified.url, how: "link", confidence: "high" }];
  for (const store of MUSIC_STORES) {
    const match = matches.get(store);
    if (!match || store === ref.store) continue;
    const how = byName ? "name" : match.how;
    suggestions.push({ platform: store, url: match.url, how, confidence: how === "name" ? "check" : "high" });
  }
  const stores: StoreOutcome[] = MUSIC_STORES.map((store) => ({
    store,
    state: store === ref.store || matches.has(store) ? "found" : MANUAL_STORES.includes(store) ? "manual" : providers[store] ? "notFound" : "off",
  }));

  const cover = source.cover && isProxiedImage(source.cover) ? source.cover : undefined;
  const release: MusicRelease = {
    title: source.title,
    artist: source.artist,
    type: source.type,
    kind: source.kind,
    source: ref.store,
    ...(source.releaseDate ? { releaseDate: source.releaseDate } : {}),
    ...(cover ? { cover } : {}),
    ...(source.type === "track" && source.isrc ? { isrc: source.isrc } : {}),
    ...(source.type === "album" && source.upc ? { upc: source.upc } : {}),
    ...(byName ? { byName: true } : {}),
  };
  return { ok: true, result: { release, suggestions, stores } };
}
