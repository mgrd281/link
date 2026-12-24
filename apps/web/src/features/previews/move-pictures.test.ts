import type { Page } from "@linkyo/blocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { copyVerdict, movePictures, type Copied } from "./move-pictures";

const PROJECT = "https://abcd.supabase.co";
const stored = (path: string) => `${PROJECT}/storage/v1/object/public/media/${path}`;

const page = (locale: "de" | "en" | "ar", avatar: string, images: string[]): Page => ({
  profile: { username: "mira", displayName: "Mira", bio: "", avatar: { src: avatar, alt: "" }, verified: false, locale },
  blocks: [{ id: "g", type: "gallery", visible: true, highlight: false, images: images.map((src) => ({ src, alt: "" })) }],
});
const sources = (value: Page | undefined) => {
  const gallery = value?.blocks[0];
  return [value?.profile.avatar.src, ...(gallery?.type === "gallery" ? gallery.images.map((image) => image.src) : [])];
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", PROJECT);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("copyVerdict", () => {
  it("takes no error and \"exists already\" for done, in either field", () => {
    expect(copyVerdict(null)).toBe("done");
    expect(copyVerdict({ status: 409 })).toBe("done");
    expect(copyVerdict({ status: 400, statusCode: "409" })).toBe("done");
  });

  it("takes \"not there\" for gone, in either field", () => {
    expect(copyVerdict({ status: 404 })).toBe("gone");
    expect(copyVerdict({ status: 400, statusCode: "404" })).toBe("gone");
  });

  it("gives up no picture for anything else", () => {
    for (const error of [{ status: 403 }, { status: 429 }, { status: 500 }, { statusCode: "Timeout" }, {}]) expect(copyVerdict(error), JSON.stringify(error)).toBe("failed");
  });
});

describe("movePictures", () => {
  const mine = (path: string) => path.startsWith("member/");

  it("copies a picture that stands in three languages once, and rewrites each", async () => {
    const copy = vi.fn(() => Promise.resolve<Copied>("done"));
    const src = stored("member/2026/a.jpg");
    const out = await movePictures({ de: page("de", src, [src]), en: page("en", src, []), ar: page("ar", src, [src]) }, "prepared/mira/", mine, copy);
    expect(copy.mock.calls).toEqual([["member/2026/a.jpg", "prepared/mira/a.jpg"]]);
    expect(out.left).toEqual([]);
    for (const locale of ["de", "en", "ar"] as const) for (const source of sources(out.pages[locale])) expect(source).toBe(stored("prepared/mira/a.jpg"));
  });

  it("keeps the address of one that is gone, and of one that failed, which it names", async () => {
    const out = await movePictures(
      { de: page("de", stored("member/2026/gone.jpg"), [stored("member/2026/refused.jpg"), stored("member/2026/ok.jpg"), stored("member/2026/thrown.jpg")]) },
      "prepared/mira/",
      mine,
      (from) => {
        if (from.endsWith("thrown.jpg")) return Promise.reject(new Error("offline"));
        return Promise.resolve(from.endsWith("gone.jpg") ? "gone" : from.endsWith("refused.jpg") ? "failed" : "done");
      },
    );
    expect(sources(out.pages.de)).toEqual([stored("member/2026/gone.jpg"), stored("member/2026/refused.jpg"), stored("prepared/mira/ok.jpg"), stored("member/2026/thrown.jpg")]);
    expect(out.left.sort()).toEqual(["member/2026/refused.jpg", "member/2026/thrown.jpg"]);
  });

  it("leaves foreign and bundled pictures, a path with .. and what is not asked for", async () => {
    const copy = vi.fn(() => Promise.resolve<Copied>("done"));
    const images = ["https://evil.example/storage/v1/object/public/media/member/a.jpg", "sample:mila-hero", stored("member/../other/a.jpg"), stored("member//a.jpg"), stored("other/2026/a.jpg"), stored("prepared/mira/a.jpg")];
    const input = { de: page("de", "none:", images) };
    const out = await movePictures(input, "prepared/mira/", (path) => path.startsWith("member/") || path.startsWith("prepared/"), copy);
    expect(copy).not.toHaveBeenCalled();
    expect(out.pages).toEqual(input);
  });

  it("drops a query from the address it rewrites", async () => {
    const out = await movePictures({ de: page("de", `${stored("member/2026/a.jpg")}?v=2`, []) }, "prepared/mira/", mine, () => Promise.resolve("done"));
    expect(sources(out.pages.de)[0]).toBe(stored("prepared/mira/a.jpg"));
  });
});
