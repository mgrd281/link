import { NextRequest, type NextResponse } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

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

  it("never serves the dashboard, sign-in, the site or another creator on a creator's domain", async () => {
    const { at } = await deployed();
    for (const path of ["/de/app", "/de/app/settings", "/de/login", "/de/preise", "/u/ben", "/u/mila", "/ben/hafenlicht", "/a/b/c", "/checkout/pro", "/de/admin"]) {
      const response = await at(`https://www.mila-musik.de${path}`);
      expect(response.status, path).toBe(404);
      expect(response.headers.get("x-middleware-rewrite"), path).toBeNull();
      expect(response.headers.get("set-cookie"), path).toBeNull();
      expect(await response.text(), path).toBe("Not found");
    }
    // One word is the creator's own namespace, as linkyo.app/mila/<word> is: a project of theirs or their 404, never a route of ours.
    expect((await at("https://www.mila-musik.de/app")).headers.get("x-middleware-rewrite")).toBe("https://www.mila-musik.de/u/mila/app");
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
    expect((await at("https://mila.linkyo.app/de/app")).status).toBe(404);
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
