import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { handle, requests } from "../../../../e2e/mocks/music.handler.mjs";

import { forgetMusicAnswers } from "./cache";
import { musicStoresAsked } from "./config";
import { musicAvailability, musicProviders, type MusicProviders } from "./provider";
import { resolveMusicLink, type ResolveOutcome } from "./resolve";

/**
 * The smart music link's lookup (ADR 0123) against the local stand-in the real-mode e2e suite uses
 * (e2e/mocks/music.handler.mjs), on an ephemeral loopback port: four made-up releases by "Mila Aurel", one with its
 * ISRC on every store, an EP found by its barcode, a song only found by name and one only Deezer has. Nothing here
 * leaves the machine.
 */

let server: Server;
let origin = "";
const signal = new AbortController().signal;

const KEYS = {
  SPOTIFY_CLIENT_ID: "mock-spotify-id",
  SPOTIFY_CLIENT_SECRET: "mock-spotify-secret",
  YOUTUBE_API_KEY: "mock-youtube-key",
  TIDAL_CLIENT_ID: "mock-tidal-id",
  TIDAL_CLIENT_SECRET: "mock-tidal-secret",
};

const bases = () => ({
  DEEZER_API_BASE: `${origin}/deezer`,
  ITUNES_API_BASE: `${origin}/itunes`,
  SPOTIFY_API_BASE: `${origin}/spotify/v1`,
  SPOTIFY_ACCOUNTS_BASE: `${origin}/spotify-accounts`,
  SPOTIFY_OEMBED_BASE: `${origin}/spotify-oembed`,
  YOUTUBE_API_BASE: `${origin}/youtube/v3`,
  TIDAL_API_BASE: `${origin}/tidal/v2`,
  TIDAL_AUTH_BASE: `${origin}/tidal-auth/v1`,
});

/** Every store on (the keyed ones with the stand-in's dummy keys), or only the keyless ones. */
const setup = (keys = true): MusicProviders => {
  const providers = musicProviders({ ...bases(), ...(keys ? KEYS : {}) });
  if (!providers) throw new Error("lookup off");
  return providers;
};

const control = (path: string, body?: unknown) => fetch(`${origin}/__music/${path}`, body === undefined ? { method: "POST" } : { method: "POST", body: JSON.stringify(body) });

const ok = (outcome: ResolveOutcome) => {
  if (!outcome.ok) throw new Error(`lookup refused: ${outcome.error}`);
  return outcome.result;
};

const states = (outcome: ResolveOutcome) => Object.fromEntries(ok(outcome).stores.map((entry) => [entry.store, entry.state]));
const suggested = (outcome: ResolveOutcome) => ok(outcome).suggestions.map((entry) => [entry.platform, entry.how, entry.confidence]);

