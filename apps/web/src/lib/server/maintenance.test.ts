import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { maintenanceAllowed, routeSecretAllowed } from "./maintenance";

/**
 * maintenanceAllowed: a maintenance route runs only for a bearer token equal to MAINTENANCE_SECRET or
 * CRON_SECRET, each counted only when it is set and not empty, read at call time.
 */

const call = (authorization?: string) =>
  maintenanceAllowed(new Request("http://localhost/api/maintenance/refresh-pages", authorization === undefined ? {} : { headers: { authorization } }));

const secrets = (maintenance: string | undefined, cron: string | undefined) => {
  vi.stubEnv("MAINTENANCE_SECRET", maintenance);
  vi.stubEnv("CRON_SECRET", cron);
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("maintenanceAllowed", () => {
  it("refuses a request without an Authorization header", () => {
    secrets("maint-secret", "cron-secret");
    expect(call()).toBe(false);
  });

  it("refuses a wrong token, another scheme and a token of another length", () => {
    secrets("maint-secret", "cron-secret");
    expect(call("Bearer wrong")).toBe(false);
    expect(call("Bearer maint-secret-and-more")).toBe(false);
    expect(call("Bearer cron-secre")).toBe(false);
    expect(call("Basic maint-secret")).toBe(false);
    expect(call("maint-secret")).toBe(false);
    expect(call("Bearer maint-secret extra")).toBe(false);
  });

  it("refuses everything when no secret is configured, or the configured ones are empty", () => {
    secrets(undefined, undefined);
    expect(call("Bearer anything")).toBe(false);
    secrets("", "");
    expect(call("Bearer anything")).toBe(false);
    expect(call("Bearer ")).toBe(false);
    expect(call("Bearer")).toBe(false);
  });

  it("accepts either secret", () => {
    secrets("maint-secret", "cron-secret");
    expect(call("Bearer maint-secret")).toBe(true);
    expect(call("Bearer cron-secret")).toBe(true);
    // The scheme is case-insensitive (lib/server/user.ts `bearer`), as Vercel and curl send it.
    expect(call("bearer cron-secret")).toBe(true);
  });

  it("lets a token pass only for a secret that is set", () => {
    secrets("maint-secret", "");
    expect(call("Bearer maint-secret")).toBe(true);
    expect(call("Bearer cron-secret")).toBe(false);

    secrets(undefined, "cron-secret");
    expect(call("Bearer cron-secret")).toBe(true);
    expect(call("Bearer maint-secret")).toBe(false);
  });

  it("accepts a CRON_SECRET equal to MAINTENANCE_SECRET", () => {
    secrets("same-secret", "same-secret");
    expect(call("Bearer same-secret")).toBe(true);
    expect(call("Bearer other")).toBe(false);
  });

  it("takes BOOKING_WORKER_SECRET only where a route names it: the bookings job and the calendars job (B5-R8: pg_net's queue must not open every route)", () => {
    secrets("maint-secret", "");
    vi.stubEnv("BOOKING_WORKER_SECRET", "worker-secret");
    expect(call("Bearer worker-secret")).toBe(false);
    for (const job of ["bookings", "booking-calendars"]) {
      vi.stubEnv("BOOKING_WORKER_SECRET", "worker-secret");
      const allowed = (authorization: string) => maintenanceAllowed(new Request(`http://localhost/api/maintenance/${job}`, { headers: { authorization } }), ["BOOKING_WORKER_SECRET"]);
      expect(allowed("Bearer worker-secret")).toBe(true);
      expect(allowed("Bearer maint-secret")).toBe(true);
      expect(allowed("Bearer wrong")).toBe(false);
      vi.stubEnv("BOOKING_WORKER_SECRET", "");
      expect(allowed("Bearer ")).toBe(false);
      expect(allowed("Bearer worker-secret")).toBe(false);
    }
    // The two jobs worker_call wakes, and no other route of the app.
    const app = path.resolve(import.meta.dirname, "../../app");
    const named = globSync("**/route.ts", { cwd: app }).filter((file) => readFileSync(path.join(app, file), "utf8").includes('maintenanceAllowed(request, ["BOOKING_WORKER_SECRET"])'));
    expect(named.sort()).toEqual(["api/maintenance/booking-calendars/route.ts", "api/maintenance/bookings/route.ts"]);
  });

  it("reads the environment at call time", () => {
    secrets(undefined, undefined);
    expect(call("Bearer late-secret")).toBe(false);
    secrets(undefined, "late-secret");
    expect(call("Bearer late-secret")).toBe(true);
    secrets(undefined, undefined);
    expect(call("Bearer late-secret")).toBe(false);
  });
});

describe("routeSecretAllowed", () => {
  const worker = (authorization?: string) =>
    routeSecretAllowed(new Request("http://localhost/api/maintenance/bookings", authorization === undefined ? {} : { headers: { authorization } }), "BOOKING_WORKER_SECRET");

  it("accepts that one secret and neither of the other two", () => {
    secrets("maint-secret", "cron-secret");
    vi.stubEnv("BOOKING_WORKER_SECRET", "worker-secret");
    expect(worker("Bearer worker-secret")).toBe(true);
    for (const refused of [undefined, "Bearer maint-secret", "Bearer cron-secret", "Bearer worker-secre", "Bearer worker-secret extra", "Basic worker-secret", "Bearer "]) expect(worker(refused), refused).toBe(false);
  });

  it("refuses everything while it is unset or empty", () => {
    secrets("maint-secret", "cron-secret");
    for (const value of [undefined, ""]) {
      vi.stubEnv("BOOKING_WORKER_SECRET", value);
      for (const refused of ["Bearer ", "Bearer", "Bearer undefined", "Bearer maint-secret"]) expect(worker(refused), refused).toBe(false);
    }
  });
});
