import { describe, expect, it } from "vitest";

import { classifyHost, domainRoute, forwardUrl, hostConfig, hostRouting, linkOrigin, linkyoPath, requestHost } from "./routing";

/** The Vercel switch's variables (ADR 0125), as the server reads them. */
const VERCEL_ON = { VERCEL_API_TOKEN: "token", VERCEL_PROJECT_ID: "prj_1" };

describe("hostConfig and classifyHost (ADR 0125)", () => {
  const config = hostConfig(
    {
      NEXT_PUBLIC_SITE_URL: "https://linkyo.app",
      VERCEL_URL: "linkyo-web-abc123.vercel.app",
      VERCEL_BRANCH_URL: "linkyo-web-git-main-linkyo.vercel.app",
      VERCEL_PROJECT_PRODUCTION_URL: "linkyo-web.vercel.app",
      LINKYO_APP_HOSTS: "linkyo.de, https://old-name.app/ ,",
      ...VERCEL_ON,
    },
    true,
  );
  const kind = (host: string, with_ = config) => classifyHost(requestHost(host), with_);

  it("routes by host only while a switch is on: the Vercel token and project, or LINKYO_SUBDOMAINS=on, with real accounts", () => {
    expect(hostRouting(config)).toBe(true);
    expect(config.domains).toBe(true);
    const off = hostConfig({ NEXT_PUBLIC_SITE_URL: "https://linkyo.app", LINKYO_APP_HOSTS: "linkyo.de" }, true);
    expect(off.domains || off.subdomains).toBe(false);
    expect(hostRouting(off)).toBe(false);
    // A token without a project, a project without a token, or a refused API base is off, as the server reads it.
    expect(hostConfig({ VERCEL_API_TOKEN: "token" }, true).domains).toBe(false);
    expect(hostConfig({ VERCEL_PROJECT_ID: "prj_1" }, true).domains).toBe(false);
    expect(hostConfig({ ...VERCEL_ON, VERCEL_API_BASE: "https://evil.example" }, true).domains).toBe(false);
    // The demo has no accounts: never, whatever is set.
    expect(hostRouting(hostConfig({ ...VERCEL_ON, LINKYO_SUBDOMAINS: "on" }, false))).toBe(false);
    const subdomainsOnly = hostConfig({ LINKYO_SUBDOMAINS: "on" }, true);
    expect(hostRouting(subdomainsOnly)).toBe(true);
    expect(subdomainsOnly.domains).toBe(false);
  });

  it("knows the deployment's own hosts: the site and its sibling, Vercel's, LINKYO_APP_HOSTS and this machine", () => {
    for (const host of [
      "linkyo.app",
      "www.linkyo.app",
      "LINKYO.APP.",
      "linkyo.app:443",
      "linkyo.de",
      "www.linkyo.de",
      "old-name.app",
      "www.old-name.app",
      "linkyo-web-abc123.vercel.app",
      "linkyo-web-git-main-linkyo.vercel.app",
      "linkyo-web.vercel.app",
      "linkyo-web-git-x.vercel.app",
      "anything.vercel.app",
      "localhost",
      "localhost:3100",
      "127.0.0.1:3100",
      "10.0.0.4",
      "[::1]:3100",
      "::1",
      "",
    ]) {
      expect(kind(host), host).toEqual({ kind: "own" });
    }
    for (const host of ["localhost", "127.0.0.1", "[::1]", "linkyo.app", "www.linkyo.app", "linkyo-web.vercel.app", "www.linkyo-web.vercel.app"]) {
      expect(config.own.has(host), host).toBe(true);
    }
  });

  it("takes the site's apex for its own when the site is on www", () => {
    const www = hostConfig({ NEXT_PUBLIC_SITE_URL: "https://www.linkyo-staging.de", ...VERCEL_ON }, true);
    expect(kind("linkyo-staging.de", www)).toEqual({ kind: "own" });
    expect(kind("www.linkyo-staging.de", www)).toEqual({ kind: "own" });
  });

  it("takes any other hostname for a creator's domain while the Vercel switch is on", () => {
    expect(kind("www.mila-musik.de")).toEqual({ kind: "custom", host: "www.mila-musik.de" });
    expect(kind("WWW.Mila-Musik.DE.:443")).toEqual({ kind: "custom", host: "www.mila-musik.de" });
  });

  it("leaves every other host as it was while the Vercel switch is off, also with subdomains on", () => {
    const subdomainsOnly = hostConfig({ NEXT_PUBLIC_SITE_URL: "https://linkyo.app", LINKYO_SUBDOMAINS: "on" }, true);
    for (const host of ["www.mila-musik.de", "linkyo-alias.example", "under_score.example"]) expect(kind(host, subdomainsOnly), host).toEqual({ kind: "own" });
    expect(kind("mila.linkyo.app", subdomainsOnly)).toEqual({ kind: "subdomain", username: "mila" });
  });

  it("knows names under linkyo.app and broken hosts as nobody's", () => {
    for (const host of ["mila.linkyo.app", "a.b.linkyo.app", "under_score.example", "-x.example"]) expect(kind(host), host).toEqual({ kind: "unknown" });
  });

  it("serves <username>.linkyo.app only with LINKYO_SUBDOMAINS=on, never a product name", () => {
    const on = hostConfig({ NEXT_PUBLIC_SITE_URL: "https://linkyo.app", LINKYO_SUBDOMAINS: "on" }, true);
    expect(kind("mila.linkyo.app", on)).toEqual({ kind: "subdomain", username: "mila" });
    expect(kind("Mila.Linkyo.App", on)).toEqual({ kind: "subdomain", username: "mila" });
    expect(kind("www.linkyo.app", on)).toEqual({ kind: "own" });
    for (const host of ["app.linkyo.app", "api.linkyo.app", "de.linkyo.app", "a.b.linkyo.app"]) expect(kind(host, on), host).toEqual({ kind: "unknown" });
  });

  it("serves <username>.localhost in a local build with the switch, and leaves other local names alone", () => {
    const local = hostConfig({ NEXT_PUBLIC_SITE_URL: "http://localhost:3100", NEXT_PUBLIC_CREATOR_DOMAIN: "localhost:3100", LINKYO_SUBDOMAINS: "on" }, true);
    expect(kind("mila.localhost:3100", local)).toEqual({ kind: "subdomain", username: "mila" });
    expect(kind("app.localhost:3100", local)).toEqual({ kind: "own" });
    expect(kind("localhost:3100", local)).toEqual({ kind: "own" });
  });
});

