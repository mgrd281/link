import { readdirSync } from "node:fs";
import path from "node:path";

import { unstable_doesMiddlewareMatch as runsFor, unstable_getResponseFromNextConfig as headersOf } from "next/experimental/testing/server";
import { NextRequest, type NextResponse } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { appManifest } from "../features/pwa/manifest";
import { SITE_PATHNAMES } from "../i18n/pathnames";
import { routing } from "../i18n/routing";
import type * as Areas from "./csp-areas";
import { plainPath } from "./plain-path";
import { sitemapEntries } from "./seo";

/**
 * One page, one spelling (src/proxy.ts). A mistake here locks everybody out, so it is asked of every address there is: the
 * app's own folders, the website's words in three languages, the sitemap, the installed app, the files, the API and the
 * links in our e-mails.
 */

const ORIGIN = "https://linkyo.app";
const APP = path.resolve(import.meta.dirname, "../app");

/** What stands for each part of an address that is not a fixed word; Arabic where a page's address may hold it. */
const SAMPLES: Record<string, string[]> = {
  "[username]": ["mila", "elena-novak"],
  "[key]": ["mila", "mila~en"],
  "[slug]": ["ronja-feldkamp", "x.y"],
  "[project]": ["hafenlicht"],
  "[direction]": ["poster"],
  "[id]": ["0f8fad5b-d9cb-469f-a165-70867728950e"],
  "[ref]": ["LK-7F3K2"],
  "[code]": ["mila_7", "ab%26c"],
  "[token]": ["Zm9v_-9.x"],
  "[kind]": ["withdrawal"],
  "[...rest]": ["nothing-here", "صفحة/غير-موجودة", "a%2Fb", "100%25", "f%C3%BCr-dich"],
};

/** Every page and route of a folder as addresses, route groups left out, in every language. */
function addressesIn(folder: string, at: string[] = [""]): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) return /^(?:page|route)\.tsx?$/.test(entry.name) ? at : [];
    const words = entry.name.startsWith("(") ? null : entry.name === "[locale]" ? [...routing.locales, "people"] : (SAMPLES[entry.name] ?? [entry.name]);
    return addressesIn(path.join(folder, entry.name), words === null ? at : at.flatMap((start) => words.map((word) => `${start}/${word}`)));
  });
}

const manifests = routing.locales.map((locale) => appManifest(locale, (key) => key, true));
const site = addressesIn(APP).map((address) => address || "/");
/** The addresses somebody opens: pages, with what follows them where it matters. */
const PAGES = [
  "/",
  ...site.filter((address) => !address.startsWith("/api/")),
  ...routing.locales.flatMap((locale) => Object.values(SITE_PATHNAMES).map((names) => `/${locale}${names[locale]}`)),
  ...sitemapEntries({ base: new URL(ORIGIN), payments: true }).map(({ url }) => url.slice(ORIGIN.length) || "/"),
  ...manifests.flatMap((manifest) => [manifest.start_url ?? "", manifest.share_target.action, ...(manifest.shortcuts ?? []).map(({ url }) => url)]),
  "/mila", "/mila/hafenlicht", "/mila/media-kit", "/mila/cv", "/mila/termin?service=s1&lang=en", "/Mila", "/صفحتي",
  "/de/app/share?title=Neu&url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F1%3Fsi%3D2",
  "/de/login?next=%2Fcheckout%2Fservice%3Fpackage%3Dstart", "/de/login?link=expired", "/ar/signup?name=mila&display=%D9%85%D9%8A%D9%84%D8%A7",
  "/de/checkout/done?session_id=cs_test_a1B2",
];
/** Never the proxy's: the API with the links in our e-mails among it, Next's own paths, files. */
const NEVER = [
  ...site.filter((address) => address.startsWith("/api/")),
  "/api/auth/confirm?token_hash=pkce_0a%2Bb%3D%3D&type=magiclink&next=%2Fde%2Fapp%2Fsettings",
  "/api/auth/confirm?code=%61%62&next=/ar/app",
  "/_next/image?url=https%3A%2F%2Fi.ytimg.com%2Fvi%2Fa%2Fhq.jpg&w=256&q=75", "/_next/static/chunks/app/%5Blocale%5D/page-1a2b.js", "/_vercel/insights/script.js",
  "/robots.txt", "/sitemap.xml", "/favicon.svg",
  ...manifests.flatMap((manifest) => [...(manifest.icons ?? []), ...manifest.screenshots].map(({ src }) => src)),
];

const pathOf = (address: string): string => new URL(address, ORIGIN).pathname;

// next-intl's middleware does not load outside Next (src/proxy.test.ts): whatever reaches it here is answered "go on".
vi.mock("next-intl/middleware", async () => {
  const { NextResponse } = await import("next/server");
  return { default: () => () => NextResponse.next({ headers: { "x-intl": "1" } }) };
});

