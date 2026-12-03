import { MEDIA_KIT_SEGMENT } from "@linkyo/blocks/rules";
import { afterEach, describe, expect, it, vi } from "vitest";

const load = async (domain?: string) => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CREATOR_DOMAIN", domain ?? "");
  return import("./page-url");
};

describe("page addresses", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults to linkyo.app over https", async () => {
    const { CREATOR_DOMAIN, pageAddress, pageUrl, creatorOrigin } = await load();
    expect(CREATOR_DOMAIN).toBe("linkyo.app");
    expect(pageAddress("mila")).toBe("linkyo.app/mila");
    expect(pageUrl("mila")).toBe("https://linkyo.app/mila");
    expect(creatorOrigin()).toBe("https://linkyo.app");
  });

  it("uses plain http only for a local address", async () => {
    expect((await load("localhost:3100")).pageUrl("mila")).toBe("http://localhost:3100/mila");
    expect((await load("127.0.0.1:3100")).pageUrl("mila")).toBe("http://127.0.0.1:3100/mila");
    expect((await load("localhost")).creatorOrigin()).toBe("http://localhost");
    const preview = await load("preview.linkyo.app");
    expect(preview.pageAddress("mila")).toBe("preview.linkyo.app/mila");
    expect(preview.pageUrl("mila")).toBe("https://preview.linkyo.app/mila");
    expect((await load("localhost.evil.example")).creatorOrigin()).toBe("https://localhost.evil.example");
  });

  it("adds a project's address part to the page's address", async () => {
    expect((await load()).projectUrl("mila", "hafenlicht")).toBe("https://linkyo.app/mila/hafenlicht");
    expect((await load("localhost:3100")).projectUrl("mila-aurel", "web-2")).toBe("http://localhost:3100/mila-aurel/web-2");
  });

  it("adds the media kit's address part to the page's address (ADR 0095)", async () => {
    const { kitUrl, kitAddress } = await load();
    expect(kitUrl("mila")).toBe("https://linkyo.app/mila/media-kit");
    expect(kitAddress("mila")).toBe("linkyo.app/mila/media-kit");
    expect(kitUrl("mila").endsWith(`/${MEDIA_KIT_SEGMENT}`)).toBe(true);
    expect((await load("localhost:3100")).kitUrl("mila")).toBe("http://localhost:3100/mila/media-kit");
  });

  it("prints a prepared page's media kit at an address of this site that works today", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://linkyo.app");
    const { previewKitAddress } = await import("./site-url");
    expect(previewKitAddress("en", "elijahbuchan")).toBe("linkyo.app/en/p/elijahbuchan/media-kit");
    expect(previewKitAddress("ar", "elijahbuchan").endsWith(`/${MEDIA_KIT_SEGMENT}`)).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3300");
    expect(previewKitAddress("de", "elijahbuchan")).toBe("localhost:3300/de/p/elijahbuchan/media-kit");
  });
});
