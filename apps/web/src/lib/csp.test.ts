import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import path from "node:path";

import { contentSecurityPolicy, CSP_ENFORCED_HEADER, CSP_HEADER, cspHeaderName, reportedPlace, violation } from "./csp";

/** The policy as directive → sources. */
const parse = (policy: string): Record<string, string[] | undefined> =>
  Object.fromEntries(policy.split("; ").map((part) => [part.split(" ")[0] ?? "", part.split(" ").slice(1)]));

describe("contentSecurityPolicy", () => {
  it("is report-only everywhere, enforced as well on the listed areas (./csp-areas)", () => {
    expect(CSP_HEADER).toBe("Content-Security-Policy-Report-Only");
  });

  it("allows only this origin for scripts, styles, fonts, frames' parents and connections by default", () => {
    const policy = parse(contentSecurityPolicy());
    expect(policy["default-src"]).toEqual(["'self'"]);
    expect(policy["script-src"]).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy["img-src"]).toEqual(["'self'", "data:", "blob:"]);
    expect(policy["font-src"]).toEqual(["'self'"]);
    expect(policy["connect-src"]).toEqual(["'self'"]);
    expect(policy["frame-src"]).toEqual(["'self'", "https://www.youtube-nocookie.com"]);
    expect(policy["object-src"]).toEqual(["'none'"]);
    expect(policy["base-uri"]).toEqual(["'none'"]);
    expect(policy["media-src"]).toEqual(["'self'"]);
    expect(policy["form-action"]).toEqual(["'self'"]);
    expect(policy["frame-ancestors"]).toEqual(["'none'"]);
    expect(policy["report-uri"]).toEqual(["/api/csp-report"]);
    expect(policy["report-to"]).toEqual(["csp"]);
  });

  it("runs no event handler written into the HTML, on any page of the site (csp-html.test.ts: we write none)", () => {
    for (const options of [{}, { checkout: true }, { framable: true }, { ownClips: true }]) expect(parse(contentSecurityPolicy(options))["script-src-attr"]).toEqual(["'none'"]);
    // Not yet on the booking routes: their policy blocks from the first release on, and this rule is to be reported first.
    expect(parse(contentSecurityPolicy({ enforce: true }))["script-src-attr"]).toBeUndefined();
  });

  it("allows a creator's own clip from any https address only where it is asked for", () => {
    expect(parse(contentSecurityPolicy({ ownClips: true }))["media-src"]).toEqual(["'self'", "https:"]);
    for (const options of [{}, { checkout: true }, { framable: true }, { enforce: true }]) expect(parse(contentSecurityPolicy(options))["media-src"]).toEqual(["'self'"]);
    // Clips and nothing else.
    expect(contentSecurityPolicy({ ownClips: true }).replace("media-src 'self' https:", "media-src 'self'")).toBe(contentSecurityPolicy());
  });

  it("names Stripe only on checkout pages", () => {
    expect(contentSecurityPolicy()).not.toContain("stripe");
    expect(contentSecurityPolicy({ framable: true, supabaseUrl: "https://abc.supabase.co" })).not.toContain("stripe");
    const checkout = parse(contentSecurityPolicy({ checkout: true }));
    expect(checkout["script-src"]).toEqual(["'self'", "'unsafe-inline'", "https://js.stripe.com", "https://*.js.stripe.com"]);
    expect(checkout["frame-src"]).toEqual(["'self'", "https://www.youtube-nocookie.com", "https://js.stripe.com", "https://*.js.stripe.com", "https://hooks.stripe.com"]);
    expect(checkout["connect-src"]).toEqual(["'self'", "https://api.stripe.com"]);
    expect(checkout["frame-ancestors"]).toEqual(["'none'"]);
  });

  it("lets only the example pages be framed, by our own pages", () => {
    expect(parse(contentSecurityPolicy({ framable: true }))["frame-ancestors"]).toEqual(["'self'"]);
  });

  it("adds this deployment's Supabase origin (never a path) where the browser talks to it, and nothing for a bad value", () => {
    const policy = parse(contentSecurityPolicy({ supabaseUrl: "https://abc.supabase.co/rest/v1" }));
    expect(policy["connect-src"]).toEqual(["'self'", "https://abc.supabase.co"]);
    expect(policy["img-src"]).toEqual(["'self'", "data:", "blob:", "https://abc.supabase.co"]);
    expect(contentSecurityPolicy({ supabaseUrl: "javascript:alert(1)" })).toBe(contentSecurityPolicy());
    expect(contentSecurityPolicy({ supabaseUrl: "not a url" })).toBe(contentSecurityPolicy());
  });
});

