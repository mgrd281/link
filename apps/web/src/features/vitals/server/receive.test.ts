import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown; signal: unknown }[], error: null as { code?: string; message?: string } | null, throws: false }));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: unknown) => ({
      abortSignal: (signal: AbortSignal) => {
        state.calls.push({ name, args, signal });
        return state.throws ? Promise.reject(new Error("down 203.0.113.9")) : Promise.resolve({ data: "stored", error: state.error });
      },
    }),
  }),
}));

const { storeVitals } = await import("./receive");

const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const report = { route: "/preise", lcp: 1200 };
let address = 0;
const next = () => `198.51.100.${String((address += 1))}`;
const logged = vi.spyOn(console, "error");

beforeEach(() => {
  state.calls = [];
  state.error = null;
  state.throws = false;
  logged.mockReset().mockImplementation(() => undefined);
});
afterEach(() => logged.mockReset());

describe("storing a loading time", () => {
  it("hands the database the report and a device class, with no address and no browser string, within three seconds", async () => {
    const from = next();
    await storeVitals(report, { address: from, userAgent: PHONE });
    expect(state.calls).toHaveLength(1);
    expect(state.calls[0]).toMatchObject({ name: "web_vitals_record", args: { report: { route: "/preise", lcp: 1200, device: "mobile" } } });
    expect(state.calls[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.stringify(state.calls)).not.toContain(from);
    expect(JSON.stringify(state.calls)).not.toContain("iPhone");
  });

  it("is silent on a database without the table", async () => {
    state.error = { code: "PGRST202", message: "Could not find the function" };
    await storeVitals(report, { address: next(), userAgent: PHONE });
    expect(logged).not.toHaveBeenCalled();
  });

  it("logs the code of any other failure and never the report, and never throws", async () => {
    state.error = { code: "57014", message: "timeout for /preise" };
    await storeVitals(report, { address: next(), userAgent: PHONE });
    expect(logged.mock.calls).toEqual([["vitals: not stored", "57014"]]);
    logged.mockClear();
    state.throws = true;
    await expect(storeVitals(report, { address: next(), userAgent: PHONE })).resolves.toBeUndefined();
    expect(logged.mock.calls).toEqual([["vitals: not stored"]]);
  });

  it("stores thirty a minute from one address", async () => {
    const from = next();
    for (let at = 0; at < 31; at += 1) await storeVitals(report, { address: from, userAgent: PHONE });
    expect(state.calls).toHaveLength(30);
  });
});
