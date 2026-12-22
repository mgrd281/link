import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/maintenance/booking-calendars (ADR 0110 §13; plan B7 item 2): like the bookings job's route it answers a missing
 * or wrong secret, and any call while bookings are off, with a 404 and no body (ADR 0097); allowed, it answers 202 at
 * once (pg_net waits 5 s at most) and reads the calendars in `after()`, for GET and POST alike.
 */
const state = vi.hoisted(() => ({ on: true, scheduled: [] as (() => Promise<void>)[], runs: 0 }));
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => state.scheduled.push(task) }));
vi.mock("@/features/bookings/server/guard", () => ({ bookingRoutesOn: () => state.on }));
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
  state.scheduled = [];
  state.runs = 0;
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