describe("the booking routes' enforced policy (ADR 0110 §17, EW20)", () => {
  const booking = (supabaseUrl?: string) => parse(contentSecurityPolicy({ supabaseUrl, enforce: true, connectSelfOnly: true }));

  it("is sent as the enforcing header; every other policy stays report-only", () => {
    expect(CSP_ENFORCED_HEADER).toBe("Content-Security-Policy");
    expect(cspHeaderName({ enforce: true })).toBe("Content-Security-Policy");
    expect(cspHeaderName({ enforce: false })).toBe(CSP_HEADER);
    expect(cspHeaderName()).toBe(CSP_HEADER);
  });

  it("connects to this origin only, frames nothing and is framed by nothing, takes no base and posts forms only here", () => {
    for (const policy of [booking(), booking("https://abc.supabase.co")]) {
      expect(policy["connect-src"]).toEqual(["'self'"]);
      expect(policy["frame-src"]).toEqual(["'none'"]);
      expect(policy["frame-ancestors"]).toEqual(["'none'"]);
      expect(policy["form-action"]).toEqual(["'self'"]);
      expect(policy["base-uri"]).toEqual(["'none'"]);
      expect(policy["object-src"]).toEqual(["'none'"]);
      expect(policy["default-src"]).toEqual(["'self'"]);
      // Next's inline payload needs it, as everywhere (no nonce with static headers).
      expect(policy["script-src"]).toEqual(["'self'", "'unsafe-inline'"]);
      expect(policy["report-uri"]).toEqual(["/api/csp-report"]);
    }
    expect(JSON.stringify(booking("https://abc.supabase.co")["connect-src"])).not.toContain("supabase");
    // An enforced policy is never framable, whatever else is asked.
    expect(parse(contentSecurityPolicy({ enforce: true, framable: true }))["frame-ancestors"]).toEqual(["'none'"]);
  });

  it("is what next.config.ts sends on the four booking sources, beside the site's report-only policy", () => {
    const config = readFileSync(path.resolve(import.meta.dirname, "../../next.config.ts"), "utf8");
    expect(config).toContain('const BOOKING_CSP_SOURCES: readonly string[] = ["/:username/termin", "/termin", `/${languages}/termin`, `/${languages}/p/:slug/termin`, "/b/:path*"];');
    expect(config).toContain("const bookingPolicy = { enforce: true, connectSelfOnly: true } as const;");
    expect(config).toContain("...BOOKING_CSP_SOURCES.map((source) => ({ source, headers: [{ key: cspHeaderName(bookingPolicy), value: contentSecurityPolicy({ ...cspOptions, ...bookingPolicy }) }] })),");
    // The flow's addresses send only the origin as a Referer, after the site's rule, so it wins (plan B4 item 1).
    const referrer = '...BOOKING_CSP_SOURCES.map((source) => ({ source, headers: [{ key: "Referrer-Policy", value: "strict-origin" }] })),';
    expect(config).toContain(referrer);
    expect(config.indexOf(referrer)).toBeGreaterThan(config.indexOf('{ source: "/:path*", headers: securityHeaders }'));
  });

  it("the calendar feed and an appointment's file send no Referer: a rule here, since the site's beats a route's own header", () => {
    const config = readFileSync(path.resolve(import.meta.dirname, "../../next.config.ts"), "utf8");
    const rule = '...["/api/booking-feed/:token", "/api/bookings/ics"].map((source) => ({ source, headers: [{ key: "Referrer-Policy", value: "no-referrer" }] })),';
    expect(config).toContain(rule);
    expect(config.indexOf(rule)).toBeGreaterThan(config.indexOf('{ source: "/:path*", headers: securityHeaders }'));
  });
});

describe("reports", () => {
  it("reads both formats: report-uri's csp-report and the Reporting API's csp-violation", () => {
    expect(
      violation({ "csp-report": { "document-uri": "https://linkyo.app/de?email=a@b.c", "blocked-uri": "https://evil.example/x.js?t=1", "effective-directive": "script-src-elem" } }),
    ).toEqual({ directive: "script-src-elem", blocked: "https://evil.example/x.js", page: "https://linkyo.app/de", source: "", mode: "unknown" });
    expect(
      violation({ type: "csp-violation", body: { documentURL: "https://linkyo.app/u/mira#x", blockedURL: "inline", effectiveDirective: "style-src-attr", sourceFile: "https://linkyo.app/_next/a.js" } }),
    ).toEqual({ directive: "style-src-attr", blocked: "inline", page: "https://linkyo.app/u/mira", source: "https://linkyo.app/_next/a.js", mode: "unknown" });
    expect(violation({ "csp-report": { "violated-directive": "img-src 'self'", "blocked-uri": "data" } })?.directive).toBe("img-src");
    expect(violation({ "csp-report": { "effective-directive": "img-src", disposition: "enforce" } })?.mode).toBe("enforce");
    expect(violation({ type: "csp-violation", body: { effectiveDirective: "img-src", disposition: "report" } })?.mode).toBe("report");
    expect(violation({ "csp-report": { "effective-directive": "img-src", disposition: "blocked" } })?.mode).toBe("unknown");
    for (const junk of [null, "x", [], { type: "deprecation", body: {} }]) expect(violation(junk)).toBeNull();
    // A report is the sender's text: no line break or other character can reach the log line.
    const forged = violation({ "csp-report": { "effective-directive": "script-src\ncsp-report forged blocked=https://evil.example page=x", "blocked-uri": "inline" } });
    expect(forged?.directive).toBe("script-srccsp-reportforgedblockedhttpsev");
    expect(forged?.directive).toMatch(/^[\w-]{1,40}$/);
    expect(violation({ type: "csp-violation", body: { effectiveDirective: "img-src\r\nX: y" } })?.directive).toBe("img-srcXy");
  });

  it("never keeps a query, a fragment or anything but a keyword from what is not an address", () => {
    expect(reportedPlace("https://linkyo.app/api/auth/confirm?token_hash=secret")).toBe("https://linkyo.app/api/auth/confirm");
    expect(reportedPlace("eval")).toBe("eval");
    expect(reportedPlace("data:image/png;base64,AAAA")).toBe("data");
    expect(reportedPlace("<script>alert(1)</script>")).toBe("scriptalert1script");
    expect(reportedPlace(42)).toBe("");
  });
});
