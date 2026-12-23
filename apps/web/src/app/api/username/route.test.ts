import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ enabled: true, rpc: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
}));
vi.mock("@/lib/supabase/server", () => ({ anonServerSupabase: () => ({ rpc: state.rpc }) }));
vi.mock("@/features/previews/claim", () => ({ findPrepared: ({ username }: { username: string }) => ({ kind: username === "vorbereitet" ? "reserved" : "none" }) }));

const { GET } = await import("./route");
const ask = async (name: string, from = "") => {
  const response = await GET(new Request(`http://localhost/api/username?name=${encodeURIComponent(name)}`, from ? { headers: { "x-forwarded-for": from } } : {}));
  return { status: response.status, body: (await response.json()) as unknown, headers: response.headers };
};

beforeEach(() => {
  state.enabled = true;
  state.rpc.mockReset().mockResolvedValue({ data: "ok", error: null });
});

describe("GET /api/username", () => {
  it("answers what the database says about a well-formed name, never from a cache", async () => {
    const free = await ask(" Mila-Aurel ");
    expect([free.status, free.body, free.headers.get("cache-control")]).toEqual([200, { status: "ok" }, "no-store"]);
    expect(state.rpc).toHaveBeenCalledWith("username_status", { candidate: "mila-aurel" });
    state.rpc.mockResolvedValue({ data: "usernameTaken", error: null });
    expect((await ask("mila")).body).toEqual({ status: "usernameTaken" });
  });

  it("asks nobody for a malformed or a reserved name", async () => {
    expect((await ask("a")).body).toEqual({ status: "invalidUsername" });
    expect((await ask("ünicode")).body).toEqual({ status: "invalidUsername" });
    expect((await ask("admin")).body).toEqual({ status: "reservedUsername" });
    expect((await ask("x".repeat(5000))).body).toEqual({ status: "invalidUsername" });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("says of a prepared page's name only that it is taken, as of any other", async () => {
    const prepared = await ask("vorbereitet");
    state.rpc.mockResolvedValue({ data: "usernameTaken", error: null });
    const taken = await ask("vergeben");
    expect(prepared.body).toEqual(taken.body);
    expect(prepared.status).toBe(taken.status);
  });

  it("is a 404 in the demo, a 502 when the database fails or answers something else", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    expect((await ask("mila")).status).toBe(502);
    state.rpc.mockResolvedValue({ data: "maybe", error: null });
    expect((await ask("mila")).status).toBe(502);
    state.enabled = false;
    expect((await ask("mila")).status).toBe(404);
  });

  it("refuses the 61st question of an address in ten minutes with Retry-After, and still answers another", async () => {
    for (let n = 0; n < 60; n++) expect((await ask("mila", "203.0.113.9")).status).toBe(200);
    const refused = await ask("mila", "203.0.113.9");
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await ask("mila", "203.0.113.10")).status).toBe(200);
  });
});
