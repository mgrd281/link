import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Logging out with the real Supabase client and its cookies, on a line that does not answer: the session is gone from this
 * browser within seconds, and the other tabs hear of it as they always do.
 */

const URL_BASE = "https://project.supabase.example";
const KEY = "sb-project-auth-token";
vi.mock("@/lib/supabase/config", () => ({ SUPABASE_URL: URL_BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", supabaseEnabled: true }));
// One client for the whole page is right in a browser; here every test is a page of its own.
vi.mock("@supabase/ssr", async (importOriginal) => {
  const real = await importOriginal<{ createBrowserClient: (url: string, key: string, options: object) => unknown }>();
  return { createBrowserClient: (url: string, key: string, options: object) => real.createBrowserClient(url, key, { ...options, isSingleton: false }) };
});
vi.mock("@/features/app/media-upload", () => ({ mediaDepsFor: () => ({}), uploadDataUrl: () => Promise.reject(new Error("no uploads in this test")) }));

/** The browser's cookies, as `document.cookie` reads and writes them. */
const jar = new Map<string, string>();
const cookies = {
  get cookie() {
    return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  },
  set cookie(line: string) {
    const [pair = "", ...attributes] = line.split(";").map((part) => part.trim());
    const at = pair.indexOf("=");
    if (attributes.some((one) => /^max-age=0$/i.test(one))) jar.delete(pair.slice(0, at));
    else jar.set(pair.slice(0, at), pair.slice(at + 1));
  },
};

const seconds = () => Math.floor(Date.now() / 1000);
function session({ expired = false, who = "u1" } = {}) {
  const token = [{ alg: "none" }, { sub: who, exp: seconds() + (expired ? -60 : 3600) }].map((part) => btoa(JSON.stringify(part)).replaceAll("=", "")).join(".");
  return {
    access_token: `${token}.c2ln`,
    refresh_token: `the-refresh-of-${who}`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: seconds() + (expired ? -60 : 3600),
    user: { id: who, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z", email: "mira@example.com" },
  };
}
/** Puts a session where the library keeps it; a long one lies in two parts. */
function signIn(options: { expired?: boolean; parts?: number } = {}) {
  const value = `base64-${btoa(JSON.stringify(session(options))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`;
  if (options.parts !== 2) jar.set(KEY, value);
  else {
    jar.set(`${KEY}.0`, value.slice(0, 200));
    jar.set(`${KEY}.1`, value.slice(200));
  }
}

const sent: string[] = [];
let answer: (url: string) => Promise<Response>;
const never = () => new Promise<Response>(() => undefined);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  jar.clear();
  jar.set("NEXT_LOCALE", "de");
  jar.set("sb-other-auth-token", "another project's");
  sent.length = 0;
  answer = never;
  const listeners = () => undefined;
  vi.stubGlobal("window", { setTimeout, clearTimeout, setInterval, clearInterval, addEventListener: listeners, removeEventListener: listeners, location: new URL("https://linkyo.test/de/app/settings"), document: cookies });
  vi.stubGlobal("document", Object.assign(cookies, { visibilityState: "visible", hasFocus: () => true, addEventListener: listeners, removeEventListener: listeners }));
  vi.stubGlobal("fetch", (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    sent.push(url.pathname);
    return answer(url.pathname);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function opened() {
  const { createBrowserSupabase } = await import("@/lib/supabase/browser-client");
  const { SupabaseAccountStore } = await import("./supabase-store");
  const client = createBrowserSupabase();
  const store = new SupabaseAccountStore(() => client, () => Promise.resolve({ device: { type: "desktop", os: "", browser: "" }, deviceId: "dev_000000000000" }));
  store.subscribe(() => undefined);
  await vi.advanceTimersByTimeAsync(10);
  /** Somebody else signs in on the login page, in this very document. */
  const nextSignsIn = async () => {
    const { access_token, refresh_token } = session({ who: "u2" });
    const taken = client.auth.setSession({ access_token, refresh_token });
    await vi.advanceTimersByTimeAsync(50);
    expect((await taken).error).toBeNull();
    expect(ours()).toEqual([KEY]);
  };
  return { store, nextSignsIn };
}
const ours = () => [...jar.keys()].filter((name) => name.startsWith(KEY));
/** Another tab of this browser: what it hears about the session. */
function otherTab() {
  const heard: string[] = [];
  const channel = new BroadcastChannel(KEY);
  channel.onmessage = ({ data }: MessageEvent<{ event: string }>) => void heard.push(data.event);
  return { heard, close: () => channel.close() };
}

describe("logging out on a line that does not answer", () => {
  it("a session that still counts is gone from this browser at once, and the request to end it is on its way", async () => {
    signIn();
    const { store } = await opened();
    const tab = otherTab();
    store.logOut();
    await vi.advanceTimersByTimeAsync(50);
    expect(ours()).toEqual([]);
    expect(store.getSnapshot()).toEqual({ status: "signedOut" });
    expect(sent.at(-1)).toBe("/auth/v1/logout");
    // Nothing is left to take out by hand once the seconds for it are over: the other tabs hear of it once.
    await vi.advanceTimersByTimeAsync(10_000);
    vi.useRealTimers();
    await vi.waitFor(() => expect(tab.heard).toEqual(["SIGNED_OUT"]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(tab.heard).toEqual(["SIGNED_OUT"]);
    tab.close();
  });

  it.each([1, 2])("one whose renewal never answers too, a few seconds later (in %i cookies)", async (parts) => {
    signIn({ parts });
    const { store } = await opened();
    // The access token runs out while the tab is open (an hour), or nearly so: the library renews it before it signs out.
    jar.clear();
    jar.set("NEXT_LOCALE", "de");
    jar.set("sb-other-auth-token", "another project's");
    signIn({ expired: true, parts });
    jar.set(`${KEY}-code-verifier`, "half a sign-in");
    const tab = otherTab();
    store.logOut();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent.at(-1)).toBe("/auth/v1/token");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(ours()).toEqual([]);
    expect(store.getSnapshot()).toEqual({ status: "signedOut" });
    // Nothing else of this browser's is touched.
    expect([...jar.keys()]).toEqual(["NEXT_LOCALE", "sb-other-auth-token"]);
    vi.useRealTimers();
    await vi.waitFor(() => expect(tab.heard).toEqual(["SIGNED_OUT"]));
    tab.close();
  });

  it("the renewal answers after all: the session it brings is not kept", async () => {
    signIn();
    const { store } = await opened();
    signIn({ expired: true });
    let renew: (response: Response) => void = () => undefined;
    answer = (path) => (path === "/auth/v1/token" ? new Promise((resolve) => (renew = resolve)) : never());
    store.logOut();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(ours()).toEqual([]);
    renew(Response.json(session()));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ours()).toEqual([]);
    expect(store.getSnapshot()).toEqual({ status: "signedOut" });
  });

  /** What the server still answers while the line of the first person hangs. */
  const forTheNext = (path: string) => (path === "/auth/v1/user" ? Promise.resolve(Response.json(session({ who: "u2" }).user)) : never());

  it("the request that ends the session hangs, and somebody else signs in here meanwhile: their session stays", async () => {
    signIn();
    const { store, nextSignsIn } = await opened();
    answer = forTheNext;
    store.logOut();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ours()).toEqual([]);
    await nextSignsIn();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(ours()).toEqual([KEY]);
  });

  it.each([
    ["fails", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["is answered", () => Promise.resolve(Response.json(session()))],
  ])("somebody else signs in here before the first one's renewal %s: their session stays, here and on the server", async (_how, end) => {
    signIn();
    const { store, nextSignsIn } = await opened();
    signIn({ expired: true });
    let settle: (response: Promise<Response>) => void = () => undefined;
    const renewal = new Promise<Response>((resolve) => (settle = resolve));
    let renewals = 0;
    answer = (path) => {
      if (path !== "/auth/v1/token") return forTheNext(path);
      renewals += 1;
      return renewals === 1 ? renewal : end();
    };
    store.logOut();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(ours()).toEqual([]);
    await nextSignsIn();
    sent.length = 0;
    settle(end());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ours()).toEqual([KEY]);
    expect(sent).not.toContain("/auth/v1/logout");
  });
});
