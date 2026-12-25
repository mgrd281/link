import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import type { Db } from "@/lib/supabase/server";

/**
 * The third condition of `siteState().bookings` (ADR 0110 §16): the bookings migrations on the database. The probe asks
 * `public_page_extras()` (B2; with the word `withdraw` since the withdrawal's migration) and `booking_job_fresh()` (B5: no
 * e-mail leaves without the scheduler's functions) only with real accounts and the flag, keeps a found migration five minutes and anything else one, shares one call between
 * callers at the same moment and treats a failure as "not yet".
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

type Answer = { data: object | null; error: { code?: string; message?: string } | null } | Error;
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.public_page_extras(handle) in the schema cache" } };
/** What the function says of a name nobody has: `there` since the withdrawal's migration, `before` on a database without it. */
const BEFORE = { data: { feeds: null, offer: null, hours: null }, error: null };
const THERE = { data: { ...BEFORE.data, withdraw: false }, error: null };

/** A client whose `public_page_extras()` gives the next answer and whose `booking_job_fresh()` gives `fresh`; it records
 * each call (`calls` holds public_page_extras's, `all` every one). */
function database(...answers: Answer[]) {
  return databaseWith(answers, { data: null, error: null });
}
function databaseWith(answers: Answer[], fresh: Answer) {
  const all: { name: string; args: unknown; signal: AbortSignal }[] = [];
  const client = {
    rpc: (name: string, args: unknown) => ({
      abortSignal: (signal: AbortSignal) => {
        all.push({ name, args, signal });
        const answer = name === "booking_job_fresh" ? fresh : answers.length > 1 ? answers.shift() : answers[0];
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      },
    }),
  };
  return {
    all,
    get calls() {
      return all.filter((call) => call.name === "public_page_extras");
    },
    client: () => client as unknown as Db,
  };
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

  it("asks public_page_extras() for a name nobody has, with a time limit, and says yes to an answer that knows the withdrawal", async () => {
    const db = database(THERE);
    expect(await bookingsMigrated(now, db.client)).toBe(true);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]?.args).toEqual({ handle: "-" });
    expect(db.calls[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("says no to a database from before the withdrawal: a paid booking there has no notice and no way to withdraw", async () => {
    for (const answer of [BEFORE, { data: null, error: null }]) {
      expect(await bookingsMigrated(now, database(answer).client)).toBe(false);
      forgetProbe();
    }
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
  });

  it("says no to a missing function (PGRST202, 42883) and to any failure, without logging what the database said", async () => {
    expect(await bookingsMigrated(now, database(MISSING).client)).toBe(false);
    forgetProbe();
    expect(await bookingsMigrated(now, database({ data: null, error: { code: "42883", message: "function public.public_page_extras(text, integer) does not exist" } }).client)).toBe(false);
    forgetProbe();
    expect(await bookingsMigrated(now, database({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }).client)).toBe(false);
    forgetProbe();
    expect(await bookingsMigrated(now, database(new DOMException("The operation timed out.", "TimeoutError")).client)).toBe(false);
    const logged = vi.mocked(console.error).mock.calls.map((call) => String(call[0]));
    expect(logged).toEqual(["bookings: migration probe failed 57014", "bookings: migration probe failed TimeoutError"]);
  });

  it("also asks booking_job_fresh(): without B5's scheduler no e-mail leaves, so bookings are not live (B5-R9)", async () => {
    const db = databaseWith([THERE], { data: null, error: { code: "PGRST202", message: "Could not find the function public.booking_job_fresh(job, minutes) in the schema cache" } });
    expect(await bookingsMigrated(now, db.client)).toBe(false);
    expect(db.all.map((call) => call.name).sort()).toEqual(["booking_job_fresh", "public_page_extras"]);
    expect(db.all.find((call) => call.name === "booking_job_fresh")?.args).toEqual({ job: "bookings", minutes: 15 });
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
    forgetProbe();
    expect(await bookingsMigrated(now, databaseWith([THERE], new DOMException("The operation timed out.", "TimeoutError")).client)).toBe(false);
    forgetProbe();
    expect(await bookingsMigrated(now, databaseWith([THERE], { data: null, error: null }).client)).toBe(true);
  });

  it("keeps a found migration five minutes, and a missing one one minute", async () => {
    const found = database(THERE);
    expect(await bookingsMigrated(now, found.client)).toBe(true);
    clock += PROBE_PRESENT_MS - 1;
    expect(await bookingsMigrated(now, found.client)).toBe(true);
    expect(found.calls).toHaveLength(1);
    clock += 1;
    await bookingsMigrated(now, found.client);
    expect(found.calls).toHaveLength(2);

    forgetProbe();
    const missing = database(MISSING, THERE);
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
    const db = database(THERE);
    const answers = await Promise.all(Array.from({ length: 5 }, () => bookingsMigrated(now, db.client)));
    expect(answers).toEqual([true, true, true, true, true]);
    expect(db.calls).toHaveLength(1);
  });

  it("asks nothing without real accounts or without the flag", async () => {
    const db = database(THERE);
    build.accounts = false;
    expect(await bookingsMigrated(now, db.client)).toBe(false);
    Object.assign(build, { accounts: true, bookings: false });
    expect(await bookingsMigrated(now, db.client)).toBe(false);
    expect(await bookingsLive()).toBe(false);
    expect(db.calls).toEqual([]);
  });
});
