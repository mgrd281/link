import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ enabled: true, rpc: vi.fn(), prepared: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
}));
/** The client's request can be given up (`abortSignal`), as the route does when the database is silent. */
vi.mock("@/lib/supabase/server", () => ({
  anonServerSupabase: () => ({ rpc: (name: string, args: unknown) => ({ abortSignal: (signal: AbortSignal) => state.rpc(name, args, signal) as unknown }) }),
}));
vi.mock("@/features/previews/claim", () => ({ findPrepared: ({ username }: { username: string }) => ({ kind: username === "vorbereitet" ? "reserved" : "none" }) }));

vi.mock("@/features/previews/server/claim-anywhere", () => ({ claimInDatabase: (input: unknown, signal: AbortSignal) => state.prepared(input, signal) as unknown }));

const { GET } = await import("./route");
const ask = async (name: string, from = "") => {
  const response = await GET(new Request(`http://localhost/api/username?name=${encodeURIComponent(name)}`, from ? { headers: { "x-forwarded-for": from } } : {}));
  return { status: response.status, body: (await response.json()) as unknown, headers: response.headers };
};

beforeEach(() => {
  state.enabled = true;
  state.rpc.mockReset().mockResolvedValue({ data: "ok", error: null });
  state.prepared.mockReset().mockResolvedValue({ kind: "none" });
});

describe("GET /api/username", () => {
  it("answers what the database says about a well-formed name, never from a cache", async () => {
    const free = await ask(" Mila-Aurel ");
    expect([free.status, free.body, free.headers.get("cache-control")]).toEqual([200, { status: "ok" }, "no-store"]);
    expect(state.rpc).toHaveBeenCalledWith("username_status", { candidate: "mila-aurel" }, expect.any(AbortSignal));
    state.rpc.mockResolvedValue({ data: "usernameTaken", error: null });
    expect((await ask("mila")).body).toEqual({ status: "usernameTaken" });
  });

  it("asks about the whole name, never about a part of it", async () => {
    await ask(`${" ".repeat(36)}mila-long`);
    expect(state.rpc).toHaveBeenCalledWith("username_status", { candidate: "mila-long" }, expect.any(AbortSignal));
  });

  it("asks nobody for a malformed or a reserved name", async () => {
    expect((await ask("a")).body).toEqual({ status: "invalidUsername" });
    expect((await ask("ünicode")).body).toEqual({ status: "invalidUsername" });
    expect((await ask("admin")).body).toEqual({ status: "reservedUsername" });
    expect((await ask("x".repeat(5000))).body).toEqual({ status: "invalidUsername" });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("says of a prepared page's name only that it is taken, as of any other, and takes the same way to it", async () => {
    const prepared = await ask("vorbereitet");
    // Without the question to the database its answer came four times as fast, and so told on it.
    expect(state.rpc).toHaveBeenCalledTimes(1);
    state.rpc.mockResolvedValue({ data: "usernameTaken", error: null });
    const taken = await ask("vergeben");
    expect(prepared.body).toEqual(taken.body);
    expect(prepared.status).toBe(taken.status);
  });

  it("asks both functions for a taken, a reserved and a free name, under one limit", async () => {
    for (const [name, status, kind] of [["vergeben", "usernameTaken", "none"], ["vorbereitet", "ok", "none"], ["frei", "ok", "none"], ["team-page", "ok", "reserved"]] as const) {
      state.rpc.mockReset().mockResolvedValue({ data: status, error: null });
      state.prepared.mockReset().mockResolvedValue({ kind });
      await ask(name);
      expect(state.rpc, name).toHaveBeenCalledTimes(1);
      expect(state.prepared, name).toHaveBeenCalledTimes(1);
      expect(state.prepared).toHaveBeenCalledWith({ email: "", username: name, locale: "de" }, state.rpc.mock.calls[0]?.[2]);
    }
  });

  it("says taken for a name a page of the code or one of the team's keeps", async () => {
    state.prepared.mockResolvedValue({ kind: "reserved" });
    expect((await ask("team-page")).body).toEqual({ status: "usernameTaken" });
    state.prepared.mockResolvedValue({ kind: "none" });
    expect((await ask("vorbereitet")).body).toEqual({ status: "usernameTaken" });
  });

  it("never says free when the team's pages could not be asked, and still says taken", async () => {
    state.prepared.mockResolvedValue({ kind: "unanswered" });
    expect((await ask("mila")).status).toBe(502);
    expect((await ask("vorbereitet")).body).toEqual({ status: "usernameTaken" });
    state.rpc.mockResolvedValue({ data: "usernameTaken", error: null });
    expect((await ask("mila")).body).toEqual({ status: "usernameTaken" });
  });

  it("is a 404 in the demo, a 502 when the database fails or answers something else", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    expect((await ask("mila")).status).toBe(502);
    state.rpc.mockResolvedValue({ data: "maybe", error: null });
    expect((await ask("mila")).status).toBe(502);
    state.enabled = false;
    expect((await ask("mila")).status).toBe(404);
  });

  it("gives a silent database up after four seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const stop = new AbortController();
      setTimeout(() => stop.abort(new DOMException("timed out", "TimeoutError")), ms);
      return stop.signal;
    });
    // As postgrest-js does: a request that is given up resolves with an error, it does not throw.
    state.rpc.mockImplementation((_name, _args, signal: AbortSignal) => new Promise((resolve) => signal.addEventListener("abort", () => resolve({ data: null, error: { message: "TimeoutError" } }))));
    const answered = ask("mila");
    await vi.advanceTimersByTimeAsync(4000);
    expect((await answered).status).toBe(502);
    timeout.mockRestore();
    vi.useRealTimers();
  });

  it("refuses the 61st question of an address in ten minutes with Retry-After, and still answers another", async () => {
    for (let n = 0; n < 60; n++) expect((await ask("mila", "203.0.113.9")).status).toBe(200);
    const refused = await ask("mila", "203.0.113.9");
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await ask("mila", "203.0.113.10")).status).toBe(200);
  });
});
