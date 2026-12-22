import { createSocket, type Socket } from "node:dgram";
import { readFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createDnsResolve, createSafeFetcher, DEFAULTS, DNS_TIMEOUT_MS, isPublicAddress, pinnedLookup, type ResolvedAddress } from "./safe-fetch";

// ── A local test server standing in for several sites (told apart by the Host header) ─────────────

let server: Server;
let port = 0;
const MiB = 1_048_576;
/** Every request the server got: its path and the headers a condition or a type is asked for with. */
const seen: { path: string; accept: string | undefined; ifNoneMatch: string | undefined; ifModifiedSince: string | undefined }[] = [];
const ETAG = '"cal-7"';
const MODIFIED = "Tue, 22 Dec 2026 18:00:00 GMT";
const CALENDAR = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:probe@example.org\r\nSUMMARY:Probe für Linkyo\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

/** The answers of /endless that are still being sent, by what was asked. */
const endless = new Map<string, ServerResponse>();

beforeAll(async () => {
  server = createServer((req, res) => {
    const host = (req.headers.host ?? "").split(":")[0];
    const url = new URL(req.url ?? "/", "http://x");
    seen.push({ path: url.pathname, accept: req.headers.accept, ifNoneMatch: req.headers["if-none-match"], ifModifiedSince: req.headers["if-modified-since"] });
    const html = (body: string) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(body);
    };
    if (url.pathname === "/robots.txt") {
      // A site whose robots.txt never arrives.
      if (host === "slow-robots.test") return;
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(host === "blocked.test" ? "User-agent: LinkyoImport\nDisallow: /\n" : "User-agent: *\nDisallow: /secret\n");
      return;
    }
    switch (url.pathname) {
      case "/page":
        html(`<title>${host ?? ""}</title><p>${req.headers["user-agent"] ?? ""}|${req.headers["accept-language"] ?? ""}|${req.headers.cookie ?? "no-cookie"}</p>`);
        return;
      case "/redirect-private":
        res.writeHead(302, { location: `http://private.test:${String(port)}/page` });
        res.end();
        return;
      case "/redirect-outside":
        res.writeHead(301, { location: `http://other.test:${String(port)}/page` });
        res.end();
        return;
      case "/redirect-robots":
        res.writeHead(302, { location: `http://blocked.test:${String(port)}/page` });
        res.end();
        return;
      case "/redirect-slow-robots":
        // Uses up more than half of the caller's second, then sends them to the site above.
        setTimeout(() => {
          res.writeHead(302, { location: `http://slow-robots.test:${String(port)}/page` });
          res.end();
        }, 600);
        return;
      case "/redirect-relative":
        res.writeHead(307, { location: "/page?from=redirect" });
        res.end();
        return;
      case "/big": {
        res.writeHead(200, { "content-type": "text/html" });
        const chunk = "a".repeat(64 * 1024);
        let sent = 0;
        const pump = () => {
          while (sent < 2 * MiB) {
            sent += chunk.length;
            if (!res.write(chunk)) {
              res.once("drain", pump);
              return;
            }
          }
          res.end();
        };
        pump();
        return;
      }
      case "/gzip-big":
        res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
        res.end(gzipSync(Buffer.alloc(2 * MiB, "b")));
        return;
      case "/gzip-small":
        res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
        res.end(gzipSync(Buffer.from("<p>hello</p>")));
        return;
      case "/png":
        res.writeHead(200, { "content-type": "image/png" });
        res.end("png");
        return;
      case "/calendar":
        // A calendar subscription (B7): the type as providers send it, or as ?type= says.
        res.writeHead(200, { "content-type": url.searchParams.get("type") ?? "text/calendar; charset=UTF-8" });
        res.end(CALENDAR);
        return;
      case "/calendar-untyped":
        res.writeHead(200);
        res.end(CALENDAR);
        return;
      case "/calendar-latin1":
        res.writeHead(200, { "content-type": "text/plain; charset=ISO-8859-1" });
        res.end(Buffer.from(CALENDAR, "latin1"));
        return;
      case "/validators":
        // A page that can be asked "changed since?": 304 to its own validators, else the page with them.
        if (req.headers["if-none-match"] === ETAG || (!req.headers["if-none-match"] && req.headers["if-modified-since"] === MODIFIED)) {
          res.writeHead(304, { etag: ETAG, "last-modified": MODIFIED });
          res.end();
          return;
        }
        res.writeHead(200, { "content-type": "text/calendar; charset=UTF-8", etag: ETAG, "last-modified": MODIFIED });
        res.end(CALENDAR);
        return;
      case "/validators-given":
        // The validators as ?etag= and ?modified= say (latin1, as they travel).
        res.writeHead(200, { "content-type": "text/calendar", etag: url.searchParams.get("etag") ?? "", "last-modified": url.searchParams.get("modified") ?? "" });
        res.end(CALENDAR);
        return;
      case "/redirect-validators":
        res.writeHead(302, { location: `http://other.test:${String(port)}/validators`, etag: '"of-the-redirect"' });
        res.end();
        return;
      case "/not-modified":
        // Answers 304 whatever it is asked.
        res.writeHead(304);
        res.end();
        return;
      case "/calendar-8mib": {
        // Exactly 8 MiB of calendar, or one byte more with ?over.
        const body = Buffer.alloc(8 * MiB + (url.searchParams.has("over") ? 1 : 0), "x");
        body.write(CALENDAR);
        res.writeHead(200, { "content-type": "text/calendar; charset=UTF-8" });
        res.end(body);
        return;
      }
      case "/missing":
        res.writeHead(404, { "content-type": "text/html" });
        res.end("gone");
        return;
      case "/endless": {
        // The status, encoding and first bytes as asked, then a body that never ends while anybody reads it.
        const status = Number(url.searchParams.get("status") ?? "200");
        const encoding = url.searchParams.get("encoding");
        res.writeHead(status, {
          "content-type": "text/html",
          ...(status < 400 && status >= 300 ? { location: `http://site.test:${String(port)}/page` } : {}),
          ...(encoding ? { "content-encoding": encoding } : {}),
        });
        endless.set(url.search, res);
        res.once("close", () => endless.delete(url.search));
        // Behind a whole gzip body, zeros are padding: the page is read, and they go on.
        const padded = url.searchParams.has("padded");
        if (padded) res.write(gzipSync(Buffer.from("<p>hello</p>")));
        const chunk = Buffer.alloc(16 * 1024, padded ? 0 : "a");
        const more = () => {
          if (res.destroyed) return;
          // A pause between two pieces: the test must stop at the socket, not at a busy machine.
          if (res.write(chunk)) setTimeout(more, 5);
          else res.once("drain", more);
        };
        more();
        return;
      }
      case "/slow":
        // Never answers: the fetcher's total time limit must end it.
        return;
      case "/secret":
        html("secret");
        return;
      default: {
        const hop = /^\/chain\/(\d+)$/.exec(url.pathname);
        if (hop) {
          const next = Number(hop[1]) + 1;
          res.writeHead(302, { location: `/chain/${String(next)}` });
          res.end();
          return;
        }
        res.writeHead(500);
        res.end();
      }
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const ADDRESSES: Record<string, ResolvedAddress[]> = {
  "site.test": [{ address: "127.0.0.1", family: 4 }],
  "other.test": [{ address: "127.0.0.1", family: 4 }],
  "blocked.test": [{ address: "127.0.0.1", family: 4 }],
  "slow-robots.test": [{ address: "127.0.0.1", family: 4 }],
  "private.test": [{ address: "10.0.0.1", family: 4 }],
  "mixed.test": [
    { address: "93.184.216.34", family: 4 },
    { address: "10.0.0.5", family: 4 },
  ],
};

/** The signals handed to lookups of slow-dns.test, whose name server never answers. */
const slowLookups: AbortSignal[] = [];

const resolve = vi.fn((host: string, signal: AbortSignal) => {
  if (host === "slow-dns.test") {
    slowLookups.push(signal);
    return new Promise<ResolvedAddress[]>(() => undefined);
  }
  const found = ADDRESSES[host];
  return found ? Promise.resolve(found) : Promise.reject(new Error("ENOTFOUND"));
});

const fetcher = (overrides: Parameters<typeof createSafeFetcher>[0] = {}) =>
  createSafeFetcher({ resolve, protocol: "http:", allowLoopbackForTests: true, port, totalTimeoutMs: 3_000, connectTimeoutMs: 1_000, ...overrides });

const at = (host: string, path: string) => `http://${host}:${String(port)}${path}`;

// ── Addresses ────────────────────────────────────────────────────────────────

describe("isPublicAddress", () => {
  it.each([
    "0.0.0.0",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.1",
    "192.0.2.10",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "240.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:10.0.0.1",
    "::ffff:93.184.216.34",
    "::a00:1",
    "64:ff9b::a00:1",
    "64:ff9b:1::a00:1",
    "100::1",
    "fc00::1",
    "fd00:ec2::254",
    "fe80::1",
    "fe80::1%eth0",
    "fec0::1",
    "ff02::1",
    "2001:db8::1",
    "2002:a00:1::1",
    "2001:0:4136:e378:8000:63bf:f5ff:fffe",
    "2001:2::1",
    "not an ip",
  ])("refuses %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each(["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700::1", "2a00:1450:4001:80b::200e", "2002:5db8:d822::1", "2001:0:4136:e378:8000:63bf:a247:27cb"])("allows %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });
});

describe("pinnedLookup", () => {
  it("answers only the checked address, as a list when asked for all and as (address, family) otherwise", () => {
    const lookup = pinnedLookup("93.184.216.34", 4);
    const all = vi.fn();
    lookup("evil.example", { all: true }, all);
    expect(all).toHaveBeenCalledWith(null, [{ address: "93.184.216.34", family: 4 }]);
    const one = vi.fn();
    lookup("evil.example", { all: false }, one);
    expect(one).toHaveBeenCalledWith(null, "93.184.216.34", 4);
  });
});

describe("DEFAULTS", () => {
  it("are production settings: https, 3 s / 8 s, 1 MiB, 3 redirects, no test switches", () => {
    expect(DEFAULTS.protocol).toBe("https:");
    expect(DEFAULTS.connectTimeoutMs).toBe(3_000);
    expect(DEFAULTS.totalTimeoutMs).toBe(8_000);
    expect(DEFAULTS.maxBytes).toBe(MiB);
    expect(DEFAULTS.maxRedirects).toBe(3);
    expect(DEFAULTS).not.toHaveProperty("port");
    expect(DEFAULTS).not.toHaveProperty("allowLoopbackForTests");
    expect(DEFAULTS.resolve).not.toBe(resolve);
    expect(DEFAULTS.userAgent()).toMatch(/^LinkyoImport\/1\.1 \(\+https?:\/\/.+\/de\/impressum\)$/);
  });

  it("refuse unsafe addresses before any DNS lookup", async () => {
    const lookups = vi.fn(() => Promise.resolve<ResolvedAddress[]>([{ address: "93.184.216.34", family: 4 }]));
    const production = createSafeFetcher({ resolve: lookups });
    for (const url of [
      "http://example.com/",
      "https://127.0.0.1/",
      "https://[::1]/",
      "https://user:pw@example.com/",
      "https://example.com:8443/",
      "https://localhost/",
      "https://intranet/",
      "https://printer.local/",
      "https://db.internal/",
      "https://app.localhost/",
      `https://example.com/${"a".repeat(2100)}`,
      "ftp://example.com/",
    ]) {
      expect(await production(url, { accept: "text/html" }), url).toEqual({ ok: false, reason: "blocked" });
    }
    expect(lookups).not.toHaveBeenCalled();
  });
});

// ── Fetching ─────────────────────────────────────────────────────────────────

describe("safe fetcher", () => {
  it("fetches a page with an honest user agent, the owner's language and no cookies", async () => {
    const result = await fetcher()(at("site.test", "/page"), { accept: "text/html", locale: "ar" });
    expect(result).toMatchObject({ ok: true, status: 200, contentType: "text/html", url: at("site.test", "/page") });
    if (!result.ok) return;
    expect(result.body).toContain("<title>site.test</title>");
    expect(result.body).toMatch(/LinkyoImport\/1\.1 \(\+.*\/de\/impressum\)\|ar\|no-cookie/);
  });

  it("refuses a host when any of its addresses is private", async () => {
    expect(await fetcher()(at("mixed.test", "/page"), { accept: "text/html" })).toEqual({ ok: false, reason: "blocked" });
    expect(await fetcher()(at("private.test", "/page"), { accept: "text/html" })).toEqual({ ok: false, reason: "blocked" });
    expect(await fetcher()(at("nowhere.test", "/page"), { accept: "text/html" })).toEqual({ ok: false, reason: "notFound" });
  });

  it("checks every redirect from the top: a private host is refused", async () => {
    expect(await fetcher()(at("site.test", "/redirect-private"), { accept: "text/html" })).toEqual({ ok: false, reason: "blocked" });
  });

  it("asks allowHost on every hop: a redirect outside it is refused", async () => {
    const allowHost = vi.fn((host: string) => host === "site.test");
    expect(await fetcher()(at("site.test", "/redirect-outside"), { accept: "text/html", allowHost })).toEqual({ ok: false, reason: "blocked" });
    expect(allowHost).toHaveBeenCalledWith("site.test");
    expect(allowHost).toHaveBeenCalledWith("other.test");
  });

  it("checks robots.txt for every new host: a redirect to a host that disallows us stops", async () => {
    expect(await fetcher()(at("site.test", "/redirect-robots"), { accept: "text/html", robots: true })).toEqual({ ok: false, reason: "robots" });
    expect(await fetcher()(at("site.test", "/secret"), { accept: "text/html", robots: true })).toEqual({ ok: false, reason: "robots" });
    expect(await fetcher()(at("site.test", "/secret"), { accept: "text/html" })).toMatchObject({ ok: true });
  });

  it("returns the final address after redirects", async () => {
    const result = await fetcher()(at("site.test", "/redirect-relative"), { accept: "text/html", robots: true });
    expect(result).toMatchObject({ ok: true, url: at("site.test", "/page?from=redirect") });
  });

  it("follows at most three redirects", async () => {
    expect(await fetcher()(at("site.test", "/chain/1"), { accept: "text/html" })).toEqual({ ok: false, reason: "failed" });
  });

  it("streams the body and stops at 1 MiB, also when compressed", async () => {
    expect(await fetcher()(at("site.test", "/big"), { accept: "text/html" })).toEqual({ ok: false, reason: "tooLarge", status: 200 });
    expect(await fetcher()(at("site.test", "/gzip-big"), { accept: "text/html" })).toEqual({ ok: false, reason: "tooLarge", status: 200 });
    expect(await fetcher()(at("site.test", "/gzip-small"), { accept: "text/html" })).toMatchObject({ ok: true, body: "<p>hello</p>" });
  });

  it("reads only HTML", async () => {
    expect(await fetcher()(at("site.test", "/png"), { accept: "text/html" })).toEqual({ ok: false, reason: "type", status: 200 });
  });

  it("reads a calendar sent as text/calendar; charset=UTF-8 when asked for text/calendar, umlauts intact (B7)", async () => {
    const result = await fetcher()(at("site.test", "/calendar"), { accept: "text/calendar" });
    expect(result).toMatchObject({ ok: true, status: 200, contentType: "text/calendar", url: at("site.test", "/calendar") });
    if (!result.ok) return;
    expect(result.body).toBe(CALENDAR);
    expect(result.body).toContain("SUMMARY:Probe für Linkyo");
  });

  it.each(["TEXT/Calendar;charset=utf-8", "text/calendar", 'text/calendar; method=PUBLISH; charset="UTF-8"'])("reads a calendar whose type is written %s", async (type) => {
    const result = await fetcher()(at("site.test", `/calendar?type=${encodeURIComponent(type)}`), { accept: "text/calendar" });
    expect(result).toMatchObject({ ok: true, contentType: "text/calendar", body: CALENDAR });
  });

  // Many servers know no type for .ics files. Whoever asks for a calendar checks the text itself (parseBusy refuses
  // what is no calendar), so the types such a server falls back to pass too.
  it.each([
    "text/plain",
    "text/plain; charset=UTF-8",
    "application/octet-stream",
    "binary/octet-stream",
    "application/ics",
    "application/x-ics",
    "text/x-vcalendar",
    "Text/X-vCalendar; charset=utf-8",
  ])("reads a calendar served as %s when asked for a calendar", async (type) => {
    const result = await fetcher()(at("site.test", `/calendar?type=${encodeURIComponent(type)}`), { accept: "text/calendar" });
    expect(result).toMatchObject({ ok: true, contentType: type.split(";")[0]?.toLowerCase(), body: CALENDAR });
  });

  it("reads a calendar without a type, and one in the charset its type names", async () => {
    expect(await fetcher()(at("site.test", "/calendar-untyped"), { accept: "text/calendar" })).toMatchObject({ ok: true, contentType: "", body: CALENDAR });
    expect(await fetcher()(at("site.test", "/calendar-latin1"), { accept: "text/calendar" })).toMatchObject({ ok: true, contentType: "text/plain", body: CALENDAR });
  });

  it.each(["text/html", "text/html; charset=utf-8", "application/xhtml+xml", "application/json", "text/csv", "image/png"])("refuses %s when asked for a calendar", async (type) => {
    const url = at("site.test", `/calendar?type=${encodeURIComponent(type)}`);
    expect(await fetcher()(url, { accept: "text/calendar" })).toEqual({ ok: false, reason: "type", status: 200 });
  });

  it("refuses a calendar, a plain text and a page without a type when asked for HTML", async () => {
    expect(await fetcher()(at("site.test", "/calendar"), { accept: "text/html" })).toEqual({ ok: false, reason: "type", status: 200 });
    expect(await fetcher()(at("site.test", "/calendar?type=text/plain"), { accept: "text/html" })).toEqual({ ok: false, reason: "type", status: 200 });
    expect(await fetcher()(at("site.test", "/calendar-untyped"), { accept: "text/html" })).toEqual({ ok: false, reason: "type", status: 200 });
  });

  it("says in Accept what it takes: a calendar first, the rest behind it; any other type alone", async () => {
    seen.length = 0;
    await fetcher()(at("site.test", "/calendar"), { accept: "text/calendar" });
    await fetcher()(at("site.test", "/page"), { accept: "text/html", robots: true });
    expect(seen.map(({ path, accept }) => ({ path, accept }))).toEqual([
      { path: "/calendar", accept: "text/calendar, text/plain;q=0.5, */*;q=0.1" },
      { path: "/robots.txt", accept: "text/plain" },
      { path: "/page", accept: "text/html" },
    ]);
  });

  it("reads a calendar of exactly 8 MiB with maxBytes 8 MiB, and refuses one byte more (B7)", async () => {
    const calendars = fetcher({ totalTimeoutMs: 15_000 });
    const full = await calendars(at("site.test", "/calendar-8mib"), { accept: "text/calendar", maxBytes: 8 * MiB });
    expect(full).toMatchObject({ ok: true, contentType: "text/calendar" });
    if (full.ok) {
      expect(Buffer.byteLength(full.body)).toBe(8 * MiB);
      expect(full.body.startsWith(CALENDAR)).toBe(true);
    }
    const over = await calendars(at("site.test", "/calendar-8mib?over"), { accept: "text/calendar", maxBytes: 8 * MiB });
    expect(over).toEqual({ ok: false, reason: "tooLarge", status: 200 });
    // Without its own limit a calendar gets the 1 MiB default.
    expect(await calendars(at("site.test", "/calendar-8mib"), { accept: "text/calendar" })).toEqual({ ok: false, reason: "tooLarge", status: 200 });
  });

  describe("asked whether a file changed (`conditional`, B7)", () => {
    const ask = (path: string, conditional?: { etag?: string | null; lastModified?: string | null }, host = "site.test") => {
      seen.length = 0;
      return fetcher()(at(host, path), { accept: "text/calendar", ...(conditional ? { conditional } : {}) });
    };

    it("returns the ETag and Last-Modified of an answer", async () => {
      expect(await ask("/validators")).toEqual({
        ok: true,
        url: at("site.test", "/validators"),
        status: 200,
        contentType: "text/calendar",
        body: CALENDAR,
        etag: ETAG,
        lastModified: MODIFIED,
      });
      expect(seen).toEqual([expect.objectContaining({ path: "/validators", ifNoneMatch: undefined, ifModifiedSince: undefined })]);
      expect(await ask("/calendar")).not.toHaveProperty("etag");
      expect(await ask("/calendar")).not.toHaveProperty("lastModified");
    });

    it("sends If-None-Match and If-Modified-Since, and turns a 304 into notModified", async () => {
      const notModified = { ok: true, notModified: true, url: at("site.test", "/validators"), status: 304, contentType: "", body: "" };
      expect(await ask("/validators", { etag: ETAG, lastModified: MODIFIED })).toEqual(notModified);
      expect(seen).toEqual([expect.objectContaining({ ifNoneMatch: ETAG, ifModifiedSince: MODIFIED })]);
      expect(await ask("/validators", { etag: ETAG })).toEqual(notModified);
      expect(seen).toEqual([expect.objectContaining({ ifNoneMatch: ETAG, ifModifiedSince: undefined })]);
      expect(await ask("/validators", { etag: null, lastModified: MODIFIED })).toEqual(notModified);
      expect(seen).toEqual([expect.objectContaining({ ifNoneMatch: undefined, ifModifiedSince: MODIFIED })]);
    });

    it("reads the file again when it changed", async () => {
      expect(await ask("/validators", { etag: '"cal-6"', lastModified: MODIFIED })).toMatchObject({ ok: true, status: 200, body: CALENDAR, etag: ETAG });
      expect(await ask("/validators", { etag: '"cal-6"' })).not.toHaveProperty("notModified");
    });

    it("asks on every hop, and never for a robots.txt", async () => {
      seen.length = 0;
      const result = await fetcher()(at("site.test", "/redirect-validators"), { accept: "text/calendar", robots: true, conditional: { etag: ETAG } });
      expect(result).toEqual({ ok: true, notModified: true, url: at("other.test", "/validators"), status: 304, contentType: "", body: "" });
      expect(seen.map(({ path, ifNoneMatch }) => ({ path, ifNoneMatch }))).toEqual([
        { path: "/robots.txt", ifNoneMatch: undefined },
        { path: "/redirect-validators", ifNoneMatch: ETAG },
        { path: "/robots.txt", ifNoneMatch: undefined },
        { path: "/validators", ifNoneMatch: ETAG },
      ]);
      // A redirect's own ETag is not the file's.
      expect(await ask("/redirect-validators")).toMatchObject({ ok: true, status: 200, etag: ETAG });
    });

    it("takes a 304 nobody asked for as a failure, as ever", async () => {
      const failed = { ok: false, reason: "failed", status: 304 };
      expect(await ask("/not-modified")).toEqual(failed);
      expect(await ask("/not-modified", {})).toEqual(failed);
      expect(await ask("/not-modified", { etag: null, lastModified: null })).toEqual(failed);
      // Nothing usable to send: nothing was asked.
      expect(await ask("/not-modified", { etag: "", lastModified: " " })).toEqual(failed);
      expect(await ask("/not-modified", { etag: ETAG })).toMatchObject({ ok: true, notModified: true });
    });

    it("sends only values a header can carry", async () => {
      for (const etag of ['"a b"', '"ü"', '"a"\r\nX-Evil: 1', `"${"x".repeat(200)}"`]) {
        expect(await ask("/validators", { etag }), etag).toMatchObject({ ok: true, status: 200 });
        expect(seen, etag).toEqual([expect.objectContaining({ ifNoneMatch: undefined, ifModifiedSince: undefined })]);
      }
      for (const lastModified of ["Tue\r\nX-Evil: 1", "heute, früh", "x".repeat(65)]) {
        expect(await ask("/validators", { lastModified }), lastModified).toMatchObject({ ok: true, status: 200 });
        expect(seen, lastModified).toEqual([expect.objectContaining({ ifNoneMatch: undefined, ifModifiedSince: undefined })]);
      }
    });

    it("drops an answer's validator that is too long or not printable ASCII", async () => {
      const given = (etag: string, modified: string) => ask(`/validators-given?etag=${encodeURIComponent(etag)}&modified=${encodeURIComponent(modified)}`);
      const longest = `"${"e".repeat(198)}"`;
      expect(await given(longest, "m".repeat(64))).toMatchObject({ ok: true, etag: longest, lastModified: "m".repeat(64) });
      for (const [etag, modified] of [
        [`"${"e".repeat(199)}"`, "m".repeat(65)],
        ['"ü"', "früh"],
        ['"a b"', ""],
        ["", " "],
      ] as const) {
        const result = await given(etag, modified);
        expect(result).toMatchObject({ ok: true, body: CALENDAR });
        expect(result, etag).not.toHaveProperty("etag");
        expect(result, modified).not.toHaveProperty("lastModified");
      }
    });
  });

  it("reports a missing page", async () => {
    expect(await fetcher()(at("site.test", "/missing"), { accept: "text/html" })).toEqual({ ok: false, reason: "notFound", status: 404 });
  });

  // B7: the calendar job asks addresses its users chose, every 15 minutes. What is left of an answer is nobody's to pay for.
  it.each([
    ["a redirect", "status=302", { ok: true, status: 200 }],
    ["a redirect it does not follow", "status=302&far", { ok: false, reason: "failed" }],
    ["404", "status=404", { ok: false, reason: "notFound", status: 404 }],
    ["410", "status=410", { ok: false, reason: "notFound", status: 410 }],
    ["500", "status=500", { ok: false, reason: "failed", status: 500 }],
    ["a body in an encoding it does not read", "encoding=compress", { ok: false, reason: "failed", status: 200 }],
    ["a body that is not gzip as it says", "encoding=gzip", { ok: false, reason: "failed", status: 200 }],
    ["a gzip body with an endless rest", "encoding=gzip&padded", { ok: true, body: "<p>hello</p>" }],
    ["a body above the limit", "status=200", { ok: false, reason: "tooLarge", status: 200 }],
  ])("closes the connection once it has answered: %s", async (_name, query, expected) => {
    const read = fetcher({ maxRedirects: query.endsWith("far") ? 0 : 3 });
    expect(await read(at("site.test", `/endless?${query}`), { accept: "text/html", maxBytes: 64 * 1024 })).toMatchObject(expected);
    await vi.waitFor(() => expect([...endless.keys()]).not.toContain(`?${query}`), { timeout: 1_000 });
  });

  it("gives up at its total time limit", async () => {
    const started = Date.now();
    expect(await fetcher({ totalTimeoutMs: 300 })(at("site.test", "/slow"), { accept: "text/html" })).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  // ssrf-3: the limit is for the whole call. A name lookup had none at all …
  it("gives up at its total time limit while a name is being looked up, and tells the lookup", async () => {
    const started = Date.now();
    expect(await fetcher({ totalTimeoutMs: 300 })(at("slow-dns.test", "/page"), { accept: "text/html", robots: true })).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(slowLookups.at(-1)?.aborted).toBe(true);
  });

  // … and every robots.txt on the way started a clock of its own (here: 0.6 s + 1 s, answered as "robots").
  it("reads robots.txt on the same clock: a redirect to a site whose robots.txt never arrives ends at the limit", async () => {
    const started = Date.now();
    expect(await fetcher({ totalTimeoutMs: 1_000 })(at("site.test", "/redirect-slow-robots"), { accept: "text/html", robots: true })).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(1_300);
    // Nothing is kept from the failed read: the next call asks again (and fails on its own clock).
    expect(await fetcher({ totalTimeoutMs: 200 })(at("slow-robots.test", "/page"), { accept: "text/html", robots: true })).toEqual({ ok: false, reason: "timeout" });
  });

  it("says timeout, not 'no such site', when the name lookup itself ran out of time", async () => {
    const timedOut = Object.assign(new Error("queryA ETIMEOUT"), { code: "ETIMEOUT" });
    expect(await fetcher({ resolve: () => Promise.reject(timedOut) })(at("site.test", "/page"), { accept: "text/html" })).toEqual({ ok: false, reason: "timeout" });
    const missing = Object.assign(new Error("queryA ENOTFOUND"), { code: "ENOTFOUND" });
    expect(await fetcher({ resolve: () => Promise.reject(missing) })(at("site.test", "/page"), { accept: "text/html" })).toEqual({ ok: false, reason: "notFound" });
  });

  it("marks a lookup the name servers could not answer: the name may well exist", async () => {
    const answers = (code: string) => fetcher({ resolve: () => Promise.reject(Object.assign(new Error(`queryA ${code}`), { code })) })(at("site.test", "/page"), { accept: "text/html" });
    for (const code of ["ESERVFAIL", "EREFUSED", "ECONNREFUSED", "EBADRESP"]) expect(await answers(code), code).toEqual({ ok: false, reason: "notFound", unanswered: true });
    for (const code of ["ENOTFOUND", "ENODATA", "EBADNAME"]) expect(await answers(code), code).toEqual({ ok: false, reason: "notFound" });
  });
});

// ── Name lookups (against a local name server) ───────────────────────────────

describe("createDnsResolve", () => {
  let answering: Socket;
  let silent: Socket;

  /** Answers every A question with 93.184.216.34 and every other question with no records. */
  const answer = (query: Buffer): Buffer => {
    let end = 12;
    while (query[end] !== 0) end += (query[end] ?? 0) + 1;
    const question = query.subarray(12, end + 5);
    const type = question.readUInt16BE(question.length - 4);
    const header = Buffer.from(query.subarray(0, 12));
    header.writeUInt16BE(0x8180, 2);
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(type === 1 ? 1 : 0, 6);
    header.writeUInt16BE(0, 8);
    header.writeUInt16BE(0, 10);
    const record = Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 93, 184, 216, 34]);
    return Buffer.concat(type === 1 ? [header, question, record] : [header, question]);
  };
  const listen = (socket: Socket) => new Promise<string>((resolve) => socket.bind(0, "127.0.0.1", () => resolve(`127.0.0.1:${String(socket.address().port)}`)));

  beforeAll(() => {
    answering = createSocket("udp4");
    answering.on("message", (query, from) => {
      answering.send(answer(query), from.port, from.address);
    });
    silent = createSocket("udp4");
  });

  afterAll(() => {
    answering.close();
    silent.close();
  });

  it("asks for both families and puts IPv4 first; a family without records is fine", async () => {
    const lookup = createDnsResolve({ servers: [await listen(answering)], timeoutMs: 1_000 });
    expect(await lookup("lio-vance.example", new AbortController().signal)).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });

  it("ends by itself when the name server never answers, and at once when the fetch's time is up", async () => {
    const server = await listen(silent);
    const started = Date.now();
    await expect(createDnsResolve({ servers: [server], timeoutMs: 200 })("slow.example", new AbortController().signal)).rejects.toMatchObject({ code: "ETIMEOUT" });
    expect(Date.now() - started).toBeLessThan(2_000);

    const controller = new AbortController();
    const cancelled = createDnsResolve({ servers: [server], timeoutMs: 30_000 })("slow.example", controller.signal);
    const cancelStarted = Date.now();
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ code: "ECANCELLED" });
    expect(Date.now() - cancelStarted).toBeLessThan(1_000);

    // Through the fetcher: the 8 s (here 300 ms) end a lookup that would wait 30 s.
    const slow = createSafeFetcher({ resolve: createDnsResolve({ servers: [server], timeoutMs: 30_000 }), protocol: "http:", allowLoopbackForTests: true, port, totalTimeoutMs: 300 });
    const fetchStarted = Date.now();
    expect(await slow(at("slow.example", "/page"), { accept: "text/html" })).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - fetchStarted).toBeLessThan(2_000);
  });

  it("tells a name that does not exist from a name server in trouble", async () => {
    const byName = createSocket("udp4");
    byName.on("message", (query, from) => {
      const reply = answer(query);
      const missing = query.includes("missing");
      reply.writeUInt16BE(missing ? 0x8183 : 0x8182, 2); // NXDOMAIN or SERVFAIL
      reply.writeUInt16BE(0, 6);
      byName.send(reply.subarray(0, query.length), from.port, from.address);
    });
    try {
      const ask = createSafeFetcher({ resolve: createDnsResolve({ servers: [await listen(byName)], timeoutMs: 1_000 }), protocol: "http:", allowLoopbackForTests: true, port });
      expect(await ask(at("missing.example", "/page"), { accept: "text/html" })).toEqual({ ok: false, reason: "notFound" });
      expect(await ask(at("trouble.example", "/page"), { accept: "text/html" })).toEqual({ ok: false, reason: "notFound", unanswered: true });
    } finally {
      byName.close();
    }
  });

  it("is what production uses, with one 2 s try: no getaddrinfo, which cannot be timed or cancelled", () => {
    expect(DNS_TIMEOUT_MS).toBe(2_000);
    expect(DNS_TIMEOUT_MS).toBeLessThan(DEFAULTS.totalTimeoutMs);
    const source = readFileSync(new URL("./safe-fetch.ts", import.meta.url), "utf8");
    expect(source).toContain("resolve: createDnsResolve(),");
    expect(source).not.toMatch(/dns\.lookup\(/);
  });
});
