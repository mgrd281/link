import { NEXT_ROUTER_PREFETCH_HEADER, NEXT_ROUTER_SEGMENT_PREFETCH_HEADER, NEXT_ROUTER_STATE_TREE_HEADER, RSC_HEADER } from "next/dist/client/components/app-router-headers";
import { NextRequest, type NextResponse } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CREATOR_VARY } from "./lib/creator-language";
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

// Linkyo's own hosts answer at once (only a creator's own domain waits for the database).
const answer = (path: string) => proxy(new NextRequest(`http://localhost${path}`)) as NextResponse;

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
    return (path: string) => live(new NextRequest(`http://localhost${path}`)) as NextResponse;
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
    return (path: string) => live(new NextRequest(`http://localhost${path}`)) as NextResponse;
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

describe("creators' own domains (ADR 0125)", () => {
  /** What domain_page() answers per host in these tests; any other host names no page. */
  const pages: Record<string, { username: string; action: "serve" | "forward" }> = {
    "www.mila-musik.de": { username: "mila", action: "serve" },
    "ben-musik.de": { username: "ben", action: "forward" },
  };
  /** The switch: the Vercel token and project, as a deployment with custom domains on has them. */
  const SWITCHED_ON = { VERCEL_API_TOKEN: "token", VERCEL_PROJECT_ID: "prj_1" };

  /**
   * The proxy as a real-accounts build on linkyo.app loads it (custom domains on unless `env` says otherwise), with
   * domain_page() answered by `respond` (or by `pages`), and the calls it received.
   */
  const deployed = async (env: Record<string, string> = SWITCHED_ON, respond?: (host: string) => Response | Promise<Response>) => {
    vi.resetModules();
    vi.doMock("./lib/supabase/config", () => ({ supabaseEnabled: true, SUPABASE_URL: "https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY: "key" }));
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://linkyo.app");
    for (const name of ["VERCEL_API_TOKEN", "VERCEL_PROJECT_ID", "VERCEL_API_BASE", "LINKYO_SUBDOMAINS", "LINKYO_APP_HOSTS"]) vi.stubEnv(name, "");
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const calls: { url: string; host: string; apikey: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const { host } = JSON.parse(init.body as string) as { host: string };
      calls.push({ url, host, apikey: new Headers(init.headers).get("apikey") });
      if (respond) return respond(host);
      const page = pages[host];
      return Response.json(page ? [page] : []);
    });
    const { default: live } = await import("./proxy");
    vi.doUnmock("./lib/supabase/config");
    const at = async (address: string, headers: Record<string, string> = {}) => {
      const url = new URL(address);
      return live(new NextRequest(url, { headers: { host: url.host, ...headers } }));
    };
    return { at, calls };
  };

  /**
   * What a response says, with its host written as linkyo.app: two hosts answered alike say the same. Next writes a
   * loopback address as localhost in the addresses it derives.
   */
  const said = (response: NextResponse, host: string) => {
    const port = /:\d+$/.exec(host)?.[0] ?? "";
    const own = (value: string | null) => value?.replaceAll(host, "linkyo.app").replaceAll(`localhost${port}`, "linkyo.app") ?? null;
    return {
      status: response.status,
      location: own(response.headers.get("location")),
      rewrite: own(response.headers.get("x-middleware-rewrite")),
      next: response.headers.get("x-middleware-next"),
      link: own(response.headers.get("link")),
    };
  };

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("switched off (no Vercel token and project), answers every host exactly as linkyo.app, and asks nothing", async () => {
    for (const env of [{}, { VERCEL_API_TOKEN: "token" }, { VERCEL_PROJECT_ID: "prj_1" }]) {
      const { at, calls } = await deployed(env);
      for (const host of ["www.mila-musik.de", "ben-musik.de", "not-connected.example", "mila.linkyo.app", "linkyo-alias.example", "under_score.example"]) {
        for (const path of ["/", "/mila", "/Mila", "/mila/kit", "/mila/media-kit", "/de", "/de/app", "/de/app/settings/domain", "/de/login", "/u/ben", "/de/p/jonas-brandt/cv", "/de/fans/sent"]) {
          const there = await at(`https://${host}${path}`);
          const here = await at(`https://linkyo.app${path}`);
          expect(said(there, host), `${JSON.stringify(env)} ${host}${path}`).toEqual(said(here, "linkyo.app"));
          expect(there.status, `${host}${path}`).not.toBe(404);
        }
      }
      expect(calls).toEqual([]);
    }
  });

  it("with only LINKYO_SUBDOMAINS=on, serves <username>.linkyo.app and leaves every other foreign host as it was", async () => {
    const { at, calls } = await deployed({ LINKYO_SUBDOMAINS: "on" });
    expect((await at("https://mila.linkyo.app/")).headers.get("x-middleware-rewrite")).toBe("https://mila.linkyo.app/u/mila");
    expect((await at("https://app.linkyo.app/")).status).toBe(404);
    const there = await at("https://www.mila-musik.de/mila");
    expect(said(there, "www.mila-musik.de")).toEqual(said(await at("https://linkyo.app/mila"), "linkyo.app"));
    expect(calls).toEqual([]);
  });

  it("leaves Linkyo's own hosts as they were, without asking the database", async () => {
    const { at, calls } = await deployed({ ...SWITCHED_ON, LINKYO_APP_HOSTS: "linkyo.de, old-name.app", VERCEL_URL: "linkyo-web-abc.vercel.app" });
    for (const address of [
      "https://linkyo.app/mila",
      "https://www.linkyo.app/de",
      "https://linkyo-web-abc.vercel.app/de/app",
      "https://linkyo-web-git-main.vercel.app/de/app",
      "http://localhost:3100/de/app",
      "http://127.0.0.1:3100/de",
      "http://[::1]:3100/de",
      "http://192.168.0.12:3100/de",
      "https://linkyo.de/de",
      "https://www.old-name.app/de",
    ]) {
      const response = await at(address);
      expect(response.status, address).not.toBe(404);
      const { protocol, host, pathname } = new URL(address);
      expect(said(response, host), address).toEqual(said(await at(`${protocol}//linkyo.app${pathname}`), "linkyo.app"));
    }
    expect((await at("https://linkyo.app/mila")).headers.get("x-middleware-rewrite")).toBe("https://linkyo.app/u/mila");
    expect(calls).toEqual([]);
  });

  it("serves a creator's page on their domain: the page, its projects, documents and media kit", async () => {
    const { at, calls } = await deployed();
    expect((await at("https://www.mila-musik.de/")).headers.get("x-middleware-rewrite")).toBe("https://www.mila-musik.de/u/mila");
    expect((await at("https://www.mila-musik.de/hafenlicht?src=qr")).headers.get("x-middleware-rewrite")).toBe("https://www.mila-musik.de/u/mila/hafenlicht?src=qr");
    expect((await at("https://www.mila-musik.de/cv")).headers.get("x-middleware-rewrite")).toBe("https://www.mila-musik.de/u/mila/cv");
    expect((await at("https://www.mila-musik.de/media-kit")).headers.get("x-middleware-rewrite")).toBe("https://www.mila-musik.de/u/mila/media-kit");
    // The Host header decides, in any case and with a trailing dot and a port.
    expect((await at("https://www.mila-musik.de/", { host: "WWW.Mila-Musik.DE.:443" })).headers.get("x-middleware-rewrite")).toContain("/u/mila");
    expect(calls.every((call) => call.url === "https://x.supabase.co/rest/v1/rpc/domain_page" && call.apikey === "key")).toBe(true);
  });

  it("leads the page's own /<username> links to the short form, and capital letters and kit words as on linkyo.app", async () => {
    const { at } = await deployed();
    for (const [path, to] of [
      ["/mila", "/"],
      ["/Mila", "/"],
      ["/mila/hafenlicht", "/hafenlicht"],
      ["/mila/kit", "/media-kit"],
      ["/Hafenlicht", "/hafenlicht"],
      ["/presse", "/media-kit"],
    ] as const) {
      const response = await at(`https://www.mila-musik.de${path}`);
      expect(response.status, path).toBe(308);
      expect(response.headers.get("location"), path).toBe(`https://www.mila-musik.de${to}`);
    }
  });

  it("serves the booking flow at /termin of a creator's domain, its language in the key, and leads the page's links there", async () => {
    const { at } = await deployed();
    for (const [path, to] of [
      ["/termin", "/b/mila"],
      ["/termine", "/b/mila/termine"],
      ["/termin?service=s1&minutes=90", "/b/mila?service=s1&minutes=90"],
      ["/termin?lang=en&service=s1", "/b/mila~en?service=s1"],
    ] as const) {
      const response = await at(`https://www.mila-musik.de${path}`);
      expect(response.headers.get("x-middleware-rewrite"), path).toBe(`https://www.mila-musik.de${to}`);
      expect(response.headers.get("set-cookie"), path).toBeNull();
    }
    for (const [path, to] of [
      ["/mila/termin?service=s1", "https://www.mila-musik.de/termin?service=s1"],
      ["/en/mila/termin?service=s1", "https://www.mila-musik.de/termin?service=s1&lang=en"],
    ] as const) {
      const response = await at(`https://www.mila-musik.de${path}`);
      expect(response.status, path).toBe(308);
      expect(response.headers.get("location"), path).toBe(to);
    }
    // Managing a booking is the site's own page.
    const manage = await at("https://www.mila-musik.de/de/termin");
    expect([manage.status, manage.headers.get("location")]).toEqual([307, "https://linkyo.app/de/termin"]);
  });

  it("never serves the dashboard, sign-in, the site or another creator on a creator's domain", async () => {
    const { at } = await deployed();
    for (const path of ["/de/app/settings", "/de/app/settings/domain", "/de/fans/confirm", "/u/ben", "/u/mila", "/ben/hafenlicht", "/en/ben/hafenlicht", "/a/b/c", "/checkout/pro", "/de/admin", "/de/admin/customers"]) {
      const response = await at(`https://www.mila-musik.de${path}`);
      expect(response.status, path).toBe(404);
      expect(response.headers.get("x-middleware-rewrite"), path).toBeNull();
      expect(response.headers.get("set-cookie"), path).toBeNull();
      expect(await response.text(), path).toBe("Not found");
    }
    // One word is the creator's own namespace, as linkyo.app/mila/<word> is: a project of theirs or their 404, never a route of ours.
    expect((await at("https://www.mila-musik.de/app")).headers.get("x-middleware-rewrite")).toBe("https://www.mila-musik.de/u/mila/app");
    // Under a language likewise (ADR 0124): the creator's namespace in that language, never the dashboard or sign-in.
    for (const word of ["app", "login", "preise"]) {
      const response = await at(`https://www.mila-musik.de/de/${word}`);
      expect(response.headers.get("x-middleware-rewrite"), word).toBe(`https://www.mila-musik.de/u/mila~de/${word}`);
      expect(response.headers.get("set-cookie"), word).toBeNull();
    }
  });

  describe("the page in its languages there (ADR 0124)", () => {
    const rewrite = (response: NextResponse) => response.headers.get("x-middleware-rewrite");

    it("serves /<locale> and /<locale>/<part> in that language, the same for every visitor", async () => {
      const { at } = await deployed();
      for (const [path, target] of [
        ["/en", "/u/mila~en"],
        ["/ar", "/u/mila~ar"],
        ["/en/hafenlicht?src=qr", "/u/mila~en/hafenlicht?src=qr"],
        ["/de/media-kit", "/u/mila~de/media-kit"],
      ] as const) {
        const response = await at(`https://www.mila-musik.de${path}`, { "accept-language": "ar-EG,ar;q=0.9" });
        expect(rewrite(response), path).toBe(`https://www.mila-musik.de${target}`);
        expect(response.headers.get("vary"), path).toBeNull();
        expect(response.headers.get("set-cookie"), path).toBeNull();
      }
    });

    it("serves / and /<part> by the visitor's languages, exactly as the plain address on linkyo.app", async () => {
      const { at } = await deployed();
      for (const [path, plain, language] of [
        ["/", "/mila", "en-GB,en;q=0.9,de;q=0.5"],
        ["/hafenlicht", "/mila/hafenlicht", "ar"],
        ["/media-kit", "/mila/media-kit", "fr-FR,de;q=0.8"],
        ["/", "/mila", ""],
      ] as const) {
        const headers = language ? { "accept-language": language } : {};
        const there = await at(`https://www.mila-musik.de${path}`, headers);
        const here = await at(`https://linkyo.app${plain}`, headers);
        expect(rewrite(there)?.replace("https://www.mila-musik.de", ""), path).toBe(rewrite(here)?.replace("https://linkyo.app", ""));
        expect(there.headers.get("vary"), path).toBe(CREATOR_VARY);
        expect(here.headers.get("vary"), path).toBe(CREATOR_VARY);
      }
      expect(rewrite(await at("https://www.mila-musik.de/", { "accept-language": "en-GB,en;q=0.9,de;q=0.5" }))).toBe("https://www.mila-musik.de/u/mila~~en-de");
      // The PDFs are one document in the main language: no key, no Vary, as on linkyo.app.
      const cv = await at("https://www.mila-musik.de/cv", { "accept-language": "en" });
      expect(rewrite(cv)).toBe("https://www.mila-musik.de/u/mila/cv");
      expect(cv.headers.get("vary")).toBeNull();
    });

    it("leads the page's own language links (/en/<name>…) to the short form on the host, capital letters and kit words too", async () => {
      const { at } = await deployed();
      for (const [path, to] of [
        ["/en/mila", "/en"],
        ["/en/Mila", "/en"],
        ["/ar/mila/hafenlicht", "/ar/hafenlicht"],
        ["/en/Mila/Hafenlicht", "/en/hafenlicht"],
        ["/en/Hafenlicht", "/en/hafenlicht"],
        ["/de/mila/kit", "/de/media-kit"],
        ["/de/presse", "/de/media-kit"],
      ] as const) {
        const response = await at(`https://www.mila-musik.de${path}`);
        expect(response.status, path).toBe(308);
        expect(response.headers.get("location"), path).toBe(`https://www.mila-musik.de${to}`);
      }
    });

    it("leads a language the page does not offer to the plain address on the host: the route's /<name>, then /", async () => {
      // The proxy cannot know a page's languages: /en is served as English, and the route answers a page without English
      // with a relative redirect to /<name> (as on linkyo.app), which the host leads on to /.
      const { at } = await deployed();
      expect(rewrite(await at("https://www.mila-musik.de/en"))).toBe("https://www.mila-musik.de/u/mila~en");
      const plain = await at("https://www.mila-musik.de/mila");
      expect(plain.status).toBe(308);
      expect(plain.headers.get("location")).toBe("https://www.mila-musik.de/");
      const project = await at("https://www.mila-musik.de/mila/hafenlicht");
      expect(project.headers.get("location")).toBe("https://www.mila-musik.de/hafenlicht");
    });

    it("still leads the fan list's result to the site in every language; the PDFs and other paths under a language are not found", async () => {
      const { at } = await deployed();
      for (const locale of ["de", "en", "ar"]) {
        const response = await at(`https://www.mila-musik.de/${locale}/fans/sent?state=sent`);
        expect(response.status, locale).toBe(307);
        expect(response.headers.get("location"), locale).toBe(`https://linkyo.app/${locale}/fans/sent?state=sent`);
      }
      for (const path of ["/en/cv", "/en/mila/cv", "/en/en", "/en/fans/confirm", "/en/u/mila", "/EN"]) {
        const response = await at(`https://www.mila-musik.de${path}`);
        expect(response.status, path).toBe(404);
        expect(rewrite(response), path).toBeNull();
      }
    });

    it("forwards a language's address to the same one on linkyo.app while the owner has no Pro", async () => {
      const { at } = await deployed();
      const english = await at("https://ben-musik.de/en/hafenlicht?src=qr");
      expect(english.status).toBe(307);
      expect(english.headers.get("location")).toBe("https://linkyo.app/en/ben/hafenlicht?src=qr");
      expect((await at("https://ben-musik.de/ar")).headers.get("location")).toBe("https://linkyo.app/ar/ben");
      // The plain address picks the visitor's language there.
      expect((await at("https://ben-musik.de/", { "accept-language": "en" })).headers.get("location")).toBe("https://linkyo.app/ben");
    });

    it("serves the languages on a Linkyo subdomain too", async () => {
      const { at } = await deployed({ ...SWITCHED_ON, LINKYO_SUBDOMAINS: "on" });
      expect(rewrite(await at("https://mila.linkyo.app/en/hafenlicht"))).toBe("https://mila.linkyo.app/u/mila~en/hafenlicht");
      expect(rewrite(await at("https://mila.linkyo.app/", { "accept-language": "ar" }))).toBe("https://mila.linkyo.app/u/mila~~ar");
    });

    it("switched off, answers language addresses on any host exactly as linkyo.app, Vary included, and asks nothing", async () => {
      const { at, calls } = await deployed({});
      for (const path of ["/en/mila", "/en/Mila", "/ar/mila/hafenlicht", "/de/mila/kit", "/en", "/mila", "/en/mila/cv"]) {
        const there = await at(`https://www.mila-musik.de${path}`, { "accept-language": "en" });
        const here = await at(`https://linkyo.app${path}`, { "accept-language": "en" });
        expect(said(there, "www.mila-musik.de"), path).toEqual(said(here, "linkyo.app"));
        expect(there.headers.get("vary"), path).toBe(here.headers.get("vary"));
      }
      expect(calls).toEqual([]);
    });
  });

  it("leads a fan's sign-up result without JavaScript (the form's relative 303) on to the site", async () => {
    const { at } = await deployed();
    const response = await at("https://www.mila-musik.de/de/fans/sent?state=sent&back=%2Fmila");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://linkyo.app/de/fans/sent?state=sent&back=%2Fmila");
  });

  it("forwards a domain whose owner has no Pro now to the page's Linkyo address, temporarily", async () => {
    const { at } = await deployed();
    const home = await at("https://ben-musik.de/");
    expect(home.status).toBe(307);
    expect(home.headers.get("location")).toBe("https://linkyo.app/ben");
    const project = await at("https://ben-musik.de/hafenlicht?src=qr");
    expect(project.status).toBe(307);
    expect(project.headers.get("location")).toBe("https://linkyo.app/ben/hafenlicht?src=qr");
  });

  it("answers an unknown host with a bare 404, and remembers the answer for a minute", async () => {
    const { at, calls } = await deployed();
    for (let visit = 0; visit < 3; visit += 1) {
      const response = await at("https://not-connected.example/de/app");
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("Not found");
    }
    await at("https://www.mila-musik.de/");
    await at("https://www.mila-musik.de/hafenlicht");
    expect(calls.map((call) => call.host)).toEqual(["not-connected.example", "www.mila-musik.de"]);
  });

  it("answers names under linkyo.app and hosts that are no hostname with a 404, without asking", async () => {
    const { at, calls } = await deployed();
    for (const host of ["mila.linkyo.app", "app.linkyo.app", "a.b.linkyo.app", "under_score.example"]) {
      expect((await at("https://x.invalid/", { host })).status, host).toBe(404);
    }
    expect(calls).toEqual([]);
  });

  it("serves <username>.linkyo.app with LINKYO_SUBDOMAINS=on, without a database read", async () => {
    const { at, calls } = await deployed({ ...SWITCHED_ON, LINKYO_SUBDOMAINS: "on" });
    expect((await at("https://mila.linkyo.app/")).headers.get("x-middleware-rewrite")).toBe("https://mila.linkyo.app/u/mila");
    expect((await at("https://mila.linkyo.app/de/app/settings")).status).toBe(404);
    // "/de/app" is the creator's namespace in German there (ADR 0124), as "/app" is: never the dashboard.
    expect((await at("https://mila.linkyo.app/de/app")).headers.get("x-middleware-rewrite")).toBe("https://mila.linkyo.app/u/mila~de/app");
    // Product names are no creator's: unknown.
    expect((await at("https://app.linkyo.app/")).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("says 503 when the database cannot be asked, and asks again next time", async () => {
    let fail = true;
    const { at, calls } = await deployed(SWITCHED_ON, () => (fail ? new Response("{}", { status: 500 }) : Response.json([pages["www.mila-musik.de"]])));
    expect((await at("https://www.mila-musik.de/")).status).toBe(503);
    fail = false;
    expect((await at("https://www.mila-musik.de/")).headers.get("x-middleware-rewrite")).toContain("/u/mila");
    expect(calls).toHaveLength(2);
  });

  it("switched on before the migration (no domain_page yet), treats every host as before", async () => {
    const { at } = await deployed(SWITCHED_ON, () => Response.json({ code: "PGRST202", message: "Could not find the function" }, { status: 404 }));
    const response = await at("https://linkyo-alias.example/mila");
    expect(response.status).not.toBe(404);
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://linkyo-alias.example/u/mila");
  });

  it("asks nothing and refuses nothing in a demo build, whatever is set", async () => {
    vi.resetModules();
    for (const [name, value] of Object.entries({ ...SWITCHED_ON, LINKYO_SUBDOMAINS: "on" })) vi.stubEnv(name, value);
    const { default: demo } = await import("./proxy");
    const calls: unknown[] = [];
    vi.stubGlobal("fetch", (...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(Response.json([]));
    });
    for (const host of ["www.mila-musik.de", "mila.linkyo.app"]) {
      const response = demo(new NextRequest(`https://${host}/de`, { headers: { host } })) as NextResponse;
      expect(response.status, host).not.toBe(404);
    }
    expect(calls).toEqual([]);
  });
});

describe("a page in its languages (ADR 0124)", () => {
  const withAccounts = async () => {
    vi.resetModules();
    vi.doMock("./lib/supabase/config", () => ({ supabaseEnabled: true, SUPABASE_URL: "https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY: "key" }));
    const { default: live } = await import("./proxy");
    vi.doUnmock("./lib/supabase/config");
    return (path: string, language?: string) =>
      live(new NextRequest(`http://localhost${path}`, language ? { headers: { "accept-language": language } } : undefined)) as NextResponse;
  };

  it("serves /<language>/<name> from the language's own route, the same for every visitor", async () => {
    const live = await withAccounts();
    for (const [path, target] of [
      ["/en/mila", "/u/mila~en"],
      ["/ar/mila/hafenlicht", "/u/mila~ar/hafenlicht"],
      ["/de/mila/media-kit", "/u/mila~de/media-kit"],
    ] as const) {
      const response = live(path, "ar-EG,ar;q=0.9");
      expect(response.headers.get("x-middleware-rewrite"), path).toBe(`http://localhost${target}`);
      expect(response.headers.get("vary"), path).toBeNull();
      expect(response.headers.get("set-cookie"), path).toBeNull();
    }
  });

  it("serves the plain address by the visitor's first two languages, and says the answer depends on them", async () => {
    const live = await withAccounts();
    const ranked = live("/mila", "ar-EG,ar;q=0.9,en;q=0.8,de;q=0.7");
    expect(ranked.headers.get("x-middleware-rewrite")).toBe("http://localhost/u/mila~~ar-en");
    expect(ranked.headers.get("vary")).toBe(CREATOR_VARY);
    // Accept-Language last, after every request header Next.js varies a page by (nothing of its own goes missing).
    expect(CREATOR_VARY.split(", ").at(-1)).toBe("Accept-Language");
    expect(CREATOR_VARY.toLowerCase()).toContain([RSC_HEADER, NEXT_ROUTER_STATE_TREE_HEADER, NEXT_ROUTER_PREFETCH_HEADER, NEXT_ROUTER_SEGMENT_PREFETCH_HEADER].join(", "));
    expect(live("/mila/hafenlicht", "en-GB").headers.get("x-middleware-rewrite")).toBe("http://localhost/u/mila~~en/hafenlicht");
    const none = live("/mila", "fr-FR");
    expect(none.headers.get("x-middleware-rewrite")).toBe("http://localhost/u/mila");
    expect(none.headers.get("vary")).toBe(CREATOR_VARY);
    expect(none.headers.get("set-cookie")).toBeNull();
  });

  it("lowers capital letters and media-kit words under a language too", async () => {
    const live = await withAccounts();
    for (const [path, location] of [
      ["/en/Mila", "/en/mila"],
      ["/ar/Mila/Hafenlicht", "/ar/mila/hafenlicht"],
      ["/de/mila/kit", "/de/mila/media-kit"],
    ] as const) {
      const response = live(path);
      expect(response.status, path).toBe(308);
      expect(response.headers.get("location"), path).toBe(`http://localhost${location}`);
    }
  });

  it("leaves the site's own routes, the PDFs under a language and the home card to next-intl", async () => {
    const live = await withAccounts();
    for (const path of ["/en/hilfe", "/de/templates", "/ar/p/mila", "/en/mila/cv", "/en/opengraph-image", "/fr/mila"]) {
      expect(live(path, "en").headers.get("x-middleware-rewrite"), path).toBeNull();
    }
    expect(live("/mila/cv", "en").headers.get("x-middleware-rewrite")).toBe("http://localhost/u/mila/cv");
    expect(live("/mila/cv", "en").headers.get("vary")).toBeNull();
  });

  it("answers nothing of the kind in a demo build", () => {
    expect(answer("/en/mila").headers.get("x-middleware-rewrite")).toBeNull();
    expect(answer("/mila").headers.get("vary")).toBeNull();
  });
});
