import { afterEach, describe, expect, it, vi } from "vitest";

import { changeAddress, refreshPublicPage, TELL_LIMIT, tellServer } from "./refresh";

describe("telling the server the page moved", () => {
  it("posts the previous address as the signed-in account", async () => {
    const calls: { path: string; init: RequestInit }[] = [];
    const sent = await refreshPublicPage("mila", {
      token: () => Promise.resolve("token-1"),
      send: (path, init) => {
        calls.push({ path, init });
        return Promise.resolve(new Response());
      },
    });
    expect(sent).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.path).toBe("/api/account/revalidate");
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers).toMatchObject({ Authorization: "Bearer token-1" });
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ previous: "mila" });
  });

  it("does nothing in demo mode or signed out, and never throws", async () => {
    let called = false;
    const send = () => {
      called = true;
      return Promise.resolve(new Response());
    };
    expect(await refreshPublicPage("mila", { token: () => Promise.resolve(null), send })).toBe(false);
    expect(called).toBe(false);
    expect(await refreshPublicPage("mila", { token: () => Promise.resolve("t"), send: () => Promise.reject(new Error("offline")) })).toBe(false);
  });
});

describe("one word to the server", () => {
  const post = (answer: () => Promise<Response>) => {
    const calls: { path: string; init: RequestInit }[] = [];
    return { calls, send: (path: string, init: RequestInit) => (calls.push({ path, init }), answer()) };
  };
  afterEach(() => vi.useRealTimers());

  it("has left when the call returns, and outlives the page", () => {
    const { calls, send } = post(() => new Promise(() => undefined));
    void tellServer("token-1", { late: true }, send);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init).toMatchObject({ method: "POST", keepalive: true, headers: { Authorization: "Bearer token-1" }, body: '{"late":true}' });
  });

  it("is heard only when the server says so; past its limit it names the time to wait", async () => {
    const answer = (status: number, headers: Record<string, string> = {}) => tellServer("t", {}, post(() => Promise.resolve(new Response("{}", { status, headers }))).send);
    expect(await answer(200)).toEqual({ ok: true });
    expect(await answer(429, { "Retry-After": "12" })).toEqual({ ok: false, again: 12_000 });
    for (const status of [401, 429, 500, 503]) expect(await answer(status)).toEqual({ ok: false });
    expect(await tellServer("t", {}, () => Promise.reject(new Error("offline")))).toEqual({ ok: false });
  });

  it("is given up when nobody answers", async () => {
    vi.useFakeTimers();
    const heard = tellServer("t", {}, (_path, init) => new Promise((_answer, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted")))));
    await vi.advanceTimersByTimeAsync(TELL_LIMIT);
    expect(await heard).toEqual({ ok: false });
  });
});

describe("changing the page's address (Settings and the welcome flow)", () => {
  it("tells the server the previous address once the change worked", async () => {
    const refreshed: string[] = [];
    const refresh = (previous: string) => {
      refreshed.push(previous);
      return Promise.resolve(true);
    };
    const result = await changeAddress("mila-berg", "mila", () => Promise.resolve({ ok: true }), refresh);
    expect(result).toEqual({ ok: true });
    expect(refreshed).toEqual(["mila"]);
  });

  it("tells nothing when the change was refused, or nothing changed", async () => {
    const refreshed: string[] = [];
    const refresh = (previous: string) => {
      refreshed.push(previous);
      return Promise.resolve(true);
    };
    expect(await changeAddress("taken", "mila", () => Promise.resolve({ ok: false, error: "usernameTaken" }), refresh)).toEqual({ ok: false, error: "usernameTaken" });
    await changeAddress("mila", "mila", () => Promise.resolve({ ok: true }), refresh);
    await changeAddress("mila", "", () => Promise.resolve({ ok: true }), refresh);
    expect(refreshed).toEqual([]);
  });
});
