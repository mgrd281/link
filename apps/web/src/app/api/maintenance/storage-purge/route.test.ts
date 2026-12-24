import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/maintenance/storage-purge: MAINTENANCE_SECRET, or a 404. Folders of prepared pages that never got a page (H3.4)
 * go into the queue first, then the queue is worked through; a database without that function, or one that refuses it, is no
 * reason to leave the queue alone.
 */
interface World {
  enabled: boolean;
  /** What happened, in its order. */
  steps: string[];
  orphans: { data: number | null; error: { code?: string; message?: string } | null } | Error;
  drained: { removed: number; failed: number } | Error;
}
const state = vi.hoisted((): World => ({ enabled: true, steps: [], orphans: { data: 0, error: null }, drained: { removed: 0, failed: 0 } }));

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: unknown) => {
      state.steps.push(`${name} ${JSON.stringify(args)}`);
      return state.orphans instanceof Error ? Promise.reject(state.orphans) : Promise.resolve(state.orphans);
    },
  }),
}));
vi.mock("@/lib/server/storage-purge", async (original) => ({
  ...(await original<object>()),
  drainStoragePurge: (limit: number) => {
    state.steps.push(`drain ${String(limit)}`);
    return state.drained instanceof Error ? Promise.reject(state.drained) : Promise.resolve(state.drained);
  },
}));

const { POST } = await import("./route");

async function run(token?: string) {
  const response = await POST(new Request("http://localhost/api/maintenance/storage-purge", { method: "POST", headers: token === undefined ? {} : { authorization: `Bearer ${token}` } }));
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null };
}

beforeEach(() => {
  vi.stubEnv("MAINTENANCE_SECRET", "maint-secret");
  Object.assign(state, { enabled: true, steps: [], orphans: { data: 0, error: null }, drained: { removed: 0, failed: 0 } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the upkeep of Storage", () => {
  it("does not exist without the secret, and does nothing then", async () => {
    expect(await run()).toEqual({ status: 404, body: null });
    expect(await run("another")).toEqual({ status: 404, body: null });
    vi.stubEnv("MAINTENANCE_SECRET", "");
    expect((await run("")).status).toBe(404);
    vi.stubEnv("MAINTENANCE_SECRET", "maint-secret");
    state.enabled = false;
    expect((await run("maint-secret")).status).toBe(404);
    expect(state.steps).toEqual([]);
  });

  it("queues folders without a page, then removes what is due", async () => {
    state.orphans = { data: 2, error: null };
    state.drained = { removed: 3, failed: 1 };
    expect(await run("maint-secret")).toEqual({ status: 200, body: { ok: true, orphans: 2, removed: 3, failed: 1 } });
    expect(state.steps).toEqual(['queue_prepared_orphans {"most":100}', "drain 100"]);
  });

  it("works through the queue on a database without the prepared pages, and says nothing about it", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.orphans = { data: null, error: { code: "PGRST202", message: "Could not find the function public.queue_prepared_orphans(most) in the schema cache" } };
    state.drained = { removed: 1, failed: 0 };
    expect(await run("maint-secret")).toEqual({ status: 200, body: { ok: true, orphans: 0, removed: 1, failed: 0 } });
    expect(said).not.toHaveBeenCalled();
  });

  it("works through the queue also when looking for those folders fails, and says so", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.drained = { removed: 1, failed: 0 };
    for (const failure of [{ data: null, error: { code: "57014", message: "canceling statement" } }, new Error("offline")] as const) {
      state.orphans = failure;
      expect(await run("maint-secret")).toEqual({ status: 500, body: { ok: false, removed: 1, failed: 0 } });
    }
    expect(said).toHaveBeenCalledTimes(2);
    expect(state.steps.filter((step) => step.startsWith("drain"))).toHaveLength(2);
  });

  it("answers 500 when the queue can not be read", async () => {
    state.drained = new Error("storage_purge: down");
    expect(await run("maint-secret")).toEqual({ status: 500, body: { ok: false } });
  });
});
