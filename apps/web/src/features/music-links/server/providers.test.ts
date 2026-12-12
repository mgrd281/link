import { beforeEach, describe, expect, it, vi } from "vitest";

import appleLookupSong from "./__fixtures__/apple-lookup-song.json";
import appleSearchAlbum from "./__fixtures__/apple-search-album.json";
import deezerAlbum from "./__fixtures__/deezer-album.json";
import deezerNoData from "./__fixtures__/deezer-error-no-data.json";
import deezerQuota from "./__fixtures__/deezer-error-quota.json";
import deezerSearchTrack from "./__fixtures__/deezer-search-track.json";
import deezerTrack from "./__fixtures__/deezer-track.json";
import spotifyAlbum from "./__fixtures__/spotify-album.json";
import spotifyToken from "./__fixtures__/spotify-token.json";
import tidalAlbum from "./__fixtures__/tidal-album.json";
import youtubeSearch from "./__fixtures__/youtube-search.json";
import { createApple } from "./apple";
import { forgetMusicAnswers } from "./cache";
import { createDeezer } from "./deezer";
import { callJson, type Fetch, StoreFailed } from "./http";
import { appleTitle, isoDay, isrcOf, kindOf, sameArtist, sameName, upcVariants } from "./match";
import { createSpotify } from "./spotify";
import { createTidal } from "./tidal";
import { createYouTube } from "./youtube";

/**
 * Each store's module on its own (ADR 0123), with hand-written answers in the stores' real shapes (__fixtures__):
 * what they read, what they refuse, and that a strange answer is a failure, never a wrong release.
 */

interface Call {
  url: string;
  init: RequestInit;
}

/** A fetch answering the first route whose pattern matches the address; records every call. */
function fakeFetch(routes: [RegExp, () => Response | Promise<Response>][]) {
  const calls: Call[] = [];
  const fetcher: Fetch = (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find(([pattern]) => pattern.test(url));
    return Promise.resolve(route ? route[1]() : Response.json({ error: "no route" }, { status: 404 }));
  };
  return { calls, fetcher };
}

const ok = (body: unknown) => () => Response.json(body);
const context = () => ({ signal: new AbortController().signal, country: "de" });

beforeEach(() => {
  forgetMusicAnswers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  return () => {
    vi.restoreAllMocks();
  };
});

describe("names across stores", () => {
  it("compares names exactly after small, predictable clean-ups", () => {
    expect(sameName("Nachtstrom", " nachtstrom ")).toBe(true);
    expect(sameName("Don’t Stop", "Don't Stop")).toBe(true);
    expect(sameName("Nacht – Strom", "Nacht - Strom")).toBe(true);
    expect(sameName("Nachtstrom", "Nachtstrom (Remix)")).toBe(false);
    expect(sameName("", "")).toBe(false);
  });

  it("finds the artist first in a list of artists, never a longer or another name", () => {
    expect(sameArtist("Mila Aurel, Jonas Berg", "Mila Aurel")).toBe(true);
    expect(sameArtist("Mila Aurel feat. Jonas Berg", "mila aurel")).toBe(true);
    expect(sameArtist("Mila Aurel & Jonas Berg", "Mila Aurel")).toBe(true);
    expect(sameArtist("Jonas Berg, Mila Aurel", "Mila Aurel")).toBe(false);
    expect(sameArtist("Mila Aurelia", "Mila Aurel")).toBe(false);
    expect(sameArtist("Florence and the Machine", "Florence")).toBe(false);
  });

  it("reads Apple's single and EP suffixes, days, codes and kinds", () => {
    expect(appleTitle("Glasland - EP")).toEqual({ title: "Glasland", kind: "ep" });
    expect(appleTitle("Nachtstrom - Single")).toEqual({ title: "Nachtstrom", kind: "single" });
    expect(appleTitle("Rest - Of - Me")).toEqual({ title: "Rest - Of - Me" });
    expect(isoDay("2024-03-01T12:00:00Z")).toBe("2024-03-01");
    expect(isoDay("0000-00-00")).toBeUndefined();
    expect(isoDay("2024-02-30")).toBeUndefined();
    expect(isoDay("2024")).toBeUndefined();
    expect(isrcOf("dea17-24-00101")).toBe("DEA172400101");
    expect(isrcOf("not a code")).toBeUndefined();
    expect(upcVariants("0196922000017")).toEqual(["0196922000017", "196922000017"]);
    expect(upcVariants("196922000017")).toEqual(["196922000017", "0196922000017"]);
    expect(kindOf("single", 5)).toBe("ep");
    expect(kindOf("single", 2)).toBe("single");
    expect(kindOf("EP")).toBe("ep");
    expect(kindOf("compile")).toBe("album");
  });
});

