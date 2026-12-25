import { afterEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";

/**
 * The switches the website's words follow, read as a build reads them. Tour dates from Ticketmaster (ADR 0104) count as
 * there today only with real accounts and a working key (`eventFeedsEnabled()`): the live demo, with no accounts and
 * only sample artists, says "planned" (spec §14 D12), and so do its pricing, help and changelog. Bookings (ADR 0110 §16)
 * count only with real accounts, the flag and the bookings migration on the database.
 */
const build = vi.hoisted(() => ({ accounts: false, feeds: false, fans: false, bookings: false, migrated: true, probes: 0, fresh: false }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return build.accounts;
  },
  SUPABASE_URL: "",
  SUPABASE_PUBLISHABLE_KEY: "",
}));
vi.mock("@/features/event-feeds/server/config", () => ({ eventFeedsEnabled: () => build.feeds }));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get bookingsEnabled() {
    return build.bookings;
  },
}));
// The probe's database: `booking_offer()` answers, or is missing (PGRST202) when the migration is not there.
vi.mock("@/lib/supabase/server", () => ({
  anonServerSupabase: () => ({
    rpc: (name: string) => ({
      abortSignal: () => {
        // booking_job_fresh: the bookings job's heartbeat (reminders); every other call is the migration probe.
        if (name === "booking_job_fresh") return Promise.resolve({ data: build.fresh, error: null });
        build.probes += 1;
        return Promise.resolve(
          build.migrated ? { data: null, error: null } : { data: null, error: { code: "PGRST202", message: "Could not find the function public.booking_offer" } },
        );
      },
    }),
  }),
}));
// The fan list's own switch (accounts, LINKYO_FANS and a delivering transport) is tested in features/fans/server.
vi.mock("@/features/fans/server/config", () => ({ fanListEnabled: () => build.fans }));

async function stateOf(accounts: boolean, feeds: boolean, bookings = false, migrated = true) {
  build.accounts = accounts;
  build.feeds = feeds;
  build.bookings = bookings;
  build.migrated = migrated;
  vi.resetModules();
  const { siteState } = await import("./site-state");
  return siteState();
}

describe("siteState", () => {
  afterEach(() => {
    Object.assign(build, { accounts: false, feeds: false, fans: false, bookings: false, migrated: true, probes: 0 });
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
    expect(demo).toEqual({ payments: false, statistics: true, publishing: true, tourDates: false, fans: false, domains: false, assistants: false, bookings: false, bookingReminders: false });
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

  it("says bookings are live only with real accounts, the flag and the bookings migration (ADR 0110 §16)", async () => {
    expect((await stateOf(true, false, true, true)).bookings).toBe(true);
    expect(build.probes).toBe(1);
    // The hosted database behind the code: booking_offer() is missing (PGRST202).
    expect((await stateOf(true, false, true, false)).bookings).toBe(false);
    // Without the flag, or in the demo with it, nothing asks the database.
    build.probes = 0;
    expect((await stateOf(true, false, false, true)).bookings).toBe(false);
    expect((await stateOf(false, false, true, true)).bookings).toBe(false);
    expect(build.probes).toBe(0);
  });

  it("offers reminders only with bookings live, LINKYO_BOOKING_REMINDERS=on and a fresh heartbeat (SA-7, ADR 0110 §12)", async () => {
    vi.stubEnv("LINKYO_BOOKING_REMINDERS", "");
    expect((await stateOf(true, false, true, true)).bookingReminders).toBe(false);
    vi.stubEnv("LINKYO_BOOKING_REMINDERS", "on");
    build.fresh = false;
    expect((await stateOf(true, false, true, true)).bookingReminders).toBe(false);
    build.fresh = true;
    expect((await stateOf(true, false, true, true)).bookingReminders).toBe(true);
    // Switched on, but bookings are not live (the demo, or the flag off): no reminder sentence anywhere.
    expect((await stateOf(false, false, true, true)).bookingReminders).toBe(false);
    expect((await stateOf(true, false, false, true)).bookingReminders).toBe(false);
    vi.unstubAllEnvs();
  });
});
