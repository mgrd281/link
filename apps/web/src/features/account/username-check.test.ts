import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ enabled: true }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
}));

const { checkUsername } = await import("./username-check");
const answers = (status: number, body: unknown) => vi.fn(() => Promise.resolve(Response.json(body, { status })));

afterEach(() => {
  state.enabled = true;
  vi.unstubAllGlobals();
});

describe("asking whether an address is free", () => {
  it("passes the server's answer on, asked by the plain name", async () => {
    const fetch = answers(200, { status: "usernameTaken" });
    vi.stubGlobal("fetch", fetch);
    expect(await checkUsername(" Mila-Aurel ")).toBe("usernameTaken");
    expect(fetch).toHaveBeenCalledWith("/api/username?name=mila-aurel", {});
  });

  it("knows a malformed and a reserved name without asking, in the demo too", async () => {
    const fetch = answers(200, { status: "ok" });
    vi.stubGlobal("fetch", fetch);
    for (const enabled of [true, false]) {
      state.enabled = enabled;
      expect(await checkUsername("a b")).toBe("invalidUsername");
      expect(await checkUsername("admin")).toBe("reservedUsername");
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("claims nothing where nobody can say: the demo, no connection, past the limit, a broken answer", async () => {
    vi.stubGlobal("fetch", answers(200, { status: "ok" }));
    state.enabled = false;
    expect(await checkUsername("mila")).toBe("unknown");
    state.enabled = true;
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
    expect(await checkUsername("mila")).toBe("unknown");
    for (const [status, body] of [[429, { error: "tooManyRequests" }], [502, { error: "unavailable" }], [200, { status: "maybe" }], [200, []]] as const) {
      vi.stubGlobal("fetch", answers(status, body));
      expect(await checkUsername("mila"), String(status)).toBe("unknown");
    }
  });
});
