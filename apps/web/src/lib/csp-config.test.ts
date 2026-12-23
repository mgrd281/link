import { afterEach, describe, expect, it, vi } from "vitest";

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
