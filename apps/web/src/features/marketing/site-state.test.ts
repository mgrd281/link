import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The switches the website's words follow, read as a build reads them. Tour dates from Ticketmaster (ADR 0104) count as
 * there today only with real accounts and a working key (`eventFeedsEnabled()`): the live demo, with no accounts and
 * only sample artists, says "planned" (spec §14 D12), and so do its pricing, help and changelog.
 */
const build = vi.hoisted(() => ({ accounts: false, feeds: false, fans: false }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return build.accounts;
  },
  SUPABASE_URL: "",
  SUPABASE_PUBLISHABLE_KEY: "",
}));
vi.mock("@/features/event-feeds/server/config", () => ({ eventFeedsEnabled: () => build.feeds }));
// The fan list's own switch (accounts, LINKYO_FANS and a delivering transport) is tested in features/fans/server.
vi.mock("@/features/fans/server/config", () => ({ fanListEnabled: () => build.fans }));

async function stateOf(accounts: boolean, feeds: boolean) {
  build.accounts = accounts;
  build.feeds = feeds;
  vi.resetModules();
  const { siteState } = await import("./site-state");
  return siteState();
}

describe("siteState", () => {
  afterEach(() => {
    build.accounts = false;
    build.feeds = false;
    build.fans = false;
    vi.resetModules();
  });

  it("says tour dates run only with real accounts and the Ticketmaster key, never in the demo", async () => {
    expect((await stateOf(false, false)).tourDates).toBe(false);
    // The demo has no accounts: even a key would not make its sample artists the real thing.
    expect((await stateOf(false, true)).tourDates).toBe(false);
    expect((await stateOf(true, false)).tourDates).toBe(false);
    expect((await stateOf(true, true)).tourDates).toBe(true);
  });

  it("keeps the other switches as they were: the demo counts its sample pages and has manual publishing", async () => {
    const demo = await stateOf(false, true);
    expect(demo).toEqual({ payments: false, statistics: true, publishing: true, tourDates: false, fans: false, domains: false, assistants: false });
  });

  it("says the fan list runs exactly when fanListEnabled() does (ADR 0122): the demo, with sample forms, never", async () => {
    expect((await stateOf(true, false)).fans).toBe(false);
    build.fans = true;
    expect((await stateOf(true, false)).fans).toBe(true);
    // fanListEnabled() itself is false without accounts; the state only follows it.
    build.fans = false;
    expect((await stateOf(false, false)).fans).toBe(false);
  });

  it("says AI assistants connect only with real accounts and LINKYO_MCP=on, never in the demo (ADR 0126)", async () => {
    vi.stubEnv("LINKYO_MCP", "on");
    expect((await stateOf(false, false)).assistants).toBe(false);
    expect((await stateOf(true, false)).assistants).toBe(true);
    vi.stubEnv("LINKYO_MCP", "yes");
    expect((await stateOf(true, false)).assistants).toBe(false);
    vi.unstubAllEnvs();
  });
});
