import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as AuthRequests from "./auth-requests";
import type { AccountSnapshot, PublishResult, Result } from "./types";

/** The real store and Supabase's client, as stand-ins: what the deferred store loads and hands calls to. */
const loads = vi.hoisted(() => ({ client: 0, failNext: false }));
/** What our server and the database were asked without the library, and what they answer. */
const asks = vi.hoisted((): { calls: unknown[][]; code: Result } => ({ calls: [], code: { ok: true, pending: "code" } }));
vi.mock("./auth-requests", async (importOriginal) => ({
  ...(await importOriginal<typeof AuthRequests>()),
  postAuth: (path: string, body: object) => {
    asks.calls.push([path, body]);
    return Promise.resolve(asks.code);
  },
  askInviter: (code: string) => {
    asks.calls.push(["inviter", code]);
    return Promise.resolve({ name: "Ana Lund" });
  },
}));
vi.mock("./username-check", () => ({
  checkUsername: (name: string) => {
    asks.calls.push(["username", name]);
    return Promise.resolve("usernameTaken");
  },
}));

/** What the real store's publishing methods were asked (ADR 0098). */
const publishing = vi.hoisted(() => ({ calls: [] as unknown[][] }));
/** What the real store was told about leaving, and whether everything was stored in time. */
const leaving = vi.hoisted(() => ({ calls: [] as unknown[][], stored: false }));
const realStore = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let snapshot: { status: string } = { status: "signedOut" };
  return {
    listeners,
    set(next: { status: string }) {
      snapshot = next;
      for (const listener of listeners) listener();
    },
    get: () => snapshot,
  };
});

vi.mock("@/lib/supabase/browser", () => ({
  loadBrowserSupabase: () => {
    loads.client += 1;
    if (loads.failNext) {
      loads.failNext = false;
      return Promise.reject(new Error("offline"));
    }
    return Promise.resolve({});
  },
  browserSupabase: () => ({}),
}));

vi.mock("./supabase-store", () => ({
  SupabaseAccountStore: class {
    readonly demo = false;
    subscribe = (listener: () => void) => {
      realStore.listeners.add(listener);
      return () => realStore.listeners.delete(listener);
    };
    getSnapshot = () => realStore.get();
    requestCode = (): Promise<Result> => Promise.resolve({ ok: false, error: "tooManyAttempts" });
    verifyCode = (input: { code: string }): Promise<Result> => Promise.resolve(input.code === "482913" ? { ok: true } : { ok: false, error: "invalidCode" });
    signInWithPassword = (input: { password: string }): Promise<Result> => Promise.resolve(input.password === "right" ? { ok: true } : { ok: false, error: "wrongPassword" });
    updateSite = (): Result => ({ ok: true });
    flush = () => Promise.resolve({ updatedAt: "2026-11-26T10:00:00.000001+00:00" });
    reload = () => {
      realStore.set({ status: "reloaded" });
      return Promise.resolve();
    };
    storedInTime = (): Promise<boolean> => {
      leaving.calls.push(["storedInTime"]);
      return Promise.resolve(leaving.stored);
    };
    logOut = (options?: { giveUp?: boolean }): void => {
      leaving.calls.push(["logOut", options]);
    };
    refreshPublic = (): Promise<void> => {
      publishing.calls.push(["refreshPublic"]);
      return Promise.resolve();
    };
    setManualPublishing = (on: boolean): Promise<PublishResult> => {
      publishing.calls.push(["setManualPublishing", on]);
      return Promise.resolve(on ? { ok: true, publishedAt: "2026-12-02T10:00:00.000001+00:00" } : { ok: false, error: "stale" });
    };
    publish = (): Promise<PublishResult> => {
      publishing.calls.push(["publish"]);
      return Promise.resolve({ ok: false, error: "notManual" });
    };
    refreshRelease = (options?: { force?: boolean }): Promise<void> => {
      publishing.calls.push(["refreshRelease", options]);
      return Promise.resolve();
    };
  },
}));

const { DeferredAccountStore } = await import("./deferred-store");

const SESSION = "theme=dark; sb-project-auth-token.0=base64-abc";
/** A browser with these cookies: `show` is what it says when the page is shown again (a tab, Back, the app). */
function browser(cookie = "") {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { cookie });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  return { doc, show: { focus: () => win.dispatchEvent(new Event("focus")), pageshow: () => win.dispatchEvent(new Event("pageshow")), visibilitychange: () => doc.dispatchEvent(new Event("visibilitychange")) } };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const newcomer = { email: "mila@example.com", locale: "de" } as const;

