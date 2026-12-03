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

  it("leads a desktop QR code to the address this deployment serves until the creator domain is set (ADR 0101)", async () => {
    const { creatorDomainConfigured, desktopQrBase, desktopQrUrl } = await load();
    expect(creatorDomainConfigured).toBe(false);
    const origin = "https://link-web-one.vercel.app";
    expect(desktopQrBase(origin, "mila")).toBe("https://link-web-one.vercel.app/mila");
    expect(desktopQrBase(origin, "mila", "hafenlicht")).toBe("https://link-web-one.vercel.app/mila/hafenlicht");
    expect(desktopQrUrl(origin, "mila")).toBe("https://link-web-one.vercel.app/mila?src=qr");
    expect(desktopQrUrl(origin, "mila", "hafenlicht")).toBe("https://link-web-one.vercel.app/mila/hafenlicht?src=qr");
    // A local run serves the page at its own port; a blank variable counts as not set.
    expect(desktopQrUrl("http://localhost:3102", "mila")).toBe("http://localhost:3102/mila?src=qr");
    expect((await load("   ")).creatorDomainConfigured).toBe(false);
  });

  it("leads a desktop QR code to the canonical address once the creator domain is set, whatever the origin", async () => {
    const canonical = await load("linkyo.app");
    expect(canonical.creatorDomainConfigured).toBe(true);
    expect(canonical.desktopQrBase("https://link-web-one.vercel.app", "mila")).toBe("https://linkyo.app/mila");
    expect(canonical.desktopQrBase("https://link-web-one.vercel.app", "mila", "hafenlicht")).toBe(canonical.projectUrl("mila", "hafenlicht"));
    expect(canonical.desktopQrUrl("https://link-web-one.vercel.app", "mila")).toBe(canonical.qrPageUrl("mila"));
    expect(canonical.desktopQrUrl("https://link-web-one.vercel.app", "mila", "hafenlicht")).toBe("https://linkyo.app/mila/hafenlicht?src=qr");
    const local = await load("localhost:3100");
    expect(local.desktopQrUrl("http://localhost:3102", "mila")).toBe("http://localhost:3100/mila?src=qr");
  });

  it("marks a desktop code exactly once and never marks the dashboard's previews", async () => {
    for (const domain of [undefined, "linkyo.app"]) {
      const { desktopQrBase, desktopQrUrl } = await load(domain);
      for (const slug of [undefined, "hafenlicht"]) {
        const base = desktopQrBase("https://link-web-one.vercel.app", "mila", slug);
        const url = desktopQrUrl("https://link-web-one.vercel.app", "mila", slug);
        expect(base).not.toContain("src=");
        expect(base).not.toContain("?");
        expect(url.match(/src=/g)).toHaveLength(1);
        expect(new URL(url).searchParams.getAll("src")).toEqual(["qr"]);
        expect(url).toBe(`${base}?src=qr`);
      }
    }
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
