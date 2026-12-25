import "server-only";

import { isIP } from "node:net";

import { supabaseEnabled } from "@/lib/supabase/config";

import type { MusicStore } from "../types";

/**
 * Where the smart music link (ADR 0123) may send its questions. Every base address comes from a server
 * variable (never NEXT_PUBLIC_); empty means the store's own official address. A value is accepted only
 * when it is that official https host, or a stand-in on this machine (tests, the e2e mocks on
 * MOCK_MUSIC_PORT) while not on Vercel. Anything else switches that store off, so a deployment can
 * never send a key, or a creator's release, to a stray host.
 */
type Env = Readonly<Record<string, string | undefined>>;

export const MUSIC_BASES = {
  deezer: { variable: "DEEZER_API_BASE", official: "https://api.deezer.com" },
  itunes: { variable: "ITUNES_API_BASE", official: "https://itunes.apple.com" },
  spotifyApi: { variable: "SPOTIFY_API_BASE", official: "https://api.spotify.com/v1" },
  spotifyAccounts: { variable: "SPOTIFY_ACCOUNTS_BASE", official: "https://accounts.spotify.com" },
  spotifyOembed: { variable: "SPOTIFY_OEMBED_BASE", official: "https://open.spotify.com" },
  youtube: { variable: "YOUTUBE_API_BASE", official: "https://www.googleapis.com/youtube/v3" },
  tidalApi: { variable: "TIDAL_API_BASE", official: "https://openapi.tidal.com/v2" },
  tidalAuth: { variable: "TIDAL_AUTH_BASE", official: "https://auth.tidal.com/v1" },
} as const;

export type MusicBase = keyof typeof MUSIC_BASES;

const isLoopback = (hostname: string): boolean => {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost") return true;
  if (isIP(host) === 4) return host.startsWith("127.");
  return host === "::1";
};

/** The base address for `name`, without a trailing slash, or null when the configured value is not allowed. */
export function musicBase(name: MusicBase, env: Env = process.env): string | null {
  const { variable, official } = MUSIC_BASES[name];
  const value = env[variable]?.trim() ?? "";
  if (value === "") return official;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  const base = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  if (url.protocol === "https:" && url.hostname === new URL(official).hostname && url.port === "") return base;
  if ((url.protocol === "http:" || url.protocol === "https:") && isLoopback(url.hostname) && !env.VERCEL) return base;
  return null;
}

/** A key from the server's environment ("" when unset). */
export const secret = (env: Env, name: string): string => env[name]?.trim() ?? "";

/** MUSIC_LOOKUP=off turns every lookup off at once (the sheet then says the search is not available). */
export function musicLookupOff(env: Env = process.env): boolean {
  return (env.MUSIC_LOOKUP ?? "").trim().toLowerCase() === "off";
}

interface Credentials {
  id: string;
  secret: string;
}

/** Spotify's client credentials and both its addresses, or null: Spotify's search stays off. */
export function spotifySetup(env: Env = process.env): (Credentials & { api: string; accounts: string }) | null {
  const api = musicBase("spotifyApi", env);
  const accounts = musicBase("spotifyAccounts", env);
  const id = secret(env, "SPOTIFY_CLIENT_ID");
  const key = secret(env, "SPOTIFY_CLIENT_SECRET");
  return api && accounts && id && key ? { api, accounts, id, secret: key } : null;
}

/** The YouTube Data API key and address, or null: YouTube Music's search stays off. */
export function youtubeSetup(env: Env = process.env): { base: string; key: string } | null {
  const base = musicBase("youtube", env);
  const key = secret(env, "YOUTUBE_API_KEY");
  return base && key ? { base, key } : null;
}

/** TIDAL's client credentials and both its addresses, or null: TIDAL's search stays off. */
export function tidalSetup(env: Env = process.env): (Credentials & { api: string; auth: string }) | null {
  const api = musicBase("tidalApi", env);
  const auth = musicBase("tidalAuth", env);
  const id = secret(env, "TIDAL_CLIENT_ID");
  const key = secret(env, "TIDAL_CLIENT_SECRET");
  return api && auth && id && key ? { api, auth, id, secret: key } : null;
}

/**
 * The services our server sends a release to while a creator looks one up, in the order the Datenschutz names
 * them (features/legal: `musicStores`): none while the lookup is off or without real accounts (the demo's sample
 * resolver calls nobody). "spotify" also stands for Spotify's keyless oEmbed, which reads a pasted Spotify link
 * without the key.
 */
export function musicStoresAsked(env: Env = process.env, accounts: boolean = supabaseEnabled): MusicStore[] {
  if (!accounts || musicLookupOff(env)) return [];
  const asked: MusicStore[] = [];
  if (musicBase("deezer", env)) asked.push("deezer");
  if (musicBase("itunes", env)) asked.push("applemusic");
  if (spotifySetup(env) || musicBase("spotifyOembed", env)) asked.push("spotify");
  if (youtubeSetup(env)) asked.push("youtubemusic");
  if (tidalSetup(env)) asked.push("tidal");
  return asked;
}