describe("one request to a store", () => {
  const call = (fetcher: Fetch, extra: { timeoutMs?: number; revalidate?: number } = {}) =>
    callJson(new URL("https://api.deezer.com/track/1"), { store: "deezer", fetch: fetcher, signal: new AbortController().signal, ...extra });

  it("sends nothing about the creator: no cookies, no referrer, no forwarded address, no redirects", async () => {
    const { calls, fetcher } = fakeFetch([[/./, ok({})]]);
    await call(fetcher);
    const [first] = calls;
    expect(first?.init).toMatchObject({ method: "GET", redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
    expect(Object.keys(first?.init.headers ?? {})).toEqual(["Accept"]);
  });

  it("lets Next's data cache keep a keyless answer only when asked to", async () => {
    const { calls, fetcher } = fakeFetch([[/./, ok({})]]);
    await call(fetcher, { revalidate: 86_400 });
    expect(calls[0]?.init).toMatchObject({ next: { revalidate: 86_400 } });
    expect(calls[0]?.init.cache).toBeUndefined();
  });

  it.each([
    [429, "rateLimited"],
    [401, "unauthorized"],
    [403, "unauthorized"],
    [500, "upstream"],
  ])("HTTP %i → %s", async (status, code) => {
    const { fetcher } = fakeFetch([[/./, () => new Response("{}", { status })]]);
    await expect(call(fetcher)).rejects.toMatchObject({ code });
  });

  it("a 404 is no such release, not a failure", async () => {
    const { fetcher } = fakeFetch([[/./, () => new Response("{}", { status: 404 })]]);
    await expect(call(fetcher)).resolves.toBeNull();
  });

  it("refuses a huge answer and one that is no JSON", async () => {
    const huge = fakeFetch([[/./, () => new Response("x".repeat(1_100_000))]]);
    await expect(call(huge.fetcher)).rejects.toMatchObject({ code: "tooLarge" });
    const html = fakeFetch([[/./, () => new Response("<html>")]]);
    await expect(call(html.fetcher)).rejects.toMatchObject({ code: "upstream" });
  });

  it("gives up after its time limit", async () => {
    const slow: Fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    await expect(call(slow, { timeoutMs: 20 })).rejects.toMatchObject({ code: "timeout" });
  });
});

describe("Deezer", () => {
  const base = "https://api.deezer.com";

  it("reads a track: its ISRC, its day, its cover, and its album's barcode", async () => {
    const { fetcher } = fakeFetch([
      [/\/track\/900000101$/, ok(deezerTrack)],
      [/\/album\/900000100$/, ok({ ...deezerAlbum, id: 900000100, upc: "4260123456781" })],
    ]);
    const release = await createDeezer({ base, fetch: fetcher }).read?.({ store: "deezer", type: "track", id: "900000101" }, context());
    expect(release).toEqual({
      title: "Nachtstrom",
      artist: "Mila Aurel",
      type: "track",
      kind: "single",
      url: "https://www.deezer.com/track/900000101",
      releaseDate: "2024-03-01",
      cover: "https://cdn-images.dzcdn.net/images/cover/0f1e2d3c4b5a69788796a5b4c3d2e1f0/1000x1000-000000-80-0-0.jpg",
      isrc: "DEA172400101",
      albumUpc: "4260123456781",
    });
  });

  it("reads an album: an EP by its number of songs, no day when Deezer has none", async () => {
    const { fetcher } = fakeFetch([[/\/album\/900000200$/, ok(deezerAlbum)]]);
    const release = await createDeezer({ base, fetch: fetcher }).read?.({ store: "deezer", type: "album", id: "900000200" }, context());
    expect(release).toMatchObject({ title: "Glasland", kind: "ep", upc: "196922000017" });
    expect(release?.releaseDate).toBeUndefined();
    expect(release?.cover).toMatch(/^https:\/\/e-cdns-images\.dzcdn\.net\//);
  });

  it("answers \"no data\" (HTTP 200, code 800) as not there, and the quota error (code 4) as a failure", async () => {
    const none = fakeFetch([[/./, ok(deezerNoData)]]);
    await expect(createDeezer({ base, fetch: none.fetcher }).read?.({ store: "deezer", type: "track", id: "1" }, context())).resolves.toBeNull();
    const quota = fakeFetch([[/./, ok(deezerQuota)]]);
    // "Not there" is remembered for a while; a failure is not, so the next try asks again.
    await expect(createDeezer({ base, fetch: quota.fetcher }).read?.({ store: "deezer", type: "track", id: "2" }, context())).rejects.toMatchObject({ code: "rateLimited" });
    await expect(createDeezer({ base, fetch: none.fetcher }).read?.({ store: "deezer", type: "track", id: "2" }, context())).resolves.toBeNull();
  });

  it("refuses an answer in a strange shape instead of guessing", async () => {
    const { fetcher } = fakeFetch([[/./, ok({ id: "x", name: "Nachtstrom" })]]);
    await expect(createDeezer({ base, fetch: fetcher }).read?.({ store: "deezer", type: "track", id: "1" }, context())).rejects.toMatchObject({ code: "upstream" });
  });

  it("finds by ISRC first, then by the exact name among search results (not the remix, not the other artist)", async () => {
    const { calls, fetcher } = fakeFetch([
      [/\/track\/isrc:/, ok(deezerNoData)],
      [/\/search\/track/, ok(deezerSearchTrack)],
    ]);
    const match = await createDeezer({ base, fetch: fetcher }).find({ type: "track", title: "Nachtstrom", artist: "Mila Aurel", isrc: "DEA172400101" }, context());
    expect(match).toEqual({ url: "https://www.deezer.com/track/900000101", how: "name", ref: { store: "deezer", type: "track", id: "900000101" } });
    expect(calls.map((entry) => decodeURIComponent(new URL(entry.url).pathname + new URL(entry.url).search))).toEqual([
      "/track/isrc:DEA172400101",
      '/search/track?q=artist:"Mila Aurel" track:"Nachtstrom"&limit=10',
    ]);
  });
});

describe("Apple", () => {
  const base = "https://itunes.apple.com";

  it("reads a song: no affiliate parameters, the 600 px artwork, the album it is on", async () => {
    const { calls, fetcher } = fakeFetch([[/\/lookup\?/, ok(appleLookupSong)]]);
    const release = await createApple({ base, fetch: fetcher }).read?.({ store: "applemusic", type: "track", id: "1900000101", country: "at" }, context());
    expect(release).toEqual({
      title: "Nachtstrom",
      artist: "Mila Aurel",
      type: "track",
      kind: "single",
      url: "https://music.apple.com/de/album/nachtstrom/1900000100?i=1900000101",
      releaseDate: "2024-03-01",
      cover: "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/0f/1e/2d/source/600x600bb.jpg",
      albumId: "1900000100",
    });
    // The link's own storefront, and Next's shared cache for a day.
    expect(new URL(calls[0]?.url ?? "").searchParams.get("country")).toBe("at");
    expect(calls[0]?.init).toMatchObject({ next: { revalidate: 86_400 } });
  });

  it("finds an album by name: skips the deluxe edition and a broken entry, drops \" - EP\"", async () => {
    const { fetcher } = fakeFetch([[/\/search\?/, ok(appleSearchAlbum)]]);
    const match = await createApple({ base, fetch: fetcher }).find({ type: "album", title: "Glasland", artist: "Mila Aurel" }, context());
    expect(match).toEqual({ url: "https://music.apple.com/de/album/glasland/1900000200", how: "name" });
  });

  it("never searches by name without an artist", async () => {
    const { calls, fetcher } = fakeFetch([]);
    expect(await createApple({ base, fetch: fetcher }).find({ type: "track", title: "Nachtstrom", artist: " " }, context())).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe("Spotify", () => {
  const options = (fetcher: Fetch) => ({ api: "https://api.spotify.com/v1", accounts: "https://accounts.spotify.com", clientId: "id", clientSecret: "secret", fetch: fetcher });

  it("asks for one token with the client credentials and keeps it", async () => {
    const { calls, fetcher } = fakeFetch([
      [/\/api\/token$/, ok(spotifyToken)],
      [/\/albums\//, ok(spotifyAlbum)],
    ]);
    const spotify = createSpotify(options(fetcher));
    const release = await spotify.read?.({ store: "spotify", type: "album", id: "0GlaslandAlbum00000001" }, context());
    forgetMusicAnswers();
    await spotify.read?.({ store: "spotify", type: "album", id: "0GlaslandAlbum00000001" }, context());
    const tokenCalls = calls.filter((entry) => entry.url.endsWith("/api/token"));
    expect(tokenCalls).toHaveLength(1);
    expect(tokenCalls[0]?.init).toMatchObject({ method: "POST", body: "grant_type=client_credentials", headers: { Authorization: `Basic ${Buffer.from("id:secret").toString("base64")}` } });
    expect(calls.filter((entry) => entry.url.includes("/albums/")).every((entry) => (entry.init.headers as Record<string, string>).Authorization === "Bearer BQ-mock-token")).toBe(true);
    // A year alone is no release day; four or more songs on a "single" make an EP; only a cover our optimizer re-serves.
    expect(release).toMatchObject({ title: "Glasland", kind: "ep", upc: "0196922000017", cover: "https://i.scdn.co/image/ab67616d0000b273a1b2c3d4e5f60718293a4b5c" });
    expect(release?.releaseDate).toBeUndefined();
  });

  it("forgets a token Spotify no longer takes", async () => {
    let albums = 0;
    const { calls, fetcher } = fakeFetch([
      [/\/api\/token$/, ok(spotifyToken)],
      [
        /\/albums\//,
        () => {
          albums += 1;
          return albums === 1 ? new Response("{}", { status: 401 }) : Response.json(spotifyAlbum);
        },
      ],
    ]);
    const spotify = createSpotify(options(fetcher));
    await expect(spotify.read?.({ store: "spotify", type: "album", id: "0GlaslandAlbum00000001" }, context())).rejects.toMatchObject({ code: "unauthorized" });
    await spotify.read?.({ store: "spotify", type: "album", id: "0GlaslandAlbum00000001" }, context());
    expect(calls.filter((entry) => entry.url.endsWith("/api/token"))).toHaveLength(2);
  });

  it("a refused token is a failure, never a guess", async () => {
    const { fetcher } = fakeFetch([[/\/api\/token$/, () => Response.json({ error: "invalid_client" }, { status: 400 })]]);
    await expect(createSpotify(options(fetcher)).find({ type: "track", title: "Nachtstrom", artist: "Mila Aurel", isrc: "DEA172400101" }, context())).rejects.toBeInstanceOf(StoreFailed);
  });
});

describe("YouTube Music", () => {
  it("takes only the artist's own Topic channel and the exact title (not a fan upload, not the live take)", async () => {
    const { calls, fetcher } = fakeFetch([[/\/search\?/, ok(youtubeSearch)]]);
    const match = await createYouTube({ base: "https://www.googleapis.com/youtube/v3", key: "k", fetch: fetcher }).find({ type: "track", title: "Nachtstrom", artist: "Mila Aurel" }, context());
    expect(match).toEqual({ url: "https://music.youtube.com/watch?v=Nchtstrm001", how: "name" });
    expect(new URL(calls[0]?.url ?? "").searchParams.get("type")).toBe("video");
  });
});

describe("TIDAL", () => {
  it("reads an album with its barcode and kind, and searches by codes only", async () => {
    const { calls, fetcher } = fakeFetch([
      [/\/oauth2\/token$/, ok({ access_token: "t", expires_in: 86_400 })],
      [/\/albums\/900000200/, ok(tidalAlbum)],
    ]);
    const tidal = createTidal({ api: "https://openapi.tidal.com/v2", auth: "https://auth.tidal.com/v1", clientId: "id", clientSecret: "secret", fetch: fetcher });
    expect(await tidal.read?.({ store: "tidal", type: "album", id: "900000200" }, context())).toEqual({
      title: "Glasland",
      artist: "Mila Aurel",
      type: "album",
      kind: "ep",
      url: "https://tidal.com/browse/album/900000200",
      upc: "196922000017",
      releaseDate: "2025-06-13",
    });
    expect(await tidal.find({ type: "track", title: "Nachtstrom", artist: "Mila Aurel" }, context())).toBeNull();
    expect(calls.filter((entry) => !entry.url.endsWith("/oauth2/token"))).toHaveLength(1);
  });
});
