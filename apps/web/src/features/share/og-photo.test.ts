import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ogCard, ogProjectCard } from "./og-card";
import { cardPhoto, LATE } from "./og-photo";

/**
 * A card under /u is drawn once and kept for everybody (app/u/[username]/opengraph-image.tsx). Drawn while the photo's server
 * did not answer it showed the initials to every service that asked in that minute, and those keep a picture for weeks.
 */
const STORAGE = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/media/u1/me.png";
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const picture = (init: ResponseInit = {}, body: Uint8Array<ArrayBuffer> = PNG) => new Response(body, { headers: { "content-type": "image/png" }, ...init });
const asked = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co");
  asked.mockReset();
  vi.stubGlobal("fetch", asked);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("a creator's photo for their card", () => {
  it("comes as data, so nobody who opens the card asks its server", async () => {
    asked.mockResolvedValueOnce(picture());
    expect(await cardPhoto(STORAGE)).toMatch(/^data:image\/png;base64,/);
  });

  it.each([
    ["not there (404)", () => picture({ status: 404 })],
    ["not ours to see (403)", () => picture({ status: 403 })],
    ["Storage's word for a missing file (400)", () => picture({ status: 400 })],
    ["moved, maybe off the list", () => new Response(null, { status: 302, headers: { location: "https://example.com/me.png" } })],
    ["a type no card can draw", () => picture({ headers: { "content-type": "image/webp" } })],
    ["too large", () => picture({ headers: { "content-type": "image/png", "content-length": "9000000" } })],
    ["not what it says it is", () => picture({}, Uint8Array.from([1, 2, 3]))],
  ])("is none for a reason that stays: %s", async (_what, answer) => {
    asked.mockResolvedValueOnce(answer());
    expect(await cardPhoto(STORAGE)).toBeNull();
    expect(asked).toHaveBeenCalledOnce();
  });

  it("is none, and nobody is asked, where the address is not on the list", async () => {
    for (const src of ["https://example.com/me.png", "http://i.ytimg.com/vi/x/hqdefault.jpg", "https://", "nonsense"]) expect(await cardPhoto(src), src).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });

  const PASSING: [string, () => Promise<Response>][] = [
    ["no connection", () => Promise.reject(new TypeError("fetch failed"))],
    ["no answer in five seconds", () => Promise.reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"))],
    ["the connection ended in the middle", () => Promise.resolve(new Response(new ReadableStream({ start: (body) => { body.error(new TypeError("terminated")); } }), { headers: { "content-type": "image/png" } }))],
    ...[408, 429, 500, 502, 503, 504, 544].map((status): [string, () => Promise<Response>] => [`its server says ${String(status)}`, () => Promise.resolve(picture({ status }))]),
  ];

  it.each(PASSING)("is late, not none, for a reason that passes: %s", async (_what, answer) => {
    asked.mockImplementation(answer);
    expect(await cardPhoto(STORAGE)).toBe(LATE);
  });
});

describe("a card that is kept is never drawn without a photo that is only late", () => {
  const image = { src: STORAGE, alt: "" };
  const page = { profile: { username: "juna", displayName: "Juna", bio: "", avatar: image, verified: false, locale: "de" as const }, blocks: [] };
  const project = { id: "p1", type: "project" as const, slug: "arbeit", title: "Arbeit", summary: "Eine Arbeit.", cover: image, visible: true, highlight: false };

  it.each([
    ["the page's", async (kept: boolean) => ogCard({ page, theme: await look(), address: "linkyo.app/juna", kept })],
    ["a project's", async (kept: boolean) => ogProjectCard({ page, project, theme: await look(), address: "linkyo.app/juna/arbeit", kept })],
  ])("%s", async (_what, draw) => {
    asked.mockImplementation(() => Promise.resolve(picture({ status: 503 })));
    // Thrown: Next answers this request with an error, stores nothing and leaves an older good card where it is.
    await expect(draw(true)).rejects.toThrow("photo");
    // A card drawn into the build has nobody to ask again: the initials, as before.
    expect((await draw(false)).status).toBe(200);
    // One that stays away has the initials either way.
    asked.mockImplementation(() => Promise.resolve(picture({ status: 404 })));
    expect((await draw(true)).status).toBe(200);
  });
});

async function look() {
  const { resolveCreatorTheme } = await import("@linkyo/tokens/creator");
  return resolveCreatorTheme({ template: "nocturne" }, { rtlScript: false });
}