beforeAll(async () => {
  server = createServer((req, res) => {
    void handle(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(async () => {
  forgetMusicAnswers();
  await control("reset");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  return () => {
    vi.restoreAllMocks();
  };
});

describe("a song with its ISRC on every store", () => {
  it("is found by code everywhere from its Spotify link, and Anghami is left to the creator", async () => {
    const outcome = await resolveMusicLink({ url: "https://open.spotify.com/intl-de/track/0NachtstromTrack000001?si=abc" }, setup(), signal);
    const result = ok(outcome);
    expect(result.release).toEqual({
      title: "Nachtstrom",
      artist: "Mila Aurel",
      type: "track",
      kind: "single",
      releaseDate: "2024-03-01",
      cover: "https://i.scdn.co/image/ab67616d0000b2730f1e2d3c4b5a69788796a5b4",
      isrc: "DEA172400101",
      source: "spotify",
    });
    expect(result.suggestions).toEqual([
      { platform: "spotify", url: "https://open.spotify.com/track/0NachtstromTrack000001", how: "link", confidence: "high" },
      { platform: "applemusic", url: "https://music.apple.com/de/album/nachtstrom/1900000100?i=1900000101", how: "upc", confidence: "high" },
      { platform: "youtubemusic", url: "https://music.youtube.com/watch?v=Nchtstrm001", how: "name", confidence: "check" },
      { platform: "deezer", url: "https://www.deezer.com/track/900000101", how: "isrc", confidence: "high" },
      { platform: "tidal", url: "https://tidal.com/browse/track/900000101", how: "isrc", confidence: "high" },
    ]);
    expect(states(outcome)).toEqual({ spotify: "found", applemusic: "found", youtubemusic: "found", deezer: "found", tidal: "found", anghami: "manual" });
  });

  it("from its Deezer link: the cover comes from Deezer, re-served by our optimizer", async () => {
    const result = ok(await resolveMusicLink({ url: "https://www.deezer.com/de/track/900000101" }, setup(), signal));
    expect(result.release.cover).toBe("https://cdn-images.dzcdn.net/images/cover/0f1e2d3c4b5a69788796a5b4c3d2e1f0/1000x1000-000000-80-0-0.jpg");
    expect(result.suggestions.map((entry) => [entry.platform, entry.how])).toEqual([
      ["deezer", "link"],
      ["spotify", "isrc"],
      ["applemusic", "upc"],
      ["youtubemusic", "name"],
      ["tidal", "isrc"],
    ]);
  });

  it("asks nobody twice: the same link again is answered from memory", async () => {
    await resolveMusicLink({ url: "https://www.deezer.com/track/900000101" }, setup(), signal);
    const asked = requests.length;
    const again = await resolveMusicLink({ url: "https://www.deezer.com/track/900000101" }, setup(), signal);
    expect(again.ok).toBe(true);
    expect(requests.length).toBe(asked);
  });

  it("sends the stores only ids, codes, title and artist; YouTube's key is the only secret in an address", async () => {
    await resolveMusicLink({ url: "https://open.spotify.com/track/0NachtstromTrack000001", artist: "Mila Aurel" }, setup(), signal);
    const paths = (requests as readonly { store: string; path: string }[]).map((entry) => `${entry.store} ${entry.path}`);
    expect(paths).toContain("spotify /v1/tracks/0NachtstromTrack000001?market=DE");
    expect(paths).toContain("deezer /track/isrc:DEA172400101");
    expect(paths).toContain("itunes /lookup?upc=4260123456781&entity=song&country=de");
    expect(paths).toContain("tidal /v2/tracks?countryCode=DE&filter%5Bisrc%5D=DEA172400101");
    expect(paths.join("\n")).not.toMatch(/mock-|@|session|account/i);
    // No header that could say who asked: no address, no cookie, no referrer.
    expect((requests as readonly { identifying: string[] }[]).flatMap((entry) => entry.identifying)).toEqual([]);
  });
});

describe("an EP found by its barcode", () => {
  it("tries the barcode's other form (a leading zero) where a store keeps it so", async () => {
    const outcome = await resolveMusicLink({ url: "https://open.spotify.com/album/0GlaslandAlbum00000001" }, setup(), signal);
    const result = ok(outcome);
    expect(result.release).toMatchObject({ title: "Glasland", type: "album", kind: "ep", releaseDate: "2025-06-13", upc: "0196922000017" });
    expect(suggested(outcome)).toEqual([
      ["spotify", "link", "high"],
      ["applemusic", "upc", "high"],
      ["youtubemusic", "name", "check"],
      ["deezer", "upc", "high"],
      ["tidal", "upc", "high"],
    ]);
    const apple = result.suggestions.find((entry) => entry.platform === "applemusic");
    expect(apple?.url).toBe("https://music.apple.com/de/album/glasland/1900000200");
    expect(result.suggestions.find((entry) => entry.platform === "youtubemusic")?.url).toBe("https://music.youtube.com/playlist?list=OLAK5uy_mockGlasland0000000000000000000000");
  });

  it("from its Apple link: Apple's own \" - EP\" is not part of the title", async () => {
    const result = ok(await resolveMusicLink({ url: "https://music.apple.com/de/album/glasland/1900000200" }, setup(), signal));
    expect(result.release).toMatchObject({ title: "Glasland", kind: "ep", cover: "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/a1b2c3d4e5f60718293a4b5c6d7e8f90/source/600x600bb.jpg" });
    // Apple names no barcode: Deezer's, found by the exact name, is confirmed by Apple's own barcode lookup.
    expect(result.release.byName).toBeUndefined();
    expect(suggested({ ok: true, result })).toEqual([
      ["applemusic", "link", "high"],
      ["spotify", "upc", "high"],
      ["youtubemusic", "name", "check"],
      ["deezer", "upc", "high"],
      ["tidal", "upc", "high"],
    ]);
  });
});

describe("a song only found by its name", () => {
  it("is marked \"please check\" wherever only the name matched; TIDAL (codes only) has nothing", async () => {
    const outcome = await resolveMusicLink({ url: "https://www.deezer.com/track/900000301" }, setup(), signal);
    expect(suggested(outcome)).toEqual([
      ["deezer", "link", "high"],
      ["spotify", "name", "check"],
      ["applemusic", "name", "check"],
      ["youtubemusic", "name", "check"],
    ]);
    expect(states(outcome)).toMatchObject({ tidal: "notFound", anghami: "manual" });
  });

  it("from an Apple link whose barcode Apple does not confirm, everything stays \"please check\"", async () => {
    const outcome = await resolveMusicLink({ url: "https://music.apple.com/de/album/kupferlicht/1900000399?i=1900000301" }, setup(), signal);
    expect(ok(outcome).release.byName).toBe(true);
    expect(suggested(outcome)).toEqual([
      ["applemusic", "link", "high"],
      ["spotify", "name", "check"],
      ["youtubemusic", "name", "check"],
      ["deezer", "name", "check"],
    ]);
  });
});

describe("a song only one store has", () => {
  it("lists the others as searched and not found", async () => {
    const outcome = await resolveMusicLink({ url: "https://www.deezer.com/track/900000401" }, setup(), signal);
    expect(suggested(outcome)).toEqual([["deezer", "link", "high"]]);
    expect(states(outcome)).toEqual({ spotify: "notFound", applemusic: "notFound", youtubemusic: "notFound", deezer: "found", tidal: "notFound", anghami: "manual" });
  });
});

describe("without the keyed stores", () => {
  it("names Spotify, YouTube Music and TIDAL as off, never as searched", async () => {
    const outcome = await resolveMusicLink({ url: "https://www.deezer.com/track/900000101" }, setup(false), signal);
    expect(states(outcome)).toEqual({ spotify: "off", applemusic: "found", youtubemusic: "off", deezer: "found", tidal: "off", anghami: "manual" });
    expect(musicAvailability(setup(false))).toEqual({
      stores: [
        { store: "spotify", state: "off" },
        { store: "applemusic", state: "on" },
        { store: "youtubemusic", state: "off" },
        { store: "deezer", state: "on" },
        { store: "tidal", state: "off" },
        { store: "anghami", state: "manual" },
      ],
      // A Spotify link is still read, through its keyless oEmbed.
      sources: ["spotify", "applemusic", "deezer"],
    });
  });

  it("reads a Spotify link through oEmbed: the sheet's artist, a Deezer anchor, and everything to check", async () => {
    const outcome = await resolveMusicLink({ url: "https://open.spotify.com/track/0NachtstromTrack000001", artist: " Mila  Aurel " }, setup(false), signal);
    const result = ok(outcome);
    expect(result.release).toMatchObject({ title: "Nachtstrom", artist: "Mila Aurel", source: "spotify", byName: true, isrc: "DEA172400101", releaseDate: "2024-03-01" });
    expect(result.release.cover).toBe("https://i.scdn.co/image/ab67616d0000b2730f1e2d3c4b5a69788796a5b4");
    expect(suggested(outcome)).toEqual([
      ["spotify", "link", "high"],
      ["applemusic", "name", "check"],
      ["deezer", "name", "check"],
    ]);
  });

  it("asks for the artist when oEmbed names none and the sheet has none yet", async () => {
    expect(await resolveMusicLink({ url: "https://open.spotify.com/track/0NachtstromTrack000001" }, setup(false), signal)).toEqual({ ok: false, error: "needArtist", store: "spotify" });
  });

  it("says honestly that a YouTube Music or TIDAL link cannot be read without its key", async () => {
    expect(await resolveMusicLink({ url: "https://music.youtube.com/watch?v=Nchtstrm001" }, setup(false), signal)).toEqual({ ok: false, error: "sourceOff", store: "youtubemusic" });
    expect(await resolveMusicLink({ url: "https://tidal.com/browse/track/900000101" }, setup(false), signal)).toEqual({ ok: false, error: "sourceOff", store: "tidal" });
  });

  it("with Spotify's key, a YouTube Music link is read by its Topic channel's name", async () => {
    const outcome = await resolveMusicLink({ url: "https://music.youtube.com/watch?v=Nchtstrm001" }, setup(), signal);
    expect(ok(outcome).release).toMatchObject({ title: "Nachtstrom", artist: "Mila Aurel", source: "youtubemusic", byName: true });
    expect(suggested(outcome).map(([platform]) => platform)).toEqual(["youtubemusic", "spotify", "applemusic", "deezer", "tidal"]);
  });
});

describe("failures degrade to \"not found there\"", () => {
  it("one store over its quota finds nothing; the others are still found", async () => {
    await control("fail", { store: "deezer", quota: true, count: 5 });
    const outcome = await resolveMusicLink({ url: "https://open.spotify.com/track/0NachtstromTrack000001" }, setup(), signal);
    expect(states(outcome)).toMatchObject({ deezer: "notFound", applemusic: "found", tidal: "found" });
  });

  it("one slow store never holds up the others", async () => {
    await control("fail", { store: "itunes", delayMs: 400, count: 5 });
    const started = Date.now();
    const outcome = await resolveMusicLink({ url: "https://open.spotify.com/track/0NachtstromTrack000001" }, setup(), signal, { store: 150, total: 2000 });
    expect(Date.now() - started).toBeLessThan(380);
    expect(states(outcome)).toMatchObject({ applemusic: "notFound", deezer: "found", tidal: "found" });
  });

  it("a store answering 500 finds nothing", async () => {
    await control("fail", { store: "tidal", status: 500, count: 5 });
    const outcome = await resolveMusicLink({ url: "https://open.spotify.com/track/0NachtstromTrack000001" }, setup(), signal);
    expect(states(outcome)).toMatchObject({ tidal: "notFound", deezer: "found" });
  });

  it("the pasted link's own store failing is said as such (502), not as not found", async () => {
    await control("fail", { store: "deezer", status: 503, count: 5 });
    expect(await resolveMusicLink({ url: "https://www.deezer.com/track/900000101" }, setup(), signal)).toEqual({ ok: false, error: "failed", store: "deezer" });
  });

  it("a release its own store does not know is notFound", async () => {
    expect(await resolveMusicLink({ url: "https://www.deezer.com/track/123456" }, setup(), signal)).toEqual({ ok: false, error: "notFound", store: "deezer" });
    expect(await resolveMusicLink({ url: "https://open.spotify.com/track/0UnknownTrack000000001" }, setup(), signal)).toEqual({ ok: false, error: "notFound", store: "spotify" });
  });

  it("a link it cannot use asks no store at all", async () => {
    expect(await resolveMusicLink({ url: "https://spotify.link/AbCd" }, setup(), signal)).toEqual({ ok: false, error: "shortLink", store: "spotify" });
    expect(await resolveMusicLink({ url: "https://play.anghami.com/song/1" }, setup(), signal)).toEqual({ ok: false, error: "unsupportedLink", store: "anghami" });
    expect(await resolveMusicLink({ url: "https://open.spotify.com/artist/0MilaAurelArtist000001" }, setup(), signal)).toEqual({ ok: false, error: "notRelease", store: "spotify" });
    expect(requests).toHaveLength(0);
  });
});

describe("the switches", () => {
  it("MUSIC_LOOKUP=off turns every store off", () => {
    expect(musicProviders({ MUSIC_LOOKUP: "off" })).toBeNull();
    expect(musicProviders({ MUSIC_LOOKUP: " OFF " })).toBeNull();
  });

  it("keyless stores are on by default; keyed ones only with their key", () => {
    const providers = musicProviders({});
    expect(Object.keys(providers?.providers ?? {}).sort()).toEqual(["applemusic", "deezer"]);
    expect(providers?.oembed).not.toBeNull();
    expect(Object.keys(musicProviders({ SPOTIFY_CLIENT_ID: "id" })?.providers ?? {}).sort()).toEqual(["applemusic", "deezer"]);
    expect(Object.keys(musicProviders(KEYS)?.providers ?? {}).sort()).toEqual(["applemusic", "deezer", "spotify", "tidal", "youtubemusic"]);
  });

  it("a base address that is not the store's own switches that store off", () => {
    expect(Object.keys(musicProviders({ DEEZER_API_BASE: "https://deezer.example.com" })?.providers ?? {})).toEqual(["applemusic"]);
    // A stand-in on this machine only off Vercel.
    expect(Object.keys(musicProviders({ DEEZER_API_BASE: `${origin}/deezer`, VERCEL: "1" })?.providers ?? {})).toEqual(["applemusic"]);
    expect(Object.keys(musicProviders({ ITUNES_API_BASE: "http://itunes.apple.com" })?.providers ?? {})).toEqual(["deezer"]);
  });

  it("the services the Datenschutz names are exactly the ones asked, none in the demo or while off", () => {
    expect(musicStoresAsked({}, true)).toEqual(["deezer", "applemusic", "spotify"]);
    expect(musicStoresAsked(KEYS, true)).toEqual(["deezer", "applemusic", "spotify", "youtubemusic", "tidal"]);
    expect(musicStoresAsked({ ...KEYS, MUSIC_LOOKUP: "off" }, true)).toEqual([]);
    expect(musicStoresAsked(KEYS, false)).toEqual([]);
    // Without a key and with Spotify's oEmbed pointed at a stray host, Spotify is never asked.
    expect(musicStoresAsked({ SPOTIFY_OEMBED_BASE: "https://spotify.example.com" }, true)).toEqual(["deezer", "applemusic"]);
    expect(musicStoresAsked({ DEEZER_API_BASE: "https://deezer.example.com" }, true)).toEqual(["applemusic", "spotify"]);
  });
});
