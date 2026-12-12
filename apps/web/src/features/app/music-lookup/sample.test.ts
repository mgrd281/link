import { afterEach, describe, expect, it, vi } from "vitest";

import { asAvailability, asResult, createLiveMusicClient } from "./client";
import { createSampleMusicClient, SAMPLE_EP_URL, SAMPLE_SONG_URL, sampleLookup } from "./sample";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the demo's sample resolver (ADR 0123)", () => {
  it("answers its made-up links as a sample, without a cover and without any request", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const client = createSampleMusicClient(0);
    const song = await client.lookup(`${SAMPLE_SONG_URL}?si=demo`);
    expect(song.ok && song.value.sample).toBe(true);
    expect(song.ok && song.value.release.cover).toBeUndefined();
    expect(song.ok && song.value.suggestions.map((entry) => entry.platform)).toEqual(["spotify", "applemusic", "youtubemusic", "deezer", "tidal"]);
    const ep = await client.lookup("https://www.deezer.com/de/album/990000100");
    expect(ep.ok && ep.value.release.kind).toBe("ep");
    expect(await client.availability()).toMatchObject({ ok: true, value: { sample: true } });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses everything else as the route would, or as unknown to the demo", () => {
    expect(sampleLookup("https://spotify.link/x")).toEqual({ ok: false, error: "shortLink", store: "spotify" });
    expect(sampleLookup("https://open.spotify.com/track/0SomeOtherTrack0000001")).toEqual({ ok: false, error: "notFound", store: "spotify" });
    expect(sampleLookup(SAMPLE_EP_URL).ok).toBe(true);
  });
});

describe("the live client", () => {
  it("keeps only what it understands of an answer", () => {
    const result = asResult({
      release: { title: "Nachtstrom", artist: "Mila Aurel", type: "track", kind: "single", source: "deezer", cover: "http://insecure.example/x.jpg", releaseDate: "soon" },
      suggestions: [
        { platform: "deezer", url: "https://www.deezer.com/track/1", how: "link", confidence: "high" },
        { platform: "napster", url: "https://napster.example/1", how: "isrc", confidence: "high" },
        { platform: "spotify", url: "javascript:alert(1)", how: "name", confidence: "check" },
      ],
      stores: [{ store: "deezer", state: "found" }, { store: "x", state: "found" }],
    });
    expect(result).toEqual({
      release: { title: "Nachtstrom", artist: "Mila Aurel", type: "track", kind: "single", source: "deezer" },
      suggestions: [{ platform: "deezer", url: "https://www.deezer.com/track/1", how: "link", confidence: "high" }],
      stores: [{ store: "deezer", state: "found" }],
    });
    expect(asResult({ release: null })).toBeNull();
    expect(asAvailability({ stores: [{ store: "deezer", state: "on" }], sources: ["deezer", "x"] })).toEqual({ stores: [{ store: "deezer", state: "on" }], sources: ["deezer"] });
  });

  it("never throws: no session, no connection, a refusal", async () => {
    expect(await createLiveMusicClient(() => Promise.resolve(null)).lookup("https://www.deezer.com/track/1")).toEqual({ ok: false, error: "unauthorized" });
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    expect(await createLiveMusicClient(() => Promise.resolve("t")).lookup("https://www.deezer.com/track/1")).toEqual({ ok: false, error: "offline" });
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ ok: false, error: "needArtist", store: "spotify" }, { status: 400 })));
    expect(await createLiveMusicClient(() => Promise.resolve("t")).lookup("https://open.spotify.com/track/x")).toEqual({ ok: false, error: "needArtist", store: "spotify" });
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 404 })));
    expect(await createLiveMusicClient(() => Promise.resolve("t")).availability()).toEqual({ ok: false, error: "unavailable" });
  });

  it("sends the link and the sheet's artist, with the session's bearer", async () => {
    const seen: RequestInit[] = [];
    vi.stubGlobal("fetch", (_path: string, init: RequestInit) => {
      seen.push(init);
      return Promise.resolve(Response.json({ ok: false, error: "notFound" }, { status: 404 }));
    });
    await createLiveMusicClient(() => Promise.resolve("token")).lookup("https://www.deezer.com/track/1", "  Mila Aurel ");
    expect(seen[0]).toMatchObject({ method: "POST", body: JSON.stringify({ url: "https://www.deezer.com/track/1", artist: "Mila Aurel" }), headers: { Authorization: "Bearer token" }, cache: "no-store" });
  });
});
