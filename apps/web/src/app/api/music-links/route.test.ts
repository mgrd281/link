import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { handle, requests } from "../../../../e2e/mocks/music.handler.mjs";

import { forgetMusicAnswers } from "@/features/music-links/server/cache";

/**
 * /api/music-links (ADR 0123): sign-in, the limits, the off switch, the body, and the answers, against the local
 * stand-in (e2e/mocks/music.handler.mjs) on an ephemeral loopback port. Sign-in is stubbed: the bearer token is the
 * account id. Nothing here leaves the machine.
 */

const state = vi.hoisted(() => ({ enabled: true }));

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
}));
vi.mock("@/lib/server/user", () => ({
  requireUser: (request: Request) => {
    const account = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
    return Promise.resolve(
      account ? { user: { id: account, email: "mira@example.com" }, db: {} } : Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } }),
    );
  },
}));

const route = await import("./route");

let server: Server;
let origin = "";
let run = 0;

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

beforeEach(() => {
  // Each test in its own hour: no limit window of one reaches the next.
  run += 1;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-12-12T00:00:00Z") + run * 3_600_000);
  state.enabled = true;
  forgetMusicAnswers();
  requests.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.stubEnv("DEEZER_API_BASE", `${origin}/deezer`);
  vi.stubEnv("ITUNES_API_BASE", `${origin}/itunes`);
  vi.stubEnv("SPOTIFY_OEMBED_BASE", `${origin}/spotify-oembed`);
  vi.stubEnv("SPOTIFY_CLIENT_ID", "");
  vi.stubEnv("YOUTUBE_API_KEY", "");
  vi.stubEnv("TIDAL_CLIENT_ID", "");
  vi.stubEnv("MUSIC_LOOKUP", "");
  vi.stubEnv("VERCEL", "");
  return () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  };
});

const post = (body: unknown, { account = "creator-1", from = "203.0.113.7" }: { account?: string | null; from?: string } = {}) =>
  route.POST(
    new Request("http://localhost/api/music-links", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": from, ...(account ? { authorization: `Bearer ${account}` } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const get = (account: string | null = "creator-1") =>
  route.GET(new Request("http://localhost/api/music-links", { headers: account ? { authorization: `Bearer ${account}` } : {} }));

describe("who may ask", () => {
  it("is not there in a demo build (the sheet uses its sample)", async () => {
    state.enabled = false;
    expect((await post({ url: "https://www.deezer.com/track/900000101" })).status).toBe(404);
    expect((await get()).status).toBe(404);
  });

  it("needs a signed-in creator", async () => {
    const response = await post({ url: "https://www.deezer.com/track/900000101" }, { account: null });
    expect(response.status).toBe(401);
    expect((await get(null)).status).toBe(401);
    expect(requests).toHaveLength(0);
  });
});

describe("the answers", () => {
  it("names the stores it searches; never one without its key", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      ok: true,
      stores: [
        { store: "spotify", state: "off" },
        { store: "applemusic", state: "on" },
        { store: "youtubemusic", state: "off" },
        { store: "deezer", state: "on" },
        { store: "tidal", state: "off" },
        { store: "anghami", state: "manual" },
      ],
      sources: ["spotify", "applemusic", "deezer"],
    });
    expect(requests).toHaveLength(0);
  });

  it("finds the release on the other stores", async () => {
    const response = await post({ url: "https://www.deezer.com/track/900000101", artist: "Mila Aurel" });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; release: { title: string }; suggestions: { platform: string; how: string }[] };
    expect(body.ok).toBe(true);
    expect(body.release.title).toBe("Nachtstrom");
    expect(body.suggestions.map((entry) => `${entry.platform}:${entry.how}`)).toEqual(["deezer:link", "applemusic:upc"]);
  });

  it.each([
    [{ url: "https://spotify.link/AbCd" }, 400, { ok: false, error: "shortLink", store: "spotify" }],
    [{ url: "https://play.anghami.com/song/1" }, 400, { ok: false, error: "unsupportedLink", store: "anghami" }],
    [{ url: "https://open.spotify.com/track/0NachtstromTrack000001" }, 400, { ok: false, error: "needArtist", store: "spotify" }],
    [{ url: "https://tidal.com/browse/track/900000101" }, 400, { ok: false, error: "sourceOff", store: "tidal" }],
    [{ url: "https://www.deezer.com/track/123" }, 404, { ok: false, error: "notFound", store: "deezer" }],
    [{ url: "" }, 400, { ok: false, error: "invalid" }],
    [{ link: "https://www.deezer.com/track/900000101" }, 400, { ok: false, error: "invalid" }],
    [{ url: "https://www.deezer.com/track/900000101", artist: "x".repeat(121) }, 400, { ok: false, error: "invalid" }],
    ["not json", 400, { ok: false, error: "invalid" }],
    [`{"url":"${"x".repeat(5000)}"}`, 400, { ok: false, error: "invalid" }],
  ])("%j → %i", async (body, status, answer) => {
    const response = await post(body);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(answer);
  });

  it("says when the release's own store did not answer (502)", async () => {
    await fetch(`${origin}/__music/fail`, { method: "POST", body: JSON.stringify({ store: "deezer", status: 500, count: 3 }) });
    const response = await post({ url: "https://www.deezer.com/track/900000101" });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ ok: false, error: "failed", store: "deezer" });
    await fetch(`${origin}/__music/reset`, { method: "POST" });
  });
});

describe("the switch and the limits", () => {
  it("MUSIC_LOOKUP=off: 503 and no store is asked", async () => {
    vi.stubEnv("MUSIC_LOOKUP", "off");
    const response = await post({ url: "https://www.deezer.com/track/900000101" });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: "unavailable" });
    expect((await get()).status).toBe(503);
    expect(requests).toHaveLength(0);
  });

  it("20 lookups per account in 10 minutes, from any address", async () => {
    for (let n = 0; n < 20; n += 1) expect((await post({ url: "https://spotify.link/x" }, { account: "busy", from: `198.51.100.${String(n)}` })).status).toBe(400);
    const refused = await post({ url: "https://spotify.link/x" }, { account: "busy", from: "198.51.100.99" });
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(await refused.json()).toEqual({ ok: false, error: "rateLimited" });
    // Another creator goes on.
    expect((await post({ url: "https://spotify.link/x" }, { account: "calm" })).status).toBe(400);
  });

  it("40 lookups per address in 10 minutes, whoever is signed in", async () => {
    for (let n = 0; n < 40; n += 1) expect((await post({ url: "https://spotify.link/x" }, { account: `creator-${String(n)}`, from: "192.0.2.1" })).status).toBe(400);
    expect((await post({ url: "https://spotify.link/x" }, { account: "creator-new", from: "192.0.2.1" })).status).toBe(429);
    expect((await post({ url: "https://spotify.link/x" }, { account: "creator-new", from: "192.0.2.2" })).status).toBe(400);
  });
});
