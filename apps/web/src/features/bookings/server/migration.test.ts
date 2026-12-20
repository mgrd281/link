import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import type { Db } from "@/lib/supabase/server";

/**
 * The third condition of `siteState().bookings` (ADR 0110 §16): the bookings migration on the database. The probe asks
 * `booking_offer()` only with real accounts and the flag, keeps a found migration five minutes and anything else one,
 * shares one call between callers at the same moment and treats a failure as "not yet".
 */
const build = vi.hoisted(() => ({ accounts: true, bookings: true }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return build.accounts;
  },
}));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get bookingsEnabled() {
    return build.bookings;
  },
}));
vi.mock("@/lib/supabase/server", () => ({ anonServerSupabase: () => null }));

const { bookingsLive, bookingsMigrated, forgetProbe, PROBE_ABSENT_MS, PROBE_PRESENT_MS } = await import("./migration");

type Answer = { data: null; error: { code?: string; message?: string } | null } | Error;
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.booking_offer(handle) in the schema cache" } };

/** A client whose `booking_offer()` gives the next answer; it records each call. */
function database(...answers: Answer[]) {
  const calls: { name: string; args: unknown; signal: AbortSignal }[] = [];
  const client = {
    rpc: (name: string, args: unknown) => ({
      abortSignal: (signal: AbortSignal) => {
        calls.push({ name, args, signal });
        const answer = answers.length > 1 ? answers.shift() : answers[0];
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      },
    }),
  };
  return { calls, client: () => client as unknown as Db };
}

describe("the bookings migration probe", () => {
  let clock = 1_000_000;
  const now = () => clock;

  beforeEach(() => {
    forgetProbe();
    clock = 1_000_000;
    Object.assign(build, { accounts: true, bookings: true });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("asks booking_offer() for a name nobody has, with a time limit, and says yes to an answer without an error", async () => {
    const db = database({ data: null, error: null });
    expect(await bookingsMigrated(now, db.client)).toBe(true);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]?.name).toBe("booking_offer");
    expect(db.calls[0]?.args).toEqual({ handle: "-" });
    expect(db.calls[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("says no to a missing function (PGRST202, 42883) and to any failure, without logging what the database said", async () => {
    expect(await bookingsMigrated(now, database(MISSING).client)).toBe(false);
    forgetProbe();
    expect(await bookingsMigrated(now, database({ data: null, error: { code: "42883", message: "function public.booking_offer(text) does not exist" } }).client)).toBe(false);
    forgetProbe();
    expect(await bookingsMigrated(now, database({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }).client)).toBe(false);
    forgetProbe();
    expect(await bookingsMigrated(now, database(new DOMException("The operation timed out.", "TimeoutError")).client)).toBe(false);
    const logged = vi.mocked(console.error).mock.calls.map((call) => String(call[0]));
    expect(logged).toEqual(["bookings: migration probe failed 57014", "bookings: migration probe failed TimeoutError"]);
  });

  it("keeps a found migration five minutes, and a missing one one minute", async () => {
    const found = database({ data: null, error: null });
    expect(await bookingsMigrated(now, found.client)).toBe(true);
    clock += PROBE_PRESENT_MS - 1;
    expect(await bookingsMigrated(now, found.client)).toBe(true);
    expect(found.calls).toHaveLength(1);
    clock += 1;
    await bookingsMigrated(now, found.client);
    expect(found.calls).toHaveLength(2);

    forgetProbe();
    const missing = database(MISSING, { data: null, error: null });
    expect(await bookingsMigrated(now, missing.client)).toBe(false);
    clock += PROBE_ABSENT_MS - 1;
    expect(await bookingsMigrated(now, missing.client)).toBe(false);
    expect(missing.calls).toHaveLength(1);
    // Once the owner has applied the migration, a minute later the site says so.
    clock += 1;
    expect(await bookingsMigrated(now, missing.client)).toBe(true);
    expect(missing.calls).toHaveLength(2);
  });

  it("shares one call between callers at the same moment", async () => {
    const db = database({ data: null, error: null });
    const answers = await Promise.all(Array.from({ length: 5 }, () => bookingsMigrated(now, db.client)));
    expect(answers).toEqual([true, true, true, true, true]);
    expect(db.calls).toHaveLength(1);
  });

  it("asks nothing without real accounts or without the flag", async () => {
    const db = database({ data: null, error: null });
    build.accounts = false;
    expect(await bookingsMigrated(now, db.client)).toBe(false);
    Object.assign(build, { accounts: true, bookings: false });
    expect(await bookingsMigrated(now, db.client)).toBe(false);
    expect(await bookingsLive()).toBe(false);
    expect(db.calls).toEqual([]);
  });
});
