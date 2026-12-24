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
      return { ...actual, enforcedSources: () => actual.enforcedSources(areas) };
    });
  }
  const { default: config } = await import("../../next.config");
  return (await config.headers?.()) ?? [];
}
const enforcedOf = (list: Awaited<ReturnType<typeof rules>>) =>
  new Map(list.flatMap((rule) => rule.headers.filter((header) => header.key === "Content-Security-Policy").map((header) => [rule.source, header.value] as const)));

describe("the enforced policy of a build (lib/csp-areas.ts)", () => {
  const ALL = { website: true, signIn: true, team: true };
  const booking = ["/:username/termin", "/:locale(de|en|ar)/termin", "/:locale(de|en|ar)/p/:slug/termin", "/b/:path*"];

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("./csp-areas");
  });

  it("sends the report-only value under the enforcing name on every listed address, and on no other", async () => {
    const list = await rules("production", ALL);
    const { enforcedSources } = await vi.importActual<typeof Areas>("./csp-areas");
    const everywhere = list.find((rule) => rule.source === "/:path*")?.headers.find((header) => header.key === "Content-Security-Policy-Report-Only")?.value;
    const enforced = enforcedOf(list);
    for (const source of enforcedSources(ALL)) expect(enforced.get(source), source).toBe(everywhere);
    expect([...enforced.keys()].sort()).toEqual([...enforcedSources(ALL), ...booking].sort());
    for (const source of enforced.keys()) expect(source).not.toMatch(/\/(app|checkout|:username$)/);
  });

  it("enforces nothing in development, and only the booking routes with the words as they stand", async () => {
    expect([...enforcedOf(await rules("development", ALL)).keys()].sort()).toEqual([...booking].sort());
    const { CSP_ENFORCED, enforcedSources } = await vi.importActual<typeof Areas>("./csp-areas");
    vi.doUnmock("./csp-areas");
    expect([...enforcedOf(await rules("production")).keys()].sort()).toEqual([...enforcedSources(CSP_ENFORCED), ...booking].sort());
  });
});

