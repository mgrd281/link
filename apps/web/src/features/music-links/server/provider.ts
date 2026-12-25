import "server-only";

import { MUSIC_STORES, type MusicAvailability, type MusicStore } from "../types";
import { createApple } from "./apple";
import { musicBase, musicLookupOff, spotifySetup, tidalSetup, youtubeSetup } from "./config";
import { createDeezer } from "./deezer";
import type { Fetch } from "./http";
import { createSpotifyOembed, type OembedReader } from "./oembed";
import { createSpotify } from "./spotify";
import type { StoreProvider } from "./store";
import { createTidal } from "./tidal";
import { createYouTube } from "./youtube";

/**
 * Which stores this server asks (ADR 0123). Keyless stores (Deezer, Apple) are on by default; keyed ones
 * (Spotify, YouTube Music, TIDAL) only once their server variables are set; Anghami has no official lookup
 * and is never searched (`manual`). MUSIC_LOOKUP=off switches everything off. A base address that is not
 * the store's own (or a local stand-in off Vercel) switches that store off.
 */
type Env = Readonly<Record<string, string | undefined>>;

export interface MusicProviders {
  providers: Partial<Record<MusicStore, StoreProvider>>;
  /** Spotify's keyless oEmbed, to read a pasted Spotify link without the Spotify key. */
  oembed: OembedReader | null;
}

/** Stores that are never searched: no official lookup exists. */
export const MANUAL_STORES: readonly MusicStore[] = ["anghami"];

export function musicProviders(env: Env = process.env, fetcher: Fetch = (input, init) => fetch(input, init)): MusicProviders | null {
  if (musicLookupOff(env)) return null;
  const providers: Partial<Record<MusicStore, StoreProvider>> = {};

  const deezer = musicBase("deezer", env);
  if (deezer) providers.deezer = createDeezer({ base: deezer, fetch: fetcher });

  const itunes = musicBase("itunes", env);
  if (itunes) providers.applemusic = createApple({ base: itunes, fetch: fetcher });

  const spotify = spotifySetup(env);
  if (spotify) {
    providers.spotify = createSpotify({ api: spotify.api, accounts: spotify.accounts, clientId: spotify.id, clientSecret: spotify.secret, fetch: fetcher });
  }

  const youtube = youtubeSetup(env);
  if (youtube) providers.youtubemusic = createYouTube({ base: youtube.base, key: youtube.key, fetch: fetcher });

  const tidal = tidalSetup(env);
  if (tidal) providers.tidal = createTidal({ api: tidal.api, auth: tidal.auth, clientId: tidal.id, clientSecret: tidal.secret, fetch: fetcher });

  const oembedBase = musicBase("spotifyOembed", env);
  const oembed = oembedBase ? createSpotifyOembed({ base: oembedBase, fetch: fetcher }) : null;
  return { providers, oembed };
}

/** What the sheet may promise: the stores searched, those without a key, and whose links can be pasted. */
export function musicAvailability(setup: MusicProviders): MusicAvailability {
  const stores = MUSIC_STORES.map((store) => ({
    store,
    state: MANUAL_STORES.includes(store) ? ("manual" as const) : setup.providers[store] ? ("on" as const) : ("off" as const),
  }));
  const sources = MUSIC_STORES.filter((store) => setup.providers[store]?.read !== undefined || (store === "spotify" && setup.oembed !== null));
  return { stores, sources };
}