describe("the real-account store, loaded when first asked for (ADR 0008)", () => {
  beforeEach(() => {
    loads.client = 0;
    loads.failNext = false;
    realStore.listeners.clear();
    realStore.set({ status: "signedOut" });
    asks.calls = [];
    asks.code = { ok: true, pending: "code" };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is loading until the real store is here, and on the server always", () => {
    const store = new DeferredAccountStore();
    expect(store.demo).toBe(false);
    expect(store.getSnapshot()).toEqual({ status: "loading" });
    expect(store.getServerSnapshot()).toEqual({ status: "loading" });
    expect(loads.client).toBe(0);
    // Before the real store is here no account can change its page.
    expect(store.updateSite((site) => site)).toEqual({ ok: false, error: "notFound" });
  });

  it("loads the store and the client on the first call, hands calls on and passes its changes on", async () => {
    const store = new DeferredAccountStore();
    const seen: AccountSnapshot[] = [];
    store.subscribe(() => seen.push(store.getSnapshot()));
    expect(await store.verifyCode({ ...newcomer, code: "482913" })).toEqual({ ok: true });
    expect(loads.client).toBe(1);
    expect(store.getSnapshot()).toEqual({ status: "signedOut" });
    expect(store.updateSite((site) => site)).toEqual({ ok: true });
    realStore.set({ status: "loading" });
    expect(seen.at(-1)).toEqual({ status: "loading" });
    // Loaded once: later calls reuse it, a new code included.
    expect(await store.requestCode(newcomer)).toEqual({ ok: false, error: "tooManyAttempts" });
    expect(asks.calls).toEqual([]);
    expect(loads.client).toBe(1);
  });

  it("with a session cookie it is loading and loads at once", async () => {
    browser(SESSION);
    const store = new DeferredAccountStore();
    store.subscribe(() => undefined);
    expect(store.getSnapshot()).toEqual({ status: "loading" });
    expect(loads.client).toBe(1);
    realStore.set({ status: "signedIn" });
    await settle();
    expect(store.getSnapshot()).toEqual({ status: "signedIn" });
  });

  it("hands the iPhone app's flush and reload to the real store", async () => {
    const store = new DeferredAccountStore();
    expect(await store.flush()).toEqual({ updatedAt: "2026-11-26T10:00:00.000001+00:00" });
    await store.reload();
    expect(store.getSnapshot()).toEqual({ status: "reloaded" });
  });

  it("refreshPublic loads nothing (nothing waits before the real store is here), and is handed on once it is", async () => {
    publishing.calls = [];
    const store = new DeferredAccountStore();
    await store.refreshPublic();
    expect([loads.client, publishing.calls]).toEqual([0, []]);
    await store.flush();
    await store.refreshPublic();
    expect(publishing.calls).toEqual([["refreshPublic"]]);
  });

  it("before the real store is here nothing waits; then it is asked, and told what to give up", async () => {
    leaving.calls = [];
    const store = new DeferredAccountStore();
    expect(await store.storedInTime()).toBe(true);
    expect([loads.client, leaving.calls]).toEqual([0, []]);
    await store.flush();
    expect(await store.storedInTime()).toBe(false);
    store.logOut({ giveUp: true });
    store.logOut();
    await settle();
    expect(leaving.calls).toEqual([["storedInTime"], ["logOut", { giveUp: true }], ["logOut", undefined]]);
  });

  it("hands manual publishing's three methods to the real store, with their arguments and answers (ADR 0098)", async () => {
    publishing.calls = [];
    const store = new DeferredAccountStore();
    expect(await store.setManualPublishing(true)).toEqual({ ok: true, publishedAt: "2026-12-02T10:00:00.000001+00:00" });
    expect(await store.setManualPublishing(false)).toEqual({ ok: false, error: "stale" });
    expect(await store.publish()).toEqual({ ok: false, error: "notManual" });
    await store.refreshRelease({ force: true });
    await store.refreshRelease();
    expect(publishing.calls).toEqual([["setManualPublishing", true], ["setManualPublishing", false], ["publish"], ["refreshRelease", { force: true }], ["refreshRelease", undefined]]);
    expect(loads.client).toBe(1);
  });

  it("a failed load (offline) is tried again: by the next caller, and when the page is shown again", async () => {
    const page = browser(SESSION);
    const store = new DeferredAccountStore();
    loads.failNext = true;
    store.subscribe(() => undefined);
    await settle();
    expect(store.getSnapshot()).toEqual({ status: "loading" });
    loads.failNext = true;
    await expect(store.flush()).rejects.toThrow("offline");
    page.show.focus();
    await settle();
    expect(loads.client).toBe(3);
    expect(store.getSnapshot()).toEqual({ status: "signedOut" });
  });
});

