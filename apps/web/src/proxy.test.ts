import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { isPreparedDocument } from "./lib/creator-path";
import proxy from "./proxy";

// next-intl's middleware does not load outside Next: a stand-in that answers as it does for a
// localized address, with the Link header of hreflang alternates it adds to every one of them.
vi.mock("next-intl/middleware", async () => {
  const { NextResponse } = await import("next/server");
  return {
    default: () => (request: NextRequest) => {
      const response = NextResponse.next();
      const rest = request.nextUrl.pathname.replace(/^\/(?:de|en|ar)(?=\/|$)/u, "");
      const alternates = ["de", "en", "ar"].map(
        (locale) => `<${request.nextUrl.origin}/${locale}${rest}>; rel="alternate"; hreflang="${locale}"`,
      );
      // The real one's "x-default" is the address without a language.
      alternates.push(`<${request.nextUrl.origin}${rest || "/"}>; rel="alternate"; hreflang="x-default"`);
      response.headers.set("link", alternates.join(", "));
      return response;
    },
  };
});

const answer = (path: string) => proxy(new NextRequest(`http://localhost${path}`));

describe("the PDFs of a prepared page (ADR 0089)", () => {
  it("answer without next-intl's hreflang alternates: an attachment in one language, and /ar/p/<slug>/cv is a 404", () => {
    for (const path of [
      "/de/p/jonas-brandt/cv",
      "/de/p/jonas-brandt/letter",
      "/de/p/jonas-brandt/application",
      "/en/p/jonas-brandt/cv",
      "/de/p/jonas-brandt/cv/",
      "/ar/p/karim-nasser/cv",
    ]) {
      expect(isPreparedDocument(path), path).toBe(true);
      expect(answer(path).headers.get("link"), path).toBeNull();
    }
  });

  it("leave every other localized address its alternates: the page itself, its projects, the site", () => {
    for (const path of [
      "/de/p/jonas-brandt",
      "/de/p/jonas-brandt/",
      "/de/p/jonas-brandt/hafenlicht",
      "/de/p/cv",
      "/en/templates",
      "/de",
      "/de/p/jonas-brandt/cv/extra",
    ]) {
      expect(isPreparedDocument(path), path).toBe(false);
      expect(answer(path).headers.get("link"), path).toContain('hreflang="ar"');
    }
  });

  it("name the German address as x-default, as the page and the sitemap do (lib/seo.ts)", () => {
    for (const [path, german] of [["/en/templates", "/de/templates"], ["/ar", "/de"], ["/de/p/messi", "/de/p/messi"]] as const) {
      const link = answer(path).headers.get("link");
      expect(link, path).toContain(`<http://localhost${german}>; rel="alternate"; hreflang="x-default"`);
      expect(link?.match(/hreflang="x-default"/g), path).toHaveLength(1);
    }
  });

  it("knows the documents by their segments only, in a language of the site", () => {
    expect(isPreparedDocument("/fr/p/jonas-brandt/cv")).toBe(false);
    expect(isPreparedDocument("/de/x/jonas-brandt/cv")).toBe(false);
    expect(isPreparedDocument("/de/p/jonas-brandt/lebenslauf")).toBe(false);
    expect(isPreparedDocument("/u/jonas-brandt/cv")).toBe(false);
  });
});

describe("the media kit's address (ADR 0095)", () => {
  // Creator addresses are only answered with real accounts on: the proxy is loaded again with them.
  const withAccounts = async () => {
    vi.resetModules();
    vi.doMock("./lib/supabase/config", () => ({ supabaseEnabled: true, SUPABASE_URL: "https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY: "key" }));
    const { default: live } = await import("./proxy");
    vi.doUnmock("./lib/supabase/config");
    return (path: string) => live(new NextRequest(`http://localhost${path}`));
  };

  it("serves /<name>/media-kit from its route under the creator", async () => {
    const live = await withAccounts();
    expect(live("/mila/media-kit").headers.get("x-middleware-rewrite")).toBe("http://localhost/u/mila/media-kit");
  });

  it("leads the words people type, and capital letters, to the one address with a permanent redirect", async () => {
    const live = await withAccounts();
    for (const path of ["/mila/kit", "/mila/presse", "/mila/MediaKit", "/Mila/pressemappe", "/Mila/Media-Kit"]) {
      const response = live(path);
      expect(response.status, path).toBe(308);
      expect(response.headers.get("location"), path).toBe("http://localhost/mila/media-kit");
    }
  });

  it("answers nothing of the kind in a demo build", () => {
    expect(answer("/mila/kit").status).not.toBe(308);
    expect(answer("/mila/media-kit").headers.get("x-middleware-rewrite")).toBeNull();
  });
});

describe("the booking flow's addresses (ADR 0110 §1, §2)", () => {
  // Real accounts on, and the bookings flag as given: the proxy is loaded again with both.
  const withAccounts = async (bookings: "1" | undefined) => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_BOOKINGS", bookings);
    vi.doMock("./lib/supabase/config", () => ({ supabaseEnabled: true, SUPABASE_URL: "https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY: "key" }));
    const { default: live } = await import("./proxy");
    vi.doUnmock("./lib/supabase/config");
    vi.unstubAllEnvs();
    return (path: string) => live(new NextRequest(`http://localhost${path}`));
  };
  const rewrite = (response: Response) => response.headers.get("x-middleware-rewrite");

  it.each([["off", undefined], ["on", "1"]] as const)("maps termin and termine to /b/ with the flag %s, the query kept and ?lang= in the key", async (_flag, bookings) => {
    const live = await withAccounts(bookings);
    expect(rewrite(live("/mila/termin"))).toBe("http://localhost/b/mila");
    expect(rewrite(live("/mila/termine"))).toBe("http://localhost/b/mila/termine");
    expect(rewrite(live("/mila/termin?service=s1&place=p2&minutes=90"))).toBe("http://localhost/b/mila?service=s1&place=p2&minutes=90");
    expect(rewrite(live("/mila/termin?lang=en&service=s1"))).toBe("http://localhost/b/mila~en?service=s1");
    expect(rewrite(live("/mila/termin?lang=ar"))).toBe("http://localhost/b/mila~ar");
    expect(rewrite(live("/mila/termin?lang=xx&day=2026-12-21"))).toBe("http://localhost/b/mila?day=2026-12-21");
    // Capital letters first lead to the lowercase address, the query kept.
    const upper = live("/Mila/Termin?lang=en");
    expect(upper.status).toBe(308);
    expect(upper.headers.get("location")).toBe("http://localhost/mila/termin?lang=en");
  });

  it("lets /b/ pass through as /u/ does: no language prefix, no rewrite, no redirect", async () => {
    for (const live of [answer, await withAccounts("1")]) {
      for (const path of ["/b/mila", "/b/mila~en?service=s1", "/b/mila/termine"]) {
        const response = live(path);
        expect(response.status, path).toBe(200);
        expect(rewrite(response), path).toBeNull();
        expect(response.headers.get("location"), path).toBeNull();
        expect(response.headers.get("link"), path).toBeNull();
      }
    }
  });

  it("maps nothing in a demo build (no creator pages exist there)", () => {
    expect(rewrite(answer("/mila/termin"))).toBeNull();
    expect(rewrite(answer("/mila/termine?lang=en"))).toBeNull();
  });
});
