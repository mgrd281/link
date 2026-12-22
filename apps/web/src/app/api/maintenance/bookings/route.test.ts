import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/maintenance/bookings (ADR 0110 §12; plan B5 item 2): like every maintenance route it answers a missing or wrong
 * secret with a 404 and no body (ADR 0097), and so does it while bookings are off; allowed, it answers 202 at once
 * (pg_net waits 5 s at most) and runs the outbox job in `after()`, for GET (pg_net, Vercel Cron) and POST alike.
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
vi.mock("@/features/bookings/server/outbox", () => ({
  outboxEnv: () => ({}),
  runOutboxJob: () => {
    state.runs += 1;
    return Promise.resolve({ ok: true });
  },
}));

const route = await import("./route");
const request = (method: "GET" | "POST", token?: string) =>
  new Request("http://localhost/api/maintenance/bookings", { method, headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });

beforeEach(() => {
  state.on = true;
  state.accounts = true;
  state.scheduled = [];
  state.runs = 0;
  state.calls = [];
  vi.stubEnv("MAINTENANCE_SECRET", "local-maint");
  vi.stubEnv("CRON_SECRET", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/api/maintenance/bookings", () => {
  it.each(["GET", "POST"] as const)("%s without a secret or with a wrong one is a 404 with no body, and runs nothing", async (method) => {
    for (const token of [undefined, "wrong", ""]) {
      const response = route[method](request(method, token));
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("");
    }
    expect(state.scheduled).toHaveLength(0);
  });

  it("is a 404 while bookings are off, even with the secret", async () => {
    state.on = false;
    const response = route.POST(request("POST", "local-maint"));
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(state.scheduled).toHaveLength(0);
  });

  it.each(["GET", "POST"] as const)("%s with MAINTENANCE_SECRET answers 202 at once and runs the job after the answer", async (method) => {
    const response = route[method](request(method, "local-maint"));
    expect(response.status).toBe(202);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(state.runs).toBe(0);
    expect(state.scheduled).toHaveLength(1);
    await state.scheduled[0]?.();
    expect(state.runs).toBe(1);
  });

  it("takes CRON_SECRET too", () => {
    vi.stubEnv("CRON_SECRET", "local-cron");
    expect(route.GET(request("GET", "local-cron")).status).toBe(202);
  });

  it("takes BOOKING_WORKER_SECRET, the secret pg_cron's worker_call sends (B5-R8; no other route takes it: maintenance.test.ts)", () => {
    vi.stubEnv("BOOKING_WORKER_SECRET", "local-worker");
    expect(route.POST(request("POST", "local-worker")).status).toBe(202);
    expect(route.GET(request("GET", "local-worker")).status).toBe(202);
    vi.stubEnv("BOOKING_WORKER_SECRET", "");
    expect(route.POST(request("POST", "local-worker")).status).toBe(404);
  });
});

/**
 * Before the flag (contract H, 4.8): with real accounts, pg_cron's own secret and only that one wakes a rehearsal, so the
 * owner sees a heartbeat before bookings go live. It beats and does none of the job's work.
 */
describe("/api/maintenance/bookings while bookings are off: the rehearsal", () => {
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
    expect(state.calls).toEqual([["booking_heartbeat_beat", { job: "bookings", ok: true }]]);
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

  it("beats 'not well' while the booking e-mails have no transport", async () => {
    vi.stubEnv("BOOKING_EMAIL_FROM", "");
    expect(route.POST(request("POST", "local-worker")).status).toBe(202);
    await state.scheduled[0]?.();
    expect(state.calls).toEqual([["booking_heartbeat_beat", { job: "bookings", ok: false }]]);
    expect(state.runs).toBe(0);
  });
});
