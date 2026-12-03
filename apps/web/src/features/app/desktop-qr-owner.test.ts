import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * What the dashboard's QR codes of the owner's page hold (ADR 0101, spec §2.6). The creator domain is read once, when
 * page-url.ts loads (Next inlines it at build), so each mode loads the modules afresh.
 */
const load = async (domain?: string) => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CREATOR_DOMAIN", domain ?? "");
  return { ...(await import("./desktop-qr-owner")), ...(await import("@/lib/page-url")) };
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const SERVED = "https://link-web-one.vercel.app";

describe("the code in Settings › Sichtbarkeit's preview (previewQrValue)", () => {
  it("holds a real account's page at the address this deployment serves it, until the creator domain is configured", async () => {
    const { previewQrValue, desktopQrBase } = await load();
    const value = previewQrValue({ demo: false, origin: SERVED, username: "mila", dashboardLocale: "de" });
    expect(value).toBe("https://link-web-one.vercel.app/mila");
    expect(value).toBe(desktopQrBase(SERVED, "mila"));
    // The dashboard's language never enters a real page's address.
    expect(previewQrValue({ demo: false, origin: SERVED, username: "mila", dashboardLocale: "ar" })).toBe(value);
    expect(previewQrValue({ demo: false, origin: "http://localhost:3102", username: "mila", dashboardLocale: "en" })).toBe("http://localhost:3102/mila");
  });

  it("holds the canonical address once the creator domain is configured", async () => {
    const { previewQrValue, pageUrl } = await load("linkyo.app");
    expect(previewQrValue({ demo: false, origin: SERVED, username: "mila", dashboardLocale: "de" })).toBe("https://linkyo.app/mila");
    expect(previewQrValue({ demo: false, origin: SERVED, username: "mila", dashboardLocale: "de" })).toBe(pageUrl("mila"));
  });

  it("leads a demo account to Linkyo's start page in the dashboard's language: it has no public page", async () => {
    for (const domain of [undefined, "linkyo.app"]) {
      const { previewQrValue } = await load(domain);
      expect(previewQrValue({ demo: true, origin: SERVED, username: "mila", dashboardLocale: "de" })).toBe("https://link-web-one.vercel.app/de");
      expect(previewQrValue({ demo: true, origin: "http://localhost:3102", username: "mila", dashboardLocale: "ar" })).toBe("http://localhost:3102/ar");
    }
  });

  it("never marks the code: the owner's own scans are not counted as QR visits", async () => {
    for (const domain of [undefined, "linkyo.app", "localhost:3100"]) {
      const { previewQrValue } = await load(domain);
      for (const demo of [false, true]) {
        for (const dashboardLocale of ["de", "en", "ar"] as const) {
          const value = previewQrValue({ demo, origin: SERVED, username: "mila", dashboardLocale });
          expect(value, `${String(domain)} ${String(demo)} ${dashboardLocale}`).not.toContain("src=");
          expect(value).not.toContain("?");
          expect(new URL(value).searchParams.size).toBe(0);
        }
      }
    }
  });
});
