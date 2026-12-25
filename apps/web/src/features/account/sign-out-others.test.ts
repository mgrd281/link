import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { endOtherSessions, type SignedOutOthers } from "./sign-out-others";
import { SupabaseAccountStore } from "./supabase-store";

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
    expect(await endOtherSessions(auth)).toEqual({ ok: false, error: "sessionGone" });
    expect(sent).toEqual([]);
  });

  it("a session whose renewal is refused is gone, and the library has forgotten it: another answer, because nothing can be saved any more", async () => {
    // The library writes what it could not renew to the console itself.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const over = client(() => refused(400, "refresh_token_not_found"), { expired: true });
    expect(await endOtherSessions(over.auth)).toEqual({ ok: false, error: "sessionGone" });
    expect(over.kept.has("session")).toBe(false);
  });

  it.each([
    ["500", () => refused(500)],
    ["too many requests", () => refused(429, "over_request_rate_limit")],
    ["a page of a proxy", () => new Response("<html></html>", { status: 502 })],
    ["no connection", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("anything else is a server that did not answer, to be tried again: %s", async (_name, answer) => {
    expect(await endOtherSessions(client(answer).auth)).toEqual({ ok: false, error: "serverError" });
  });

  describe("the button is busy for eight seconds at most", () => {
    /** What `endOtherSessions` has answered after so many milliseconds; undefined: nothing yet. */
    const after = async (auth: SupabaseClient["auth"], ...times: number[]) => {
      let said: SignedOutOthers | undefined;
      void endOtherSessions(auth).then((answer) => (said = answer));
      const seen: (SignedOutOthers | undefined)[] = [];
      for (const ms of times) {
        await vi.advanceTimersByTimeAsync(ms);
        seen.push(said);
      }
      return seen;
    };
    const late = { ok: false, error: "serverError" };
    /** A server that is back: it renews the session and ends the others. */
    const renewing = (url: string) =>
      url.includes("/token?")
        ? Response.json({ access_token: "renewed", refresh_token: "next", token_type: "bearer", expires_in: 3600, user: { id: "u1", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" } })
        : new Response(null, { status: 204 });
    beforeEach(() => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.useFakeTimers();
    });

    it("a server that takes the request and never answers", async () => {
      const { auth, sent } = client(() => new Promise<Response>(() => undefined));
      expect(await after(auth, 7_900, 100)).toEqual([undefined, late]);
      expect(sent.map((request) => request.url)).toEqual([`${URL_BASE}/auth/v1/logout?scope=others`]);
    });

    it("no connection and a token that has run out: the library goes on trying for half a minute, the button does not", async () => {
      let online = false;
      const { auth, sent } = client((url) => (online ? renewing(url) : Promise.reject(new TypeError("Failed to fetch"))), { expired: true });
      expect(await after(auth, 7_900, 100)).toEqual([undefined, late]);
      expect(sent.length).toBeGreaterThan(1);
      expect(sent.every((request) => request.url.includes("/token?"))).toBe(true);
      // The connection comes back while it still tries: the next press works.
      online = true;
      expect(await after(auth, 8_000)).toEqual([{ ok: true }]);
      expect(sent.at(-1)).toMatchObject({ url: `${URL_BASE}/auth/v1/logout?scope=others`, authorization: "Bearer renewed" });
    });

    it("after that half minute the library asks nobody for another one: a press asks all the same, and works once the line is back", async () => {
      let online = false;
      const { auth, sent } = client((url) => (online ? renewing(url) : Promise.reject(new TypeError("Failed to fetch"))), { expired: true });
      expect(await after(auth, 30_000)).toEqual([late]);
      online = true;
      const asked = sent.length;
      // Look here again when this one asks by itself: then `ask` need not make the library forget.
      expect((await auth.getSession()).error?.name).toBe("AuthRetryableFetchError");
      expect(sent).toHaveLength(asked);
      expect(await after(auth, 0)).toEqual([{ ok: true }]);
    });

    it("an answer that comes in time is the answer, and nothing is left running", async () => {
      const { auth } = client(() => new Promise<Response>((resolve) => setTimeout(() => resolve(new Response(null, { status: 204 })), 7_000)));
      expect(await after(auth, 6_900, 100)).toEqual([undefined, { ok: true }]);
      expect(vi.getTimerCount()).toBe(0);
    });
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

  it("real accounts: a question holds the end of the session in the loaded store, and in none before it is there", async () => {
    const { auth } = client(() => new Response(null, { status: 204 }));
    vi.doMock("@/lib/supabase/browser", () => ({ loadBrowserSupabase: () => Promise.resolve(), browserSupabase: () => ({ auth, from: () => ({}), rpc: () => Promise.resolve({ data: null, error: null }) }) }));
    const { DeferredAccountStore } = await import("./deferred-store");
    const stay = vi.spyOn((await import("./supabase-store")).SupabaseAccountStore.prototype, "stay");
    const store = new DeferredAccountStore();
    store.stay()();
    expect(stay).not.toHaveBeenCalled();
    await store.signOutOthers();
    store.stay()();
    expect(stay).toHaveBeenCalledOnce();
  });

  it("the demo has one device: nothing to do, and no screen offers it", async () => {
    const { LocalAccountStore } = await import("./local-store");
    expect(await new LocalAccountStore(() => null).signOutOthers()).toEqual({ ok: true });
  });
});

describe("the account store: a screen that has something to say is not closed before it said it", () => {
  /** A database that never answers: this is about the session alone. */
  const silent: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === "then" ? () => undefined : silent), apply: () => silent });
  /** The store on a page with a session that runs out right after it opened. */
  async function opened(answer: (url: string) => Response | Promise<Response>) {
    const { auth, kept } = client(answer);
    const store = new SupabaseAccountStore(() => ({ auth, from: silent, rpc: silent }) as never, () => Promise.resolve({ device: { type: "desktop", os: "", browser: "" }, deviceId: "dev_000000000000" }));
    store.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    kept.set("session", JSON.stringify({ ...(JSON.parse(kept.get("session") ?? "{}") as object), expires_at: Math.floor(Date.now() / 1000) - 60 }));
    return { auth, kept, store, status: () => store.getSnapshot().status };
  }
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout: (handler: () => void, delay: number) => setTimeout(handler, delay), clearTimeout: (timer: number) => clearTimeout(timer), addEventListener: () => undefined, location: { origin: "http://localhost" } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a renewal that is refused closes the dashboard at once, as ever, when nobody asked", async () => {
    const { auth, status } = await opened(() => refused(400, "refresh_token_not_found"));
    await auth.getSession();
    await vi.advanceTimersByTimeAsync(0);
    expect(status()).toBe("signedOut");
  });

  it("refused while the button was asking: the screen stays for its dialog, and `logOut` closes it", async () => {
    const { store, status } = await opened(() => refused(400, "refresh_token_not_found"));
    const said = store.signOutOthers();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await said).toEqual({ ok: false, error: "sessionGone" });
    expect(status()).not.toBe("signedOut");
    store.logOut();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(status()).toBe("signedOut");
  });

  it("refused to something else while the question stands (a read in the background): the screen stays, and the answer says so", async () => {
    const { auth, store, status } = await opened(() => refused(400, "refresh_token_not_found"));
    const over = store.stay();
    await auth.getSession();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(status()).not.toBe("signedOut");
    expect(await store.signOutOthers()).toEqual({ ok: false, error: "sessionGone" });
    // The question is over, its answer stands on the screen now: only `logOut` closes that.
    over();
    expect(status()).not.toBe("signedOut");
    store.logOut();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(status()).toBe("signedOut");
  });

  it("the question closed without an answer: the dashboard closes then, and as ever from then on", async () => {
    const { auth, store, status } = await opened(() => refused(400, "refresh_token_not_found"));
    // Asked and left before anything was found: nothing happens by that.
    store.stay()();
    expect(status()).not.toBe("signedOut");
    const over = store.stay();
    await auth.getSession();
    await vi.advanceTimersByTimeAsync(0);
    expect(status()).not.toBe("signedOut");
    over();
    expect(status()).toBe("signedOut");
  });

  it("refused only after the button gave up waiting: the dashboard closes, as ever", async () => {
    let answers: (response: Response) => void = () => undefined;
    const { store, status } = await opened(() => new Promise<Response>((resolve) => (answers = resolve)));
    const said = store.signOutOthers();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await said).toEqual({ ok: false, error: "serverError" });
    expect(status()).not.toBe("signedOut");
    answers(refused(400, "refresh_token_not_found"));
    await vi.advanceTimersByTimeAsync(0);
    expect(status()).toBe("signedOut");
  });

  it("logged out while the button was asking (another tab): the dashboard closes once the answer is there", async () => {
    let answers: (response: Response) => void = () => undefined;
    const { auth, kept, store, status } = await opened((url) => (url.includes("scope=others") ? new Promise<Response>((resolve) => (answers = resolve)) : new Response(null, { status: 204 })));
    kept.set("session", JSON.stringify({ ...(JSON.parse(kept.get("session") ?? "{}") as object), expires_at: Math.floor(Date.now() / 1000) + 3600 }));
    const said = store.signOutOthers();
    await vi.advanceTimersByTimeAsync(0);
    await auth.signOut({ scope: "local" });
    await vi.advanceTimersByTimeAsync(0);
    expect(status()).not.toBe("signedOut");
    answers(new Response(null, { status: 204 }));
    expect(await said).toEqual({ ok: true });
    expect(status()).toBe("signedOut");
  });

  it("signed in again meanwhile, the next end of a session closes the dashboard as ever", async () => {
    const { auth, store, status } = await opened((url) =>
      url.includes("/verify") ? Response.json({ access_token: "new", refresh_token: "next", token_type: "bearer", expires_in: 3600, user: { id: "u2", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" } }) : refused(400, "refresh_token_not_found"),
    );
    void store.signOutOthers();
    await vi.advanceTimersByTimeAsync(0);
    await auth.verifyOtp({ email: "mira@example.com", token: "123456", type: "email" });
    await vi.advanceTimersByTimeAsync(0);
    await auth.signOut({ scope: "local" });
    await vi.advanceTimersByTimeAsync(0);
    expect(status()).toBe("signedOut");
  });
});