type Proxy = (request: NextRequest) => NextResponse;
interface Loaded { proxy: Proxy; config: { matcher: string[] } }
/** The proxy of a build with real accounts, and of the demo. */
async function load(accounts: boolean): Promise<Loaded> {
  vi.resetModules();
  vi.doMock("./supabase/config", () => ({ supabaseEnabled: accounts, SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "" }));
  const { default: proxy, config } = await import("../proxy");
  vi.doUnmock("./supabase/config");
  // Without the custom domains' switch (ADR 0125) the proxy answers at once, never with a promise.
  return { proxy: proxy as Proxy, config };
}

/** A path as its single characters, an encoded one in one piece. */
const pieces = (pathname: string): string[] => pathname.match(/%[0-9a-f]{2}|[^%]/gi) ?? [];
const hex = (character: string): string => `%${character.charCodeAt(0).toString(16).padStart(2, "0")}`;
const DROPPED = ["%20", "%09", "%0a", "%0D", "%00", "%7F"];

/** Whether an address with a dot is a page's: it has a language. */
const isFile = (pathname: string): boolean => pathname.includes(".") && !/^\/(?:de|en|ar)\//.test(pathname);

/** Other spellings of a path: each letter alone encoded, all of them, and what a server drops, at every place (not with a dot). */
function spellings(pathname: string): string[] {
  const parts = pieces(pathname);
  const dot = parts.indexOf(".");
  const letter = (part: string) => /^[\w.~-]$/.test(part);
  const at = (index: number, text: string) => [...parts.slice(0, index), text, ...parts.slice(index)].join("");
  return [
    ...parts.flatMap((part, index) => (letter(part) ? [[...parts.slice(0, index), index % 2 ? hex(part).toUpperCase() : hex(part), ...parts.slice(index + 1)].join("")] : [])),
    parts.map((part) => (letter(part) ? hex(part) : part)).join(""),
    ...(dot < 0 ? parts.map((_part, index) => at(index + 1, DROPPED[index % DROPPED.length] ?? "%20")) : []),
  ].filter((spelling) => spelling !== pathname);
}

describe("the plain spelling of an address", () => {
  it("knows the table is whole: every folder, three languages, the API and files", () => {
    expect(site.length).toBeGreaterThan(250);
    for (const address of ["/de/admin/customers", "/ar/app/settings/legal", "/en/i/mila_7", "/u/mila/hafenlicht", "/b/mila~en", "/api/auth/confirm", "/de/p/ronja-feldkamp/termin"]) expect(site).toContain(address);
    for (const address of ["/en/features", "/ar/pricing", "/de/ueber-uns", "/de/app?source=app"]) expect(PAGES).toContain(address);
  });

  it("is the address itself for every address of ours, whatever its query says", () => {
    for (const address of [...PAGES, ...NEVER]) expect(plainPath(pathOf(address)), address).toBeNull();
  });

  it("leaves every other encoding alone, in an odd address too", () => {
    for (const address of ["/de/%D8%B5%D9%81%D8%AD%D8%A9", "/de/a%2Fb", "/de/a%2fb", "/de/100%25", "/de/%2541dmin", "/de/a%3Fb%23c", "/de/%5Cx", "/de/f%C3%BCr", "/de/%C2%A0"]) expect(plainPath(address), address).toBeNull();
    expect(plainPath("/%64e/%D8%B5%D9%81/%6c%25%2F")).toBe("/de/%D8%B5%D9%81/l%25%2F");
  });

  it("is never the API's, Next's or Vercel's address, and nothing for one that is not well formed", () => {
    for (const address of ["/%61pi/auth/confirm", "/ap%69", "/%5fnext/image", "/_verce%6c/x", "/de/%2E%20%2E/%61pi/x", "/de/%6Cogin%", "/de/%6Cogin/%zz", "/%"]) expect(plainPath(address), address).toBeNull();
    expect(plainPath("/%61piary")).toBe("/apiary");
  });

  it("is never a file's, whatever its name holds; an address with a dot and a language may be a page", () => {
    for (const address of ["/media/my%20clip.mp4", "/media/%66oo.jpg", "/%66avicon.svg", "/screenshots/de/%70age.jpg", "/de/p/x.y%20", "/de/p/x.y%26z"]) expect(plainPath(address), address).toBeNull();
    expect(plainPath("/de/%61dmin/customers/x.y")).toBe("/de/admin/customers/x.y");
    expect(plainPath("/%64e/app/sw.js%20")).toBe("/de/app/sw.js%20");
  });

  it("is always a path of this site, with one slash at a time and none at the end", () => {
    for (const [written, plain] of [
      ["/%09/evil", "/evil"],
      ["/%20%2F", "/%2F"],
      ["/%0a/%0d/evil/%20", "/evil"],
      ["/%09\\evil", "/evil"],
      ["/de/%2E%20%2E/%09/evil", "/evil"],
      ["/%20", "/"],
      ["/de/%20/login", "/de/login"],
      ["/de/login/%20", "/de/login"],
    ] as const) expect(plainPath(written), written).toBe(plain);
  });

  it("has one spelling: asked again, there is nothing left to change (every address, and 20,000 random ones)", () => {
    for (const address of [...PAGES, ...NEVER]) {
      for (const spelling of spellings(pathOf(address))) {
        const plain = plainPath(pathOf(spelling));
        if (plain !== null) expect(plainPath(pathOf(plain)), `${spelling} → ${plain}`).toBeNull();
      }
    }
    // A fixed row of numbers: the same addresses in every run.
    let seed = 20261224;
    const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    const PARTS = ["/", "/", "de", "a", ".", "..", "~", "%", "%25", "%2F", "%5C", "%2E", "%2e", "%61", "%20", "%09", "%0A", "%00", "%7f", "%D8%A8", "%6", "1", "\\", "api", "_next"];
    for (let round = 0; round < 20_000; round += 1) {
      const address = pathOf(`/${Array.from({ length: 1 + next(9) }, () => PARTS[next(PARTS.length)] ?? "").join("").replace(/^[/\\]+/, "")}`);
      const plain = plainPath(address);
      if (plain === null) continue;
      expect(plain, address).toMatch(/^\/(?!\/)/);
      expect(pathOf(plain), address).toBe(plain);
      expect(plainPath(plain), `${address} → ${plain}`).toBeNull();
    }
  });
});

