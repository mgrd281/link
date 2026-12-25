import { describe, expect, it } from "vitest";

import { databaseRefusal, limitWait, refuse, secondsToNextBerlinDay, sqlCode, TIME_REFUSALS } from "./respond";

const NOW = new Date("2027-03-01T22:00:00Z"); // 23:00 in Berlin
const raised = (code: string, details?: string) => ({ code: "P0001", message: `linkyo:${code}`, ...(details ? { details } : {}) });

describe("ADR 0110 §5's answers", () => {
  it("maps every time refusal to 409 with its own code", () => {
    for (const code of TIME_REFUSALS) expect(databaseRefusal(raised(code), NOW)).toEqual({ ok: false, status: 409, error: code });
    expect(TIME_REFUSALS).toEqual(["taken", "busy", "closed", "cap", "notice", "window"]);
  });

  it("maps a service or option that is gone to 410, no offer to 423 and no public page to 404", () => {
    expect(databaseRefusal(raised("service"), NOW)).toMatchObject({ status: 410, error: "service" });
    expect(databaseRefusal(raised("option"), NOW)).toMatchObject({ status: 410, error: "option" });
    expect(databaseRefusal(raised("unavailable"), NOW)).toMatchObject({ status: 423, error: "unavailable" });
    expect(databaseRefusal(raised("notPublic"), NOW)).toMatchObject({ status: 404, error: "notFound" });
    expect(databaseRefusal(raised("notFound"), NOW)).toMatchObject({ status: 404, error: "notFound" });
  });

  it("maps an offer that changed since the page was drawn to 409, apart from the time refusals", () => {
    expect(databaseRefusal(raised("changed"), NOW)).toEqual({ ok: false, status: 409, error: "changed" });
    expect(TIME_REFUSALS).not.toContain("changed");
  });

  it("maps a limit to 429 with Retry-After and the reason, a reused key to 422, bad input to 400 with the field", () => {
    expect(databaseRefusal(raised("limit", "email"), NOW)).toEqual({
      ok: false,
      status: 429,
      error: "limit",
      extra: { reason: "email", retryAfter: 3600 },
      headers: { "Retry-After": "3600" },
    });
    expect(databaseRefusal(raised("limit", "ip_holds"), NOW)).toMatchObject({ extra: { reason: "ip_holds", retryAfter: 600 }, headers: { "Retry-After": "600" } });
    expect(databaseRefusal(raised("limit", "account_holds"), NOW)).toMatchObject({ extra: { reason: "account_holds", retryAfter: 600 } });
    expect(databaseRefusal(raised("key_reuse"), NOW)).toMatchObject({ status: 422, error: "key_reuse" });
    expect(databaseRefusal(raised("invalid", "phone"), NOW)).toEqual({ ok: false, status: 400, error: "invalid", extra: { field: "phone" } });
    for (const code of ["state", "cutoff", "moves", "once", "too_late"]) expect(databaseRefusal(raised(code), NOW)).toMatchObject({ status: 409, error: code });
  });

  it("answers a lock wait that ran out (55P03) with 503 busy_retry and Retry-After: 2", () => {
    expect(databaseRefusal({ code: "55P03", message: "canceling statement due to lock timeout" }, NOW)).toEqual({
      ok: false,
      status: 503,
      error: "busy_retry",
      headers: { "Retry-After": "2" },
    });
  });

  it("answers a deadlock (40P01, the transaction was rolled back) with 503 busy_retry too, never 502", () => {
    expect(databaseRefusal({ code: "40P01", message: "deadlock detected" }, NOW)).toEqual({
      ok: false,
      status: 503,
      error: "busy_retry",
      headers: { "Retry-After": "2" },
    });
  });

  it("answers a missing migration with 503 unavailable and anything else with 502, never the message", async () => {
    expect(databaseRefusal({ code: "PGRST202", message: "Could not find the function public.booking_create" }, NOW)).toMatchObject({ status: 503, error: "unavailable" });
    expect(databaseRefusal({ code: "23505", message: "duplicate key mila@example.com" }, NOW)).toEqual({ ok: false, status: 502, error: "failed" });
    expect(databaseRefusal(raised("whatever"), NOW)).toMatchObject({ status: 502, error: "failed" });
    const response = refuse(databaseRefusal({ code: "P0001", message: "linkyo:limit", details: "email" }, NOW));
    expect(response.status).toBe(429);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("retry-after")).toBe("3600");
    expect(await response.json()).toEqual({ ok: false, error: "limit", reason: "email", retryAfter: 3600 });
  });

  it("reads linkyo codes only from P0001", () => {
    expect(sqlCode({ code: "P0001", message: "linkyo:taken" })).toBe("taken");
    expect(sqlCode({ code: "XX000", message: "linkyo:taken" })).toBeNull();
    expect(sqlCode({ code: "P0001", message: "taken" })).toBeNull();
  });

  it("waits for the next Berlin day for the address cap, about a hold's life for holds", () => {
    expect(secondsToNextBerlinDay(new Date("2027-03-01T22:59:59Z"))).toBe(1);
    expect(secondsToNextBerlinDay(new Date("2027-07-01T21:00:00Z"))).toBe(3600);
    expect(limitWait("email", NOW)).toBe(3600);
    expect(limitWait("extend", NOW)).toBe(600);
    expect(limitWait("email_account", NOW)).toBe(3600);
  });
});
