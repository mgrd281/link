import { describe, expect, it } from "vitest";

import { remoteImageProps } from "./dashboard-image";
import { plainImageSrc, resolveMedia } from "./media";

describe("an address a plain <img> can load", () => {
  it("resolves a sample picture's key to its file", () => {
    const src = plainImageSrc("sample:mila-avatar");
    expect(src).toBeTruthy();
    expect(src).not.toMatch(/^sample:/);
  });

  it("keeps a real address and gives nothing for an unknown key (the avatar then shows initials)", () => {
    expect(plainImageSrc("https://example.supabase.co/storage/v1/object/public/media/a.webp")).toBe("https://example.supabase.co/storage/v1/object/public/media/a.webp");
    expect(plainImageSrc("sample:no-such-picture")).toBeUndefined();
  });
});

describe("a remote picture in the dashboard", () => {
  it("sends a platform's picture through our optimizer, so the creator's browser never asks the platform", () => {
    expect(remoteImageProps("https://i.ytimg.com/vi/abc/hqdefault.jpg")).toEqual({});
    expect(remoteImageProps("https://cdn-images.dzcdn.net/images/cover/x/500x500.jpg")).toEqual({});
  });

  it("shows any other address as it is, without a referrer", () => {
    expect(remoteImageProps("https://media.example.com/m/a.jpg")).toEqual({ unoptimized: true, referrerPolicy: "no-referrer" });
  });

  it("needs nothing for a sample picture or a data: preview", () => {
    expect(remoteImageProps(resolveMedia("sample:mix-01"))).toEqual({});
    expect(remoteImageProps("data:image/png;base64,AAAA")).toEqual({});
  });
});