describe("domainRoute", () => {
  const route = (path: string) => domainRoute(path, "mila");

  it("serves the page, its projects, documents and media kit at short addresses", () => {
    expect(route("/")).toEqual({ kind: "rewrite", path: "/u/mila" });
    expect(route("/hafenlicht")).toEqual({ kind: "rewrite", path: "/u/mila/hafenlicht" });
    expect(route("/hafenlicht/")).toEqual({ kind: "rewrite", path: "/u/mila/hafenlicht" });
    expect(route("/cv")).toEqual({ kind: "rewrite", path: "/u/mila/cv" });
    expect(route("/letter")).toEqual({ kind: "rewrite", path: "/u/mila/letter" });
    expect(route("/media-kit")).toEqual({ kind: "rewrite", path: "/u/mila/media-kit" });
  });

  it("leads the long forms and other spellings to the short form", () => {
    expect(route("/mila")).toEqual({ kind: "redirect", path: "/" });
    expect(route("/MILA/")).toEqual({ kind: "redirect", path: "/" });
    expect(route("/mila/hafenlicht")).toEqual({ kind: "redirect", path: "/hafenlicht" });
    expect(route("/Mila/Hafenlicht")).toEqual({ kind: "redirect", path: "/hafenlicht" });
    expect(route("/mila/kit")).toEqual({ kind: "redirect", path: "/media-kit" });
    expect(route("/Hafenlicht")).toEqual({ kind: "redirect", path: "/hafenlicht" });
    expect(route("/pressemappe")).toEqual({ kind: "redirect", path: "/media-kit" });
  });

  it("leads a fan's sign-up result (the form's relative 303, ADR 0122) on to the site, and answers nothing else", () => {
    expect(route("/de/fans/sent")).toEqual({ kind: "site", path: "/de/fans/sent" });
    expect(route("/ar/fans/sent/")).toEqual({ kind: "site", path: "/ar/fans/sent/" });
    for (const path of ["/de/fans/confirm", "/fr/fans/sent", "/de/app/settings", "/u/mila", "/u/ben", "/ben/hafenlicht", "/a/b/c", "/mila/a/b", "/x%2Fy", "/hafenlicht.pdf"]) {
      expect(route(path), path).toEqual({ kind: "notFound" });
    }
    // One word under a language is the creator's own namespace in that language, as "/app" is without one (ADR 0124):
    // a project of theirs or their 404, never a route of ours.
    expect(route("/de/app")).toEqual({ kind: "rewrite", path: "/u/mila/app", language: "de" });
    expect(route("/de/login")).toEqual({ kind: "rewrite", path: "/u/mila/login", language: "de" });
  });
});

