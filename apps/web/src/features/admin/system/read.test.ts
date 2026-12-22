import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sampleSystem } from "./sample";

/** What the System card asks, and what it makes of the answer (H3.3, contract 4.5). The timer is proven in e2e/admin-system-real.spec.ts. */

interface World {
  accounts: boolean;
  token: string | null;
  gate: number;
}
const world = vi.hoisted((): World => ({ accounts: true, token: "member-session", gate: 0 }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return world.accounts;
  },
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
}));
vi.mock("@/lib/supabase/access-token", () => ({ accessToken: () => Promise.resolve(world.token) }));
vi.mock("@/features/admin/mfa/step-up", () => ({
  backToGate: () => {
    world.gate += 1;
    return Promise.resolve();
  },
}));

const { askSystem } = await import("./read");

const NOW = Date.parse("2026-12-24T12:00:00Z");
const send = vi.fn<typeof fetch>();
const answers = (status: number, body: unknown) => send.mockImplementation(() => Promise.resolve(Response.json(body, { status })));

beforeEach(() => {
  Object.assign(world, { accounts: true, token: "member-session", gate: 0 });
  send.mockReset();
  vi.stubGlobal("fetch", send);
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("askSystem", () => {
  it("asks nothing in the demo: its numbers are made up", async () => {
    world.accounts = false;
    const reading = await askSystem();
    expect(send).not.toHaveBeenCalled();
    expect(reading.answer).toEqual(sampleSystem(NOW));
    expect(reading.at).toBe(new Date(NOW).toISOString());
  });

  it("asks our route as the member, for a fresh answer, and counts from the database's clock", async () => {
    const sample = sampleSystem(NOW - 5000, true);
    answers(200, { ok: true, ...sample });
    const reading = await askSystem();
    expect(reading.answer).toEqual(sample);
    expect(reading.at).toBe(new Date(NOW - 5000).toISOString());
    expect(reading.judged.level).toBe("look");
    expect(send).toHaveBeenCalledTimes(1);
    const [address, init] = send.mock.calls[0] ?? [];
    expect(address).toBe("/api/admin/system");
    expect(init).toMatchObject({ headers: { Authorization: "Bearer member-session" }, cache: "no-store" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("names this device's time while the database has no migration, and so no clock", async () => {
    answers(200, { ok: true, database: "missing", site: sampleSystem(NOW).site });
    expect((await askSystem()).at).toBe(new Date(NOW).toISOString());
  });

  it("goes back to the gate when the second step is missing, and shows nothing", async () => {
    answers(403, { ok: false, error: "mfaRequired" });
    await expect(askSystem()).rejects.toThrow();
    expect(world.gate).toBe(1);
  });

  it.each<[string, number, unknown]>([
    ["another refusal", 403, { ok: false, error: "forbidden" }],
    ["a failing database", 502, { ok: false, error: "database" }],
    ["an answer without the server's part", 200, { ok: true, database: "missing" }],
  ])("fails on %s", async (_, status, body) => {
    answers(status, body);
    await expect(askSystem()).rejects.toThrow();
    expect(world.gate).toBe(0);
  });

  it("fails without a session, on a page that is no JSON and without a connection", async () => {
    world.token = null;
    await expect(askSystem()).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    world.token = "member-session";
    send.mockImplementation(() => Promise.resolve(new Response("<html>", { status: 403 })));
    await expect(askSystem()).rejects.toThrow();
    send.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(askSystem()).rejects.toThrow();
    expect(world.gate).toBe(0);
  });
});
