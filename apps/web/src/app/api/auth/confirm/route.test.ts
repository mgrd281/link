import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Auth from "@/features/account/server/auth";
import type * as Referrals from "@/features/account/server/referrals";

/**
 * GET /api/auth/confirm logs the sign-in under the iPhone app's device id when its hand-off link
 * carries one (`/api/auth/handoff`), so "Sign out device" ends the app's two sessions together; any
 * other value, or none, stays the e-mailed link's `dev_email_link`. A suspended account gets no
 * session from a link, as from a code or a password.
 */

interface State {
  /** Real accounts in this build (`supabaseEnabled`); a demo build has none. */
  enabled: boolean;
  /** verifyOtp fails (a used or expired link). */
  expired: boolean;
  logged: { deviceId: string; result: string }[];
  /** The account's `profiles.status`; `null`: no profile row. */
  status: string | null;
  /** Reading the profile fails (the database could not be reached). */
  readFails: boolean;
  /** Sessions ended on the server: "<token> <scope>". */
  revoked: string[];
  cookiesCleared: number;
  /** What the first page was made from beside the account: one entry for each account that got one. */
  firstSites: unknown[];
  /** `ensureFirstSite` could not tell whether a page waits (H3.4): it wrote nothing. */
  firstSiteFails: boolean;
  /** The friend's code an invite was settled with. */
  settled: unknown[];
}

const state = vi.hoisted((): State => ({ enabled: true, expired: false, logged: [], status: "active", readFails: false, revoked: [], cookiesCleared: 0, firstSites: [], firstSiteFails: false, settled: [] }));

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  cookieServerSupabase: () =>
    Promise.resolve({
      auth: {
        verifyOtp: () =>
          Promise.resolve(
            state.expired
              ? { data: { user: null, session: null }, error: { message: "expired" } }
              : { data: { user: { id: "u1", email: "mira@example.com" }, session: { access_token: "a.e30.b" } }, error: null },
          ),
        exchangeCodeForSession: () => Promise.resolve({ data: { user: null }, error: { message: "no code" } }),
        signOut: () => {
          state.cookiesCleared += 1;
          return Promise.resolve({ error: null });
        },
      },
    }),
  serviceSupabase: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve(
              state.readFails
                ? { data: null, error: { message: "TypeError: fetch failed", code: "" } }
                : { data: state.status === null ? null : { status: state.status }, error: null },
            ),
        }),
      }),
    }),
    auth: {
      admin: {
        // auth-js ends every session of the account when no scope is given (its default is global).
        signOut: (token: string, scope?: string) => {
          state.revoked.push(`${token} ${scope ?? "global"}`);
          return Promise.resolve({ error: null });
        },
      },
    },
  }),
}));
vi.mock("@/features/account/server/first-site", () => ({
  ensureFirstSite: (_service: unknown, _user: unknown, latest: unknown) => {
    state.firstSites.push(latest);
    return Promise.resolve(!state.firstSiteFails);
  },
}));
vi.mock("@/features/account/server/referrals", async (importOriginal) => ({
  ...(await importOriginal<typeof Referrals>()),
  settleReferral: (_service: unknown, _id: string, ref: unknown) => {
    state.settled.push(ref);
    return Promise.resolve();
  },
}));
vi.mock("@/features/account/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof Auth>()),
  recordSignIn: (_service: unknown, input: { device: { deviceId: string }; result: string }) => {
    state.logged.push({ deviceId: input.device.deviceId, result: input.result });
    return Promise.resolve();
  },
}));

const { GET } = await import("./route");

const open = (params: Record<string, string>) => GET(new Request(`http://localhost/api/auth/confirm?${new URLSearchParams(params).toString()}`) as never);

beforeEach(() => {
  state.enabled = true;
  state.expired = false;
  state.logged = [];
  state.status = "active";
  state.readFails = false;
  state.revoked = [];
  state.cookiesCleared = 0;
  state.firstSites = [];
  state.firstSiteFails = false;
  state.settled = [];
});

describe("GET /api/auth/confirm: the device in the security log", () => {
  it("names the app's device id from the hand-off link, and continues to the dashboard", async () => {
    const response = await open({ token_hash: "h", type: "magiclink", next: "/de/app", device: "dev_0123456789ab" });
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/de/app");
    expect(state.logged).toEqual([{ deviceId: "dev_0123456789ab", result: "success" }]);
  });

  it.each([[undefined], ["dev_email_link"], ["dev_ABCDEF012345"], ["evil<script>"], ["dev_0123456789abcd"]])("keeps dev_email_link for %s", async (device) => {
    await open({ token_hash: "h", type: "magiclink", next: "/de/app", ...(device ? { device } : {}) });
    expect(state.logged).toEqual([{ deviceId: "dev_email_link", result: "success" }]);
  });
});

