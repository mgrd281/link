import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/maintenance/booking-calendars (ADR 0110 §13; plan B7 item 2): like the bookings job's route it answers a missing
 * or wrong secret, and any call while bookings are off, with a 404 and no body (ADR 0097); allowed, it answers 202 at
 * once (pg_net waits 5 s at most) and reads the calendars in `after()`, for GET and POST alike.
 */
const state = vi.hoisted(() => ({ on: true, accounts: true, scheduled: [] as (() => Promise<void>)[], runs: 0, calls: [] as [string, unknown][] }));
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => state.scheduled.push(task) }));
vi.mock("@/features/bookings/server/guard", () => ({ bookingRoutesOn: () => state.on }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.accounts;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: unknown) => {
      state.calls.push([name, args]);
      return Promise.resolve({ data: null, error: null });
    },
  }),
}));
vi.mock("@/features/bookings/server/calendars", () => ({
  calendarEnv: () => ({}),
  runCalendarJob: () => {
    state.runs += 1;
    return Promise.resolve({ ok: true });
  },
}));

const route = await import("./route");
const request = (method: "GET" | "POST", token?: string) =>
  new Request("http://localhost/api/maintenance/booking-calendars", {
    method,
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });

beforeEach(() => {
  state.on = true;
  state.accounts = true;
  state.scheduled = [];
  state.runs = 0;
  state.calls = [];
  vi.stubEnv("MAINTENANCE_SECRET", "local-maint");
  vi.stubEnv("CRON_SECRET", "");
  vi.stubEnv("BOOKING_WORKER_SECRET", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/api/maintenance/booking-calendars", () => {
  it.each(["GET", "POST"] as const)(
    "%s without a secret or with a wrong one is a 404 with no body, and reads nothing",
    async (method) => {
      for (const token of [undefined, "wrong", ""]) {
        const response = route[method](request(method, token));
        expect(response.status).toBe(404);
        expect(await response.text()).toBe("");
      }
      expect(state.scheduled).toHaveLength(0);
    },
  );

  it("is a 404 while bookings are off, even with a secret", async () => {
    state.on = false;
    const response = route.POST(request("POST", "local-maint"));
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(state.scheduled).toHaveLength(0);
  });

  it.each(["GET", "POST"] as const)(
    "%s with MAINTENANCE_SECRET answers 202 at once and reads after the answer",
    async (method) => {
      const response = route[method](request(method, "local-maint"));
      expect(response.status).toBe(202);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: true, accepted: true });
      expect(state.runs).toBe(0);
      expect(state.scheduled).toHaveLength(1);
      await state.scheduled[0]?.();
      expect(state.runs).toBe(1);
    },
  );

  it("takes CRON_SECRET and BOOKING_WORKER_SECRET, the secret pg_cron's worker_call sends, only while they are set", () => {
    expect(route.POST(request("POST", "local-worker")).status).toBe(404);
    vi.stubEnv("CRON_SECRET", "local-cron");
    vi.stubEnv("BOOKING_WORKER_SECRET", "local-worker");
    expect(route.GET(request("GET", "local-cron")).status).toBe(202);
    expect(route.POST(request("POST", "local-worker")).status).toBe(202);
  });

  it("runs on Node for up to a minute, per request, and exports nothing else", () => {
    expect(Object.keys(route).sort()).toEqual(["GET", "POST", "dynamic", "maxDuration", "runtime"]);
    expect([route.runtime, route.dynamic, route.maxDuration]).toEqual(["nodejs", "force-dynamic", 60]);
  });
});

/**
 * Before the flag (contract H, 4.8): with real accounts, pg_cron's own secret and only that one wakes a rehearsal, so the
 * owner sees a heartbeat before bookings go live. It beats and does none of the job's work.
 */
describe("/api/maintenance/booking-calendars while bookings are off: the rehearsal", () => {
  beforeEach(() => {
    state.on = false;
    vi.stubEnv("CRON_SECRET", "local-cron");
    vi.stubEnv("BOOKING_WORKER_SECRET", "local-worker");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("EMAIL_TRANSPORT", "capture");
    vi.stubEnv("BOOKING_EMAIL_FROM", "termine@buchung.linkyo.test");
    vi.stubEnv("BOOKING_TOKEN_SECRET", "0123456789abcdef0123456789abcdef");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(["GET", "POST"] as const)("%s with BOOKING_WORKER_SECRET answers 202, beats once and never starts the job", async (method) => {
    const response = route[method](request(method, "local-worker"));
    expect(response.status).toBe(202);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(state.calls).toEqual([]);
    expect(state.scheduled).toHaveLength(1);
    await state.scheduled[0]?.();
    expect(state.calls).toEqual([["booking_heartbeat_beat", { job: "booking-calendars", ok: true }]]);
    expect(state.runs).toBe(0);
  });

  it("is a 404 with no body for the other two secrets, a wrong one and none", async () => {
    for (const token of ["local-maint", "local-cron", "wrong", "", undefined]) {
      const response = route.POST(request("POST", token));
      expect(response.status, String(token)).toBe(404);
      expect(await response.text()).toBe("");
    }
    vi.stubEnv("BOOKING_WORKER_SECRET", "");
    expect(route.POST(request("POST", "")).status).toBe(404);
    expect(state.scheduled).toHaveLength(0);
  });

  it("is a 404 in the demo, whatever the secret", async () => {
    state.accounts = false;
    const response = route.POST(request("POST", "local-worker"));
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(state.scheduled).toHaveLength(0);
  });

  it("does not ask for the e-mails: this job sends none", async () => {
    vi.stubEnv("BOOKING_EMAIL_FROM", "");
    route.POST(request("POST", "local-worker"));
    await state.scheduled[0]?.();
    expect(state.calls).toEqual([["booking_heartbeat_beat", { job: "booking-calendars", ok: true }]]);
  });
});
