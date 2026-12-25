import { unstable_getResponseFromNextConfig as headersOf } from "next/experimental/testing/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as Areas from "./csp-areas";

import { projectOrigin } from "../../scripts/check-bookings-live.mjs";

/**
 * The policy next.config.ts really sends. It names the Supabase project only in a build with real accounts, which need
 * the address and the key (lib/supabase/config.ts): the launch check tells a demo build by that (projectOrigin).
 */
const HOSTED = "https://abcdefghijklmnopqrst.supabase.co";

async function sent(): Promise<Headers> {
  vi.resetModules();
  const { default: config } = await import("../../next.config");
  const rules = (await config.headers?.()) ?? [];
  const everywhere = rules.find((rule) => rule.source === "/:path*")?.headers ?? [];
  return new Headers(everywhere.map(({ key, value }): [string, string] => [key, value]));
}

describe("the policy of a build", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["real accounts", HOSTED, "sb_publishable_x", HOSTED],
    ["an address without its key: the demo", HOSTED, "", null],
    ["neither: the demo", "", "", null],
  ])("%s", async (_name, url, key, origin) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", key);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_BOOKINGS", "");
    expect(projectOrigin(await sent())).toBe(origin);
  });
});

/** Every rule of the config that sends the enforcing header, by its source, built with every area switched on. */
async function rules(mode: "production" | "development", areas?: Record<"website" | "signIn" | "team", boolean>) {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", mode);
  if (areas) {
    vi.doMock("./csp-areas", async (original) => {
      const actual = await original<typeof Areas>();
      return { ...actual, enforcedSources: (on = areas) => actual.enforcedSources(on) };
    });
  }
  const { default: config } = await import("../../next.config");
  return (await config.headers?.()) ?? [];
}
const enforcedOf = (list: Awaited<ReturnType<typeof rules>>) =>
  new Map(list.flatMap((rule) => rule.headers.filter((header) => header.key === "Content-Security-Policy").map((header) => [rule.source, header.value] as const)));

