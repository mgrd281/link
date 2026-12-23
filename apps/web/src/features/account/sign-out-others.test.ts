import { createClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { endOtherSessions } from "./sign-out-others";

/**
 * "Alle anderen Geräte abmelden" (programme H2.5) with the real Supabase client: the library's own `signOut({ scope: "others" })`
 * says "done" where nothing was done, so what counts here is what each answer of the server becomes.
 */

const URL_BASE = "https://project.supabase.example";

interface Sent {
  url: string;
  method: string;
  authorization: string | null;
}

/** A client whose session lies in a storage of its own and whose requests are answered by `answer`. */
function client(answer: (url: string) => Response | Promise<Response>, { session = true, expired = false } = {}) {
  const seconds = Math.floor(Date.now() / 1000);
  const kept = new Map<string, string>();
  if (session)
    kept.set(
      "session",
      JSON.stringify({
        access_token: "this-devices-token",
        refresh_token: "this-devices-refresh",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: expired ? seconds - 60 : seconds + 3600,
        user: { id: "u1", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" },
      }),
    );
  const sent: Sent[] = [];
  const { auth } = createClient(URL_BASE, "sb_publishable_test", {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "session",
      storage: {
        getItem: (key) => kept.get(key) ?? null,
        setItem: (key, value) => void kept.set(key, value),
        removeItem: (key) => void kept.delete(key),
      },
    },
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        sent.push({ url: request.url, method: request.method, authorization: request.headers.get("authorization") });
        return answer(request.url);
      },
    },
  });
  return { auth, sent, kept };
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const refused = (status: number, code?: string) =>
  Response.json({ code, message: "refused" }, { status, headers: { "x-supabase-api-version": "2024-01-01" } });

describe("endOtherSessions", () => {
  it("asks for every other session with this one's token, and this device stays signed in", async () => {
    const { auth, sent, kept } = client(() => new Response(null, { status: 204 }));
    expect(await endOtherSessions(auth)).toEqual({ ok: true });
    expect(sent).toEqual([{ url: `${URL_BASE}/auth/v1/logout?scope=others`, method: "POST", authorization: "Bearer this-devices-token" }]);
    expect(kept.has("session")).toBe(true);
  });

  it.each([
    ["the session was ended from another device", () => refused(403, "session_not_found")],
    ["the account is gone", () => refused(403, "user_not_found")],
    ["the token does not count any more", () => refused(401)],
    ["nothing is there", () => refused(404)],
  ])("says that this device is signed out, never that it is done: %s", async (_name, answer) => {
    expect(await endOtherSessions(client(answer).auth)).toEqual({ ok: false, error: "signedOutHere" });
  });

  it("without a session it asks nobody", async () => {
    const { auth, sent } = client(() => new Response(null, { status: 204 }), { session: false });
    expect(await endOtherSessions(auth)).toEqual({ ok: false, error: "signedOutHere" });
    expect(sent).toEqual([]);
  });

  it("a session whose renewal is refused is over; one that could not be renewed for now is not", async () => {
    // The library writes what it could not renew to the console itself.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const over = client(() => refused(400, "refresh_token_not_found"), { expired: true });
    expect(await endOtherSessions(over.auth)).toEqual({ ok: false, error: "signedOutHere" });
    // It tries a server that does not answer again for half a minute.
    vi.useFakeTimers();
    const away = client(() => refused(503), { expired: true });
    const answer = endOtherSessions(away.auth);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await answer).toEqual({ ok: false, error: "serverError" });
    expect(away.sent.length).toBeGreaterThan(1);
    expect(away.sent.every((request) => request.url.includes("/token?"))).toBe(true);
  });

  it.each([
    ["500", () => refused(500)],
    ["too many requests", () => refused(429, "over_request_rate_limit")],
    ["a page of a proxy", () => new Response("<html></html>", { status: 502 })],
    ["no connection", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("anything else is a server that did not answer, to be tried again: %s", async (_name, answer) => {
    expect(await endOtherSessions(client(answer).auth)).toEqual({ ok: false, error: "serverError" });
  });

  it("the library's own way still says that all is well where nothing was done (look here again when it does not)", async () => {
    const { auth } = client(() => refused(403, "session_not_found"));
    expect((await auth.signOut({ scope: "others" })).error).toBeNull();
  });
});

describe("signOutOthers of the stores", () => {
  afterEach(() => {
    vi.doUnmock("@/lib/supabase/browser");
    vi.resetModules();
  });

  it("real accounts: a library that does not load on a bad line is a message, not a button that stays busy", async () => {
    vi.doMock("@/lib/supabase/browser", () => ({ loadBrowserSupabase: () => Promise.reject(new Error("offline")), browserSupabase: () => ({}) }));
    const { DeferredAccountStore } = await import("./deferred-store");
    expect(await new DeferredAccountStore().signOutOthers()).toEqual({ ok: false, error: "serverError" });
  });

  it("real accounts: the loaded store asks with the browser's client", async () => {
    const { auth, sent } = client(() => new Response(null, { status: 204 }));
    vi.doMock("@/lib/supabase/browser", () => ({ loadBrowserSupabase: () => Promise.resolve(), browserSupabase: () => ({ auth, from: () => ({}), rpc: () => Promise.resolve({ data: null, error: null }) }) }));
    const { DeferredAccountStore } = await import("./deferred-store");
    expect(await new DeferredAccountStore().signOutOthers()).toEqual({ ok: true });
    expect(sent.filter((request) => request.url.includes("/logout"))).toEqual([{ url: `${URL_BASE}/auth/v1/logout?scope=others`, method: "POST", authorization: "Bearer this-devices-token" }]);
  });

  it("the demo has one device: nothing to do, and no screen offers it", async () => {
    const { LocalAccountStore } = await import("./local-store");
    expect(await new LocalAccountStore(() => null).signOutOthers()).toEqual({ ok: true });
  });
});
