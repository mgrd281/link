import { describe, expect, it } from "vitest";

import { domainsEnabled, fakeDnsUrl, routeTargets, vercelBase, vercelConfig } from "./config";

describe("custom domains' switch (ADR 0125)", () => {
  it("is on with real accounts, a token and a project only", () => {
    const env = { VERCEL_API_TOKEN: "tok", VERCEL_PROJECT_ID: "prj" };
    expect(domainsEnabled(env, true)).toBe(true);
    expect(domainsEnabled(env, false)).toBe(false);
    expect(domainsEnabled({ VERCEL_API_TOKEN: "tok" }, true)).toBe(false);
    expect(domainsEnabled({ VERCEL_PROJECT_ID: "prj" }, true)).toBe(false);
    expect(domainsEnabled({ ...env, VERCEL_API_TOKEN: "  " }, true)).toBe(false);
    expect(vercelConfig({ ...env, VERCEL_TEAM_ID: "team_1" })).toEqual({ token: "tok", projectId: "prj", teamId: "team_1", base: "https://api.vercel.com" });
  });

  it("sends the token to Vercel's API or a stand-in on this machine off Vercel, nowhere else", () => {
    expect(vercelBase({})).toBe("https://api.vercel.com");
    expect(vercelBase({ VERCEL_API_BASE: "http://127.0.0.1:54395/" })).toBe("http://127.0.0.1:54395");
    expect(vercelBase({ VERCEL_API_BASE: "http://127.0.0.1:54395", VERCEL: "1" })).toBeNull();
    expect(vercelBase({ VERCEL_API_BASE: "https://evil.example" })).toBeNull();
    expect(vercelBase({ VERCEL_API_BASE: "http://api.vercel.com" })).toBeNull();
    expect(vercelBase({ VERCEL_API_BASE: "http://user:pw@127.0.0.1:1" })).toBeNull();
    expect(domainsEnabled({ VERCEL_API_TOKEN: "tok", VERCEL_PROJECT_ID: "prj", VERCEL_API_BASE: "https://evil.example" }, true)).toBe(false);
  });

  it("reads the routing targets, Vercel's by default", () => {
    expect(routeTargets({})).toEqual({ cname: "cname.vercel-dns.com", a: ["76.76.21.21"] });
    expect(routeTargets({ LINKYO_DOMAIN_CNAME: "Domains.Linkyo.App.", LINKYO_DOMAIN_A: "203.0.113.1, nonsense, 203.0.113.2" })).toEqual({ cname: "domains.linkyo.app", a: ["203.0.113.1", "203.0.113.2"] });
  });

  it("asks a stand-in DNS only in a test run, on this machine, off Vercel", () => {
    expect(fakeDnsUrl({ LINKYO_FAKE_DNS: "http://127.0.0.1:54395/__dns", NODE_ENV: "test" })).toBe("http://127.0.0.1:54395/__dns");
    expect(fakeDnsUrl({ LINKYO_FAKE_DNS: "http://127.0.0.1:54395/__dns", NODE_ENV: "production", E2E_MOCKS: "1" })).toBe("http://127.0.0.1:54395/__dns");
    expect(fakeDnsUrl({ LINKYO_FAKE_DNS: "http://127.0.0.1:54395/__dns", NODE_ENV: "production" })).toBeNull();
    expect(fakeDnsUrl({ LINKYO_FAKE_DNS: "http://127.0.0.1:54395/__dns", NODE_ENV: "test", VERCEL: "1" })).toBeNull();
    expect(fakeDnsUrl({ LINKYO_FAKE_DNS: "https://dns.example/__dns", NODE_ENV: "test" })).toBeNull();
  });
});