describe.each([["real accounts", true], ["the demo", false]] as const)("the proxy with %s", (_name, accounts) => {
  let live: Loaded;
  beforeAll(async () => {
    live = await load(accounts);
  });
  const answer = (address: string) => live.proxy(new NextRequest(`${ORIGIN}${address}`));
  const isAsked = (address: string) => runsFor({ config: live.config, url: `${ORIGIN}${address}` });

  it("never redirects an address of ours for its spelling", () => {
    for (const address of PAGES) {
      const location = isAsked(address) ? answer(address).headers.get("location") : null;
      // "/Mila" is led to "/mila", as before: a creator's address is written small.
      expect(location, address).toBe(accounts && address === "/Mila" ? `${ORIGIN}/mila` : null);
    }
    for (const address of NEVER) expect(isAsked(address), address).toBe(false);
  });

  it("answers any other spelling with one permanent redirect to the plain address, its query kept", () => {
    let asked = 0;
    for (const address of PAGES.filter((page) => page !== "/Mila" && !page.includes("#"))) {
      const { pathname, search } = new URL(address, ORIGIN);
      if (isFile(pathname)) continue;
      for (const spelling of new Set(spellings(pathname).map(pathOf))) {
        // Dots written another way are the browser's to resolve: such an address never arrives here.
        if (spelling === pathname) continue;
        asked += 1;
        expect(isAsked(spelling), spelling).toBe(true);
        const response = answer(`${spelling}${search}`);
        expect(response.status, spelling).toBe(308);
        expect(response.headers.get("location"), spelling).toBe(`${ORIGIN}${pathname}${search}`);
      }
    }
    expect(asked).toBeGreaterThan(10_000);
  });

  it("lets an address with a dot and another encoding through as before: a file is not a page in a language", () => {
    for (const address of ["/media/f%C3%BCr.jpg", "/media/my%20clip.mp4", "/media/%66oo.jpg", "/de/p/x.y%26z", "/de/p/x.y%20"]) {
      expect(isAsked(address)).toBe(true);
      const response = answer(address);
      expect([response.status, response.headers.get("location"), response.headers.get("x-intl")], address).toEqual([200, null, null]);
    }
  });
});

describe("the enforced policy and the spelling of an address", () => {
  it("every spelling of a page under an enforced policy has the header or leads to the address that has it", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.doMock("./csp-areas", async (original) => {
      const actual = await original<typeof Areas>();
      return { ...actual, enforcedSources: (on?: Parameters<typeof actual.enforcedSources>[0]) => actual.enforcedSources(on ?? { website: true, signIn: true, team: true }) };
    });
    const { default: nextConfig } = await import("../../next.config");
    vi.doUnmock("./csp-areas");
    vi.unstubAllEnvs();
    const headers = { headers: () => nextConfig.headers?.() ?? Promise.resolve([]) };
    const enforced = async (address: string) => (await headersOf({ url: `${ORIGIN}${address}`, nextConfig: headers })).headers.has("content-security-policy");
    const pages = ["/de", "/en/features", "/ar/login", "/de/admin/customers", "/de/termin", "/de/p/mila/termin", "/mila/termin"];
    for (const address of pages) {
      expect(await enforced(address), address).toBe(true);
      const odd = spellings(address);
      // The header alone misses them: that is what the redirect is for.
      expect((await Promise.all(odd.map(enforced))).includes(false), address).toBe(true);
      for (const spelling of odd) expect(plainPath(pathOf(spelling)) ?? pathOf(spelling), spelling).toBe(address);
    }
  });
});