describe("domainRoute and the booking flow (ADR 0110)", () => {
  const route = (path: string) => domainRoute(path, "mila");

  it("serves the flow at /termin and its bookable times at /termine", () => {
    expect(route("/termin")).toEqual({ kind: "booking", path: "/mila/termin", segment: "termin" });
    expect(route("/termin/")).toEqual({ kind: "booking", path: "/mila/termin", segment: "termin" });
    expect(route("/termine")).toEqual({ kind: "booking", path: "/mila/termine", segment: "termine" });
  });

  it("leads the page's own links and other spellings to the short form", () => {
    for (const path of ["/mila/termin", "/Mila/Termin", "/Termin"]) expect(route(path), path).toEqual({ kind: "redirect", path: "/termin" });
    expect(route("/mila/termine")).toEqual({ kind: "redirect", path: "/termine" });
    expect(route("/ben/termin")).toEqual({ kind: "notFound" });
    expect(route("/termin/slots")).toEqual({ kind: "notFound" });
  });

  it("puts a language in front of the name into the flow's query, its one place for it", () => {
    expect(route("/en/mila/termin")).toEqual({ kind: "redirect", path: "/termin", lang: "en" });
    expect(route("/ar/mila/termine")).toEqual({ kind: "redirect", path: "/termine", lang: "ar" });
  });

  it("leads the page where a visitor manages a booking on to the site", () => {
    expect(route("/de/termin")).toEqual({ kind: "site", path: "/de/termin" });
    expect(route("/ar/termin/")).toEqual({ kind: "site", path: "/ar/termin/" });
  });
});

describe("domainRoute in the page's languages (ADR 0124)", () => {
  const route = (path: string) => domainRoute(path, "mila");

  it("serves /<locale> and /<locale>/<part> in that language", () => {
    expect(route("/en")).toEqual({ kind: "rewrite", path: "/u/mila", language: "en" });
    expect(route("/ar/")).toEqual({ kind: "rewrite", path: "/u/mila", language: "ar" });
    expect(route("/en/hafenlicht")).toEqual({ kind: "rewrite", path: "/u/mila/hafenlicht", language: "en" });
    expect(route("/de/media-kit")).toEqual({ kind: "rewrite", path: "/u/mila/media-kit", language: "de" });
  });

  it("leaves the plain address and its parts to the visitor's language: no language in the route", () => {
    expect(route("/")).toEqual({ kind: "rewrite", path: "/u/mila" });
    expect(route("/hafenlicht")).toEqual({ kind: "rewrite", path: "/u/mila/hafenlicht" });
    expect("language" in route("/")).toBe(false);
  });

  it("leads the page's own links under a language (the footer's switcher) to the short form there, capital letters and kit words too", () => {
    for (const [path, to] of [
      ["/en/mila", "/en"],
      ["/en/mila/", "/en"],
      ["/en/Mila", "/en"],
      ["/en/mila/hafenlicht", "/en/hafenlicht"],
      ["/ar/Mila/Hafenlicht", "/ar/hafenlicht"],
      ["/en/Hafenlicht", "/en/hafenlicht"],
      ["/de/mila/kit", "/de/media-kit"],
      ["/de/presse", "/de/media-kit"],
      ["/en/mila/media-kit", "/en/media-kit"],
    ] as const) {
      expect(route(path), path).toEqual({ kind: "redirect", path: to });
    }
  });

  it("gives the PDFs no language address, as on linkyo.app", () => {
    for (const path of ["/en/cv", "/de/letter", "/en/mila/cv", "/en/Mila/CV"]) expect(route(path), path).toEqual({ kind: "notFound" });
    expect(route("/cv")).toEqual({ kind: "rewrite", path: "/u/mila/cv" });
  });

  it("still leads the fan list's result to the site, whatever the language rule does", () => {
    for (const path of ["/de/fans/sent", "/en/fans/sent", "/ar/fans/sent/"]) expect(route(path), path).toEqual({ kind: "site", path });
    // Other fan pages, another creator's links and deeper paths under a language are nobody's.
    for (const path of ["/en/fans/confirm", "/en/fans/unsubscribe", "/en/ben/hafenlicht", "/en/mila/a/b", "/en/u/mila"]) expect(route(path), path).toEqual({ kind: "notFound" });
  });

  it("never takes a language for a project: de, en and ar are no project addresses, and a language comes first", () => {
    for (const path of ["/en/en", "/de/ar", "/en/mila/de", "/EN", "/Ar"]) expect(route(path), path).toEqual({ kind: "notFound" });
    // "/fr" is no language of the site: one word, a project of theirs or their 404.
    expect(route("/fr")).toEqual({ kind: "rewrite", path: "/u/mila/fr" });
  });

  it("forwards a language's address to the same one on linkyo.app", () => {
    expect(linkyoPath({ path: "/u/mila", language: "en" })).toBe("/en/mila");
    expect(linkyoPath({ path: "/u/mila/hafenlicht", language: "ar" })).toBe("/ar/mila/hafenlicht");
    expect(linkyoPath({ path: "/u/mila/hafenlicht" })).toBe("/u/mila/hafenlicht");
    expect(forwardUrl("https://linkyo.app", linkyoPath({ path: "/u/mila/hafenlicht", language: "en" }), "?src=qr")).toBe("https://linkyo.app/en/mila/hafenlicht?src=qr");
  });
});

