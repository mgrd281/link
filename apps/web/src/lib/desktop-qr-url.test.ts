import { afterEach, describe, expect, it, vi } from "vitest";

/** The creator domain is read once, when the modules load (Next inlines it at build), so each mode loads them afresh. */
const load = async (domain?: string) => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CREATOR_DOMAIN", domain ?? "");
  return { ...(await import("./desktop-qr-url")), ...(await import("./page-url")) };
};

describe("desktop QR addresses (ADR 0101)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("leads a desktop QR code to the address this deployment serves until the creator domain is set", async () => {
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

  it("leads a page with its own domain there, marked once, whatever the creator domain (ADR 0125)", async () => {
    for (const domain of [undefined, "linkyo.app"]) {
      const { desktopQrUrl } = await load(domain);
      expect(desktopQrUrl("https://link-web-one.vercel.app", "mila", undefined, "www.mila-musik.de")).toBe("https://www.mila-musik.de?src=qr");
      expect(desktopQrUrl("https://link-web-one.vercel.app", "mila", "hafenlicht", "www.mila-musik.de")).toBe("https://www.mila-musik.de/hafenlicht?src=qr");
      // No domain (none, or not active with Pro): the page's own address, as before.
      expect(desktopQrUrl("https://link-web-one.vercel.app", "mila", undefined, null)).toBe(desktopQrUrl("https://link-web-one.vercel.app", "mila"));
    }
  });
});
