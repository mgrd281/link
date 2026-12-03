import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The switches the website's words follow, read as a build reads them. Tour dates from Ticketmaster (ADR 0104) count as
 * there today only with real accounts and a working key (`eventFeedsEnabled()`): the live demo, with no accounts and
 * only sample artists, says "planned" (spec §14 D12), and so do its pricing, help and changelog.
 */
const build = vi.hoisted(() => ({ accounts: false, feeds: false }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return build.accounts;
  },
  SUPABASE_URL: "",
  SUPABASE_PUBLISHABLE_KEY: "",
}));
vi.mock("@/features/event-feeds/server/config", () => ({ eventFeedsEnabled: () => build.feeds }));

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
    expect(demo).toEqual({ payments: false, statistics: true, publishing: true, tourDates: false });
  });
});
