import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The rehearsal of the two booking jobs (contract H, 4.8): while bookings are off it proves the way from pg_cron to our
 * route and back into the database, and that the bookings could send; it writes one heartbeat and does nothing else.
 */
interface Beat {
  job: string;
  ok: boolean;
}
interface World {
  error: { code: string; message: string } | null;
  throws: boolean;
  calls: [string, Beat][];
}
const world = vi.hoisted((): World => ({ error: null, throws: false, calls: [] }));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => {
    if (world.throws) throw new Error("SUPABASE_SECRET_KEY is not set");
    // Only `rpc`: a rehearsal that read a table would fail here.
    return {
      rpc: (name: string, args: Beat) => {
        world.calls.push([name, args]);
        return Promise.resolve({ data: null, error: world.error });
      },
    };
  },
}));

const { rehearseJob } = await import("./rehearsal");

const TEM = { VERCEL: "1", EMAIL_TRANSPORT: "tem", BOOKING_EMAIL_FROM: "termine@buchung.linkyo.test", SCW_SECRET_KEY: "scw-marker", SCW_PROJECT_ID: "project-marker", SCW_REGION: "fr-par", BOOKING_TOKEN_SECRET: "0123456789abcdef0123456789abcdef" };
const lines: string[] = [];
const beats = () => world.calls.map(([name, args]) => ({ name, ...args }));

beforeEach(() => {
  Object.assign(world, { error: null, throws: false, calls: [] });
  lines.length = 0;
  for (const [name, value] of Object.entries(TEM)) vi.stubEnv(name, value);
  for (const method of ["warn", "error", "log"] as const) vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => void lines.push(parts.map(String).join(" ")));
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("a rehearsal asks no one"))));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("rehearseJob", () => {
  it("beats once for the bookings, and says so in one line without a value", async () => {
    await rehearseJob("bookings");
    expect(beats()).toEqual([{ name: "booking_heartbeat_beat", job: "bookings", ok: true }]);
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([{ evt: "bookings_rehearsal", job: "bookings", ok: true }]);
  });

  it.each<[string, Record<string, string>]>([
    ["no transport", { EMAIL_TRANSPORT: "" }],
    ["a transport nobody knows", { EMAIL_TRANSPORT: "smtp" }],
    ["a transport that only pretends, on the hosted site", { EMAIL_TRANSPORT: "capture" }],
    ["no key for the transport", { SCW_SECRET_KEY: "" }],
    ["no sender", { BOOKING_EMAIL_FROM: "" }],
    ["no booking secret", { BOOKING_TOKEN_SECRET: "" }],
    ["a booking secret that is too short", { BOOKING_TOKEN_SECRET: "short" }],
  ])("beats 'not well' with %s", async (_, change) => {
    for (const [name, value] of Object.entries(change)) vi.stubEnv(name, value);
    await rehearseJob("bookings");
    expect(beats()).toEqual([{ name: "booking_heartbeat_beat", job: "bookings", ok: false }]);
    expect(lines.join("\n")).toContain('"ok":false');
    expect(lines.join("\n")).not.toMatch(/marker|linkyo\.test|0123456789/);
  });

  it("takes any transport away from the hosted site", async () => {
    vi.stubEnv("VERCEL", "");
    for (const transport of ["capture", "console"]) {
      vi.stubEnv("EMAIL_TRANSPORT", transport);
      await rehearseJob("bookings");
    }
    expect(beats().map(({ ok }) => ok)).toEqual([true, true]);
  });

  it("asks nothing of the e-mails for the calendars: that the database answers is enough", async () => {
    for (const name of Object.keys(TEM)) vi.stubEnv(name, "");
    await rehearseJob("booking-calendars");
    expect(beats()).toEqual([{ name: "booking_heartbeat_beat", job: "booking-calendars", ok: true }]);
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([{ evt: "bookings_rehearsal", job: "booking-calendars", ok: true }]);
  });

  it("is not well when the database refuses the beat, and logs the code, never the message", async () => {
    world.error = { code: "PGRST202", message: "Could not find the function public.booking_heartbeat_beat" };
    await rehearseJob("bookings");
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([{ evt: "bookings_rehearsal", job: "bookings", ok: false, code: "PGRST202" }]);
  });

  it("never throws, not even without the server key", async () => {
    world.throws = true;
    await rehearseJob("booking-calendars");
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([{ evt: "bookings_rehearsal", job: "booking-calendars", ok: false, code: "unknown" }]);
  });
});