describe("the enforced policy of a build (lib/csp-areas.ts)", () => {
  const ALL = { website: true, signIn: true, team: true };
  const booking = ["/:username/termin", "/termin", "/:locale(de|en|ar)/termin", "/:locale(de|en|ar)/p/:slug/termin", "/b/:path*"];

  /** The consent for an AI assistant (ADR 0126): never in a frame, in every build; the rest of its policy only reports. */
  const unframed = ["/:locale(de|en|ar)/app/connect/:path*"];

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("./csp-areas");
  });

  it("sends the report-only value under the enforcing name on every listed address, and on no other", async () => {
    const list = await rules("production", ALL);
    const { enforcedSources } = await vi.importActual<typeof Areas>("./csp-areas");
    const enforced = enforcedOf(list);
    for (const source of enforcedSources(ALL)) {
      // What a browser gets there: the last rule for this address wins, else the one for every address.
      const reported = list.filter((rule) => rule.source === "/:path*" || rule.source === source).flatMap((rule) => rule.headers.filter((header) => header.key === "Content-Security-Policy-Report-Only")).at(-1);
      expect(enforced.get(source), source).toBe(reported?.value);
      expect(enforced.get(source), source).toContain("script-src-attr 'none'; ");
      expect(enforced.get(source), source).toContain("; base-uri 'none'; ");
    }
    expect([...enforced.keys()].sort()).toEqual([...enforcedSources(ALL), ...booking, ...unframed].sort());
    for (const source of enforced.keys()) if (!unframed.includes(source)) expect(source).not.toMatch(/\/(app|checkout|:username$)/);
  });

  /** Every page there may be behind an area's address, and some of ours that no area has. */
  const inside = ["", "/preise", "/portfolio", "/templates", "/melden", "/i/abc", "/login", "/signup", "/admin", "/admin/creators/ronja-feldkamp"].map((page) => `/de${page}`).concat("/en/pricing", "/ar/signup");
  const outside = ["/mila", "/u/mila", "/de/app", "/de/p/ronja-feldkamp", "/de/checkout/pro", "/de/widerruf", "/mila/termin", "/de/termin", "/b/mila"];
  const clip = "media-src 'self' https:;";
  const answer = async (list: Awaited<ReturnType<typeof rules>>, address: string) =>
    (await headersOf({ url: `https://linkyo.app${address}`, nextConfig: { headers: () => Promise.resolve(list) } })).headers;

  it.each([
    ["as the words stand", undefined],
    ["everything on", ALL],
  ])("allows a creator's own clip on every area's addresses under both names, and nowhere else: %s", async (_name, areas) => {
    const list = await rules("production", areas);
    for (const address of inside) {
      const headers = await answer(list, address);
      expect(headers.get("content-security-policy-report-only"), address).toContain(clip);
      if (areas) expect(headers.get("content-security-policy"), address).toBe(headers.get("content-security-policy-report-only"));
    }
    for (const address of outside) {
      const headers = await answer(list, address);
      for (const name of ["content-security-policy-report-only", "content-security-policy"]) expect(headers.get(name) ?? "", address).not.toContain(clip);
      expect(headers.get("content-security-policy-report-only"), address).toContain("media-src 'self';");
    }
  });

  it("allows it wherever a document may begin that sign-in or the team area keeps, in every state of the words", async () => {
    // Both lead on to the previews inside the same document, and so does the website's way to the dashboard.
    const { fittingStart } = await vi.importActual<typeof Areas>("./csp-areas");
    for (const bits of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const areas = { website: (bits & 1) > 0, signIn: (bits & 2) > 0, team: (bits & 4) > 0 };
      const list = await rules("production", areas);
      const kept = [fittingStart("signIn", areas, true), fittingStart("team", areas, true)].map((fits) => new RegExp(fits ?? "", "i"));
      for (const address of inside.concat(outside.filter((address) => !address.includes("/termin") && !address.startsWith("/b/")))) {
        const enforced = (await answer(list, address)).get("content-security-policy");
        if (enforced === null || !kept.some((fits) => fits.test(address))) continue;
        expect(enforced, `${JSON.stringify(areas)} ${address}`).toContain(clip);
      }
    }
  });

  it("refuses the checkout a start on exactly the addresses that get an enforced policy, whatever is switched on", async () => {
    const { fittingStart } = await vi.importActual<typeof Areas>("./csp-areas");
    const addresses = ["", "/login", "/admin/customers", "/app", "/checkout/pro", "/preise", "/widerruf", "/termin", "/termin/", "/p/ronja-feldkamp", "/p/ronja-feldkamp/termin", "/p/ronja-feldkamp/termin/slots", "/nothing-here"].map((page) => `/de${page}`).concat("/mila", "/mila/termin", "/b/mila", "/b/mila/termine", "/bernd", "/u/mila/hafenlicht");
    for (const areas of [undefined, { ...ALL, website: false }, ALL]) {
      const list = await rules("production", areas);
      const fits = new RegExp(fittingStart("checkout", areas, true) ?? "", "i");
      for (const address of addresses) {
        const { headers } = await headersOf({ url: `https://linkyo.app${address}`, nextConfig: { headers: () => Promise.resolve(list) } });
        expect(fits.test(address), `${JSON.stringify(areas)} ${address}`).toBe(!headers.has("content-security-policy"));
      }
    }
  });

  it("enforces nothing in development, and only the booking routes with the words as they stand", async () => {
    expect([...enforcedOf(await rules("development", ALL)).keys()].sort()).toEqual([...booking, ...unframed].sort());
    const { CSP_ENFORCED, enforcedSources } = await vi.importActual<typeof Areas>("./csp-areas");
    vi.doUnmock("./csp-areas");
    expect([...enforcedOf(await rules("production")).keys()].sort()).toEqual([...enforcedSources(CSP_ENFORCED), ...booking, ...unframed].sort());
  });
});