describe("who holds no session (ADR 0137)", () => {
  beforeEach(() => {
    loads.client = 0;
    loads.failNext = false;
    realStore.listeners.clear();
    realStore.set({ status: "signedOut" });
    asks.calls = [];
    asks.code = { ok: true, pending: "code" };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is signed out at once, and nothing is loaded to find that out", async () => {
    const page = browser("theme=dark; sb-project-auth-token-code-verifier=x");
    const store = new DeferredAccountStore();
    const heard = vi.fn();
    store.subscribe(heard);
    // The server and the first drawing in the browser agree; the answer comes with the subscription.
    expect(store.getServerSnapshot()).toEqual({ status: "loading" });
    expect(store.getSnapshot()).toEqual({ status: "signedOut" });
    expect(store.getSnapshot()).toBe(store.getSnapshot());
    expect(heard).toHaveBeenCalledTimes(1);
    // Showing the page again changes nothing while there is still no cookie.
    page.show.focus();
    page.show.pageshow();
    page.show.visibilitychange();
    await settle();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(loads.client).toBe(0);
  });

  for (const event of ["focus", "pageshow", "visibilitychange"] as const) {
    it(`sees a sign-in made elsewhere when the page is shown again (${event})`, async () => {
      const page = browser();
      const store = new DeferredAccountStore();
      const seen: AccountSnapshot[] = [];
      store.subscribe(() => seen.push(store.getSnapshot()));
      expect(store.getSnapshot()).toEqual({ status: "signedOut" });
      realStore.set({ status: "signedIn" });
      page.doc.cookie = SESSION;
      page.show[event]();
      expect(store.getSnapshot()).toEqual({ status: "loading" });
      await settle();
      expect(seen.at(-1)).toEqual({ status: "signedIn" });
      // From here on the real store follows the session itself.
      page.show.focus();
      await settle();
      expect(loads.client).toBe(1);
    });
  }

  it("sees one when a screen mounts again as well: the cookie is read for every subscriber", async () => {
    const page = browser();
    const store = new DeferredAccountStore();
    store.subscribe(() => undefined)();
    page.doc.cookie = SESSION;
    store.subscribe(() => undefined);
    expect(store.getSnapshot()).toEqual({ status: "loading" });
    await settle();
    expect(loads.client).toBe(1);
  });

  it("asks for a code without the library, which then comes for the next step", async () => {
    browser();
    const store = new DeferredAccountStore();
    store.subscribe(() => undefined);
    const signUp = { username: "mila", invite: "inv", ref: "abcdefgh" };
    // `held` goes back to the form, which needs it when the e-mail address was mistyped.
    asks.code = { ok: true, pending: "code", held: "word" };
    expect(await store.requestCode({ ...newcomer, signUp })).toEqual({ ok: true, pending: "code", held: "word" });
    expect(asks.calls).toEqual([["/api/auth/code", { ...newcomer, signUp: { ...signUp, start: undefined } }]]);
    expect(loads.client).toBe(1);
    await settle();
    // Asking for the code said nothing about a session: still signed out.
    expect(store.getSnapshot()).toEqual({ status: "signedOut" });
  });

  it("a refused request for a code is passed on as it is, and loads nothing", async () => {
    browser();
    const store = new DeferredAccountStore();
    asks.code = { ok: false, error: "usernameTaken" };
    expect(await store.requestCode(newcomer)).toEqual({ ok: false, error: "usernameTaken" });
    expect(loads.client).toBe(0);
  });

  it("checks an address and names the inviter without the library", async () => {
    browser();
    const store = new DeferredAccountStore();
    expect(await store.usernameStatus("mila")).toBe("usernameTaken");
    expect(await store.referralInviter("abcdefgh")).toEqual({ name: "Ana Lund" });
    expect(asks.calls).toEqual([
      ["username", "mila"],
      ["inviter", "abcdefgh"],
    ]);
    expect(loads.client).toBe(0);
  });

  it("a sign-in whose code cannot load says so, and works at the next try", async () => {
    browser();
    const store = new DeferredAccountStore();
    loads.failNext = true;
    expect(await store.verifyCode({ ...newcomer, code: "482913" })).toEqual({ ok: false, error: "serverError" });
    expect(await store.verifyCode({ ...newcomer, code: "000000" })).toEqual({ ok: false, error: "invalidCode" });
    expect(await store.verifyCode({ ...newcomer, code: "482913" })).toEqual({ ok: true });

    const team = new DeferredAccountStore();
    loads.failNext = true;
    expect(await team.signInWithPassword({ email: "team@example.com", password: "right" })).toEqual({ ok: false, error: "serverError" });
    expect(await team.signInWithPassword({ email: "team@example.com", password: "wrong" })).toEqual({ ok: false, error: "wrongPassword" });
    expect(await team.signInWithPassword({ email: "team@example.com", password: "right" })).toEqual({ ok: true });
  });

  it("warming up ahead of a step never throws, and is one load with the step itself", async () => {
    browser();
    const store = new DeferredAccountStore();
    loads.failNext = true;
    store.warm();
    await settle();
    store.warm();
    await store.verifyCode({ ...newcomer, code: "482913" });
    expect(loads.client).toBe(2);
  });
});
