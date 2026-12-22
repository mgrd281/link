import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/maintenance/bookings (ADR 0110 §12; plan B5 item 2): like every maintenance route it answers a missing or wrong
 * secret with a 404 and no body (ADR 0097), and so does it while bookings are off; allowed, it answers 202 at once
 * (pg_net waits 5 s at most) and runs the outbox job in `after()`, for GET (pg_net, Vercel Cron) and POST alike.
 */
const state = vi.hoisted(() => ({ on: true, scheduled: [] as (() => Promise<void>)[], runs: 0 }));
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => state.scheduled.push(task) }));
vi.mock("@/features/bookings/server/guard", () => ({ bookingRoutesOn: () => state.on }));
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
  state.scheduled = [];
  state.runs = 0;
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