describe("GET /api/auth/confirm: the friend's code in the link", () => {
  // Somebody came with one friend's code, then with another's: the newest link carries the newest. It was only ever compared
  // with the first one's row, so the invite counted for nobody.
  it("is noted for an account without a page before the invite is decided, as the typed code's is", async () => {
    await open({ token_hash: "h", type: "signup", next: "/de/app/welcome", ref: " ABCDEFGH " });
    expect(state.firstSites).toEqual([{ ref: "abcdefgh" }]);
    expect(state.settled).toEqual(["abcdefgh"]);
  });

  it("is none when the link carries none, or something that is no code", async () => {
    await open({ token_hash: "h", type: "signup", next: "/de/app/welcome" });
    await open({ token_hash: "h", type: "signup", next: "/de/app/welcome", ref: "<script>" });
    expect(state.firstSites).toEqual([{ ref: undefined }, { ref: undefined }]);
    expect(state.settled).toEqual([undefined, undefined]);
  });
});

describe("GET /api/auth/confirm: a suspended account", () => {
  it.each([["suspended"], ["deleted"], [null]])("profile status %s: no session, a failed sign-in in the log, and the login page says so", async (status) => {
    state.status = status;
    const response = await open({ token_hash: "h", type: "magiclink", next: "/en/app", device: "dev_0123456789ab" });
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(`${location.pathname}${location.search}`).toBe("/en/login?link=suspended");
    // Ended on the server (as /api/auth/verify does) and in this browser's cookies.
    expect(state.revoked).toEqual(["a.e30.b global"]);
    expect(state.cookiesCleared).toBe(1);
    expect(state.logged).toEqual([{ deviceId: "dev_0123456789ab", result: "failed" }]);
    expect(state.firstSites).toEqual([]);
  });

  it("an active account signs in as before (nothing revoked)", async () => {
    await open({ token_hash: "h", type: "magiclink", next: "/de/app" });
    expect(state.revoked).toEqual([]);
    expect(state.cookiesCleared).toBe(0);
    expect(state.firstSites).toHaveLength(1);
  });
});

describe("GET /api/auth/confirm: the account could not be read", () => {
  // A failed read says nothing about the account: before, it read as "not active" and the login page
  // said "suspended", and the iPhone app's web view stopped handing off for an account that is fine.
  it.each([["de"], ["ar"]])("no session, no failed sign-in in the log, and the login page asks to try again (%s)", async (locale) => {
    state.readFails = true;
    const response = await open({ token_hash: "h", type: "magiclink", next: `/${locale}/app`, device: "dev_0123456789ab" });
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(`${location.pathname}${location.search}`).toBe(`/${locale}/login?link=retry`);
    // The session the link just opened is ended, on the server and in this browser's cookies.
    // Only that one session (scope local): the account's other sessions, the app's own among them, stay.
    expect(state.revoked).toEqual(["a.e30.b local"]);
    expect(state.cookiesCleared).toBe(1);
    expect(state.logged).toEqual([]);
    expect(state.firstSites).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("GET /api/auth/confirm: the first page could not be made", () => {
  it("ends the session and asks to try again, with nothing logged", async () => {
    state.firstSiteFails = true;
    const response = await open({ token_hash: "h", type: "magiclink", next: "/en/app" });
    const location = new URL(response.headers.get("location") ?? "");
    expect(`${location.pathname}${location.search}`).toBe("/en/login?link=retry");
    expect(state.revoked).toEqual(["a.e30.b local"]);
    expect(state.cookiesCleared).toBe(1);
    expect(state.logged).toEqual([]);
  });
});

describe("GET /api/auth/confirm: never cached", () => {
  // Each answer is for one single-use token and sets (or ends) a session: no browser or cache in
  // between may keep it, also not a redirect to the login page.
  const cases: [string, () => void, Record<string, string>, string][] = [
    ["signed in", () => undefined, { token_hash: "h", type: "magiclink", next: "/de/app", device: "dev_0123456789ab" }, "/de/app"],
    ["an expired link", () => (state.expired = true), { token_hash: "h", type: "magiclink", next: "/en/app" }, "/en/login?link=expired"],
    ["no token and no code", () => undefined, { next: "/de/app" }, "/de/login?link=expired"],
    ["a suspended account", () => (state.status = "suspended"), { token_hash: "h", type: "magiclink", next: "/ar/app" }, "/ar/login?link=suspended"],
    ["the account could not be read", () => (state.readFails = true), { token_hash: "h", type: "magiclink", next: "/en/app" }, "/en/login?link=retry"],
    ["a demo build", () => (state.enabled = false), { token_hash: "h", type: "magiclink", next: "/de/app" }, "/de/login"],
  ];

  it.each(cases)("%s: Cache-Control: no-store on the redirect", async (_label, arrange, params, where) => {
    arrange();
    const response = await open(params);
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(`${location.pathname}${location.search}`).toBe(where);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
