import { identifyRelease } from "@/features/music-links/identify";
import { MUSIC_STORES, type MusicAvailability, type MusicLookupResult } from "@/features/music-links/types";

import type { MusicClient, MusicResult } from "./client";
import { SAMPLE_EP_URL, SAMPLE_SONG_URL } from "./sample-links";

/**
 * The smart music link in the demo (ADR 0123): a sample resolver that answers in the browser and makes no network
 * call (no request to our route, none to a store). It knows two made-up links, a song and an EP by the fictional
 * "Mila Aurel"; every other link is refused as the route would refuse it, or as unknown to the demo. Its answers are
 * marked as a sample, and they carry no cover: a creator's page never shows sample pictures.
 */
export { SAMPLE_EP_URL, SAMPLE_SONG_URL } from "./sample-links";

const SAMPLES: Readonly<Record<string, MusicLookupResult>> = {
  [SAMPLE_SONG_URL]: {
    release: { title: "Nachtstrom", artist: "Mila Aurel", type: "track", kind: "single", releaseDate: "2026-03-06", isrc: "DEA172699001", source: "spotify" },
    suggestions: [
      { platform: "spotify", url: SAMPLE_SONG_URL, how: "link", confidence: "high" },
      { platform: "applemusic", url: "https://music.apple.com/de/album/nachtstrom/1990000100?i=1990000101", how: "upc", confidence: "high" },
      { platform: "youtubemusic", url: "https://music.youtube.com/watch?v=LinkyoDemo1", how: "name", confidence: "check" },
      { platform: "deezer", url: "https://www.deezer.com/track/990000101", how: "isrc", confidence: "high" },
      { platform: "tidal", url: "https://tidal.com/browse/track/990000101", how: "isrc", confidence: "high" },
    ],
    stores: MUSIC_STORES.map((store) => ({ store, state: store === "anghami" ? "manual" : "found" })),
    sample: true,
  },
  [SAMPLE_EP_URL]: {
    release: { title: "Glasland", artist: "Mila Aurel", type: "album", kind: "ep", releaseDate: "2025-06-13", upc: "4260999000017", source: "deezer" },
    suggestions: [
      { platform: "deezer", url: SAMPLE_EP_URL, how: "link", confidence: "high" },
      { platform: "spotify", url: "https://open.spotify.com/album/0LinkyoDemoEp000000001", how: "upc", confidence: "high" },
      { platform: "applemusic", url: "https://music.apple.com/de/album/glasland/1990000200", how: "upc", confidence: "high" },
      { platform: "youtubemusic", url: "https://music.youtube.com/playlist?list=OLAK5uy_LinkyoDemoGlasland00000000000", how: "name", confidence: "check" },
    ],
    stores: MUSIC_STORES.map((store) => ({ store, state: store === "anghami" ? "manual" : store === "tidal" ? "notFound" : "found" })),
    sample: true,
  },
};

const AVAILABILITY: MusicAvailability = {
  stores: MUSIC_STORES.map((store) => ({ store, state: store === "anghami" ? "manual" : "on" })),
  sources: MUSIC_STORES.filter((store) => store !== "anghami"),
  sample: true,
};

/** A short wait, so the sheet's busy state shows as it would with real stores. */
const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export function sampleLookup(url: string): MusicResult<MusicLookupResult> {
  const identified = identifyRelease(url);
  if (!identified.ok) return { ok: false, error: identified.error, ...(identified.store ? { store: identified.store } : {}) };
  const sample = SAMPLES[identified.url];
  return sample ? { ok: true, value: sample } : { ok: false, error: "notFound", store: identified.ref.store };
}

export function createSampleMusicClient(delayMs = 400): MusicClient {
  return {
    availability: () => Promise.resolve({ ok: true, value: AVAILABILITY }),
    lookup: async (url) => {
      await wait(delayMs);
      return sampleLookup(url);
    },
  };
}
