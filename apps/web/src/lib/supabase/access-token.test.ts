import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The access token for our own routes. Who holds no session cookie has none, and the account's library is not loaded to
 * find that out (ADR 0137); with the cookie the library decides, because the session behind it may be over.
 */
const state = vi.hoisted((): { enabled: boolean; loads: number; session: { access_token: string } | null } => ({ enabled: true, loads: 0, session: null }));
vi.mock("./config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
}));
vi.mock("./browser", () => ({
  loadBrowserSupabase: () => {
    state.loads += 1;
    return Promise.resolve({ auth: { getSession: () => Promise.resolve({ data: { session: state.session } }) } });
  },
}));

const { accessToken } = await import("./access-token");
const COOKIE = "theme=dark; sb-abcd-auth-token=base64-x";

describe("accessToken", () => {
  beforeEach(() => {
    state.enabled = true;
    state.loads = 0;
    state.session = { access_token: "token-1" };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("answers null at once without the session cookie, and loads nothing", async () => {
    vi.stubGlobal("document", { cookie: "theme=dark" });
    expect(await accessToken()).toBeNull();
    expect(state.loads).toBe(0);
  });

  it("asks the library with the cookie: the session's token, or null when the session is over", async () => {
    vi.stubGlobal("document", { cookie: COOKIE });
    expect(await accessToken()).toBe("token-1");
    state.session = null;
    expect(await accessToken()).toBeNull();
    expect(state.loads).toBe(2);
  });

  it("looks at the cookie each time: a sign-in on this very page counts", async () => {
    const page = { cookie: "" };
    vi.stubGlobal("document", page);
    expect(await accessToken()).toBeNull();
    page.cookie = COOKIE;
    expect(await accessToken()).toBe("token-1");
  });

  it("has none in the demo, whatever cookies there are", async () => {
    state.enabled = false;
    vi.stubGlobal("document", { cookie: COOKIE });
    expect(await accessToken()).toBeNull();
    expect(state.loads).toBe(0);
  });
});
