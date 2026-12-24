import type { Page } from "@linkyo/blocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** H3.4: the server's copy. Storage's own API only; one refused picture stops the whole step. */
const state = vi.hoisted(() => ({ copy: vi.fn<(bucket: string, from: string, to: string) => Promise<{ error: unknown }>>() }));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({ storage: { from: (bucket: string) => ({ copy: (from: string, to: string) => state.copy(bucket, from, to) }) } }),
}));

const { copyInMedia, movePicturesOnServer } = await import("./pictures");

const PROJECT = "https://abcd.supabase.co";
const stored = (path: string) => `${PROJECT}/storage/v1/object/public/media/${path}`;
const pages = (...images: string[]) => ({
  de: {
    profile: { username: "mira", displayName: "Mira", bio: "", avatar: { src: "", alt: "" }, verified: false, locale: "de" },
    blocks: [{ id: "g", type: "gallery", visible: true, highlight: false, images: images.map((src) => ({ src, alt: "" })) }],
  } as Page,
});
const mine = (path: string) => path.startsWith("member/");

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", PROJECT);
  state.copy.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the server's picture copy", () => {
  it("copies in the media bucket and rewrites the address", async () => {
    expect(await copyInMedia("member/a.jpg", "prepared/mira/a.jpg")).toBe("done");
    expect(state.copy).toHaveBeenCalledWith("media", "member/a.jpg", "prepared/mira/a.jpg");
    const moved = await movePicturesOnServer(pages(stored("member/b.jpg")), "prepared/mira/", mine);
    expect(JSON.stringify(moved)).toContain("media/prepared/mira/b.jpg");
  });

  it.each([{ status: 403 }, { status: 429 }, { status: 500 }])("answers null when one copy is refused (%o)", async (error) => {
    state.copy.mockImplementation((_bucket, from) => Promise.resolve({ error: from.endsWith("b.jpg") ? error : null }));
    expect(await movePicturesOnServer(pages(stored("member/a.jpg"), stored("member/b.jpg")), "prepared/mira/", mine)).toBeNull();
  });

  it("goes on past a picture that is not there any more", async () => {
    state.copy.mockResolvedValue({ error: { status: 400, statusCode: "404" } });
    expect(JSON.stringify(await movePicturesOnServer(pages(stored("member/a.jpg")), "prepared/mira/", mine))).toContain("media/member/a.jpg");
  });
});