describe("forwardUrl", () => {
  it("names the same part of the page on its Linkyo address, and a site path as it is", () => {
    expect(forwardUrl("https://linkyo.app", "/u/mila", "")).toBe("https://linkyo.app/mila");
    expect(forwardUrl("https://linkyo.app", "/u/mila/hafenlicht", "?src=qr")).toBe("https://linkyo.app/mila/hafenlicht?src=qr");
    expect(forwardUrl("https://linkyo.app", "/de/fans/sent", "?state=sent&back=%2Fmila")).toBe("https://linkyo.app/de/fans/sent?state=sent&back=%2Fmila");
  });
});

describe("linkOrigin (sign-in e-mails' links, ADR 0125 decision 5a)", () => {
  const SITE = "https://linkyo.app";
  const on = hostConfig({ NEXT_PUBLIC_SITE_URL: SITE, VERCEL_URL: "linkyo-web-abc.vercel.app", LINKYO_APP_HOSTS: "linkyo.de", LINKYO_SUBDOMAINS: "on", ...VERCEL_ON }, true);

  it("keeps the request's own origin on Linkyo's own hosts: the site, its sibling, aliases, previews and this machine", () => {
    for (const origin of ["https://linkyo.app", "https://www.linkyo.app", "https://linkyo.de", "https://linkyo-web-abc.vercel.app", "https://linkyo-web-git-x.vercel.app", "http://localhost:3100", "http://127.0.0.1:3100", "http://[::1]:3100"]) {
      expect(linkOrigin(`${origin}/api/auth/code`, on, SITE), origin).toBe(new URL(origin).origin);
    }
  });

  it("names the site for any other host: a creator's domain, a subdomain, a name nobody has", () => {
    for (const origin of ["https://www.mila-musik.de", "https://WWW.Mila-Musik.DE:443", "https://mila.linkyo.app", "https://app.linkyo.app", "https://under_score.example"]) {
      expect(linkOrigin(`${origin}/api/auth/code`, on, SITE), origin).toBe(SITE);
    }
  });

  it("switched off, keeps every request's origin as before (nothing routes by host then)", () => {
    const off = hostConfig({ NEXT_PUBLIC_SITE_URL: SITE }, true);
    expect(linkOrigin("https://www.mila-musik.de/api/auth/code", off, SITE)).toBe("https://www.mila-musik.de");
    expect(linkOrigin("https://linkyo.app/api/auth/code", off, SITE)).toBe("https://linkyo.app");
    // The demo has no accounts: off whatever is set.
    expect(linkOrigin("https://www.mila-musik.de/api/auth/code", hostConfig({ ...VERCEL_ON }, false), SITE)).toBe("https://www.mila-musik.de");
  });
});
