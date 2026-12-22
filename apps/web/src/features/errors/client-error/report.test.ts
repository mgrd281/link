import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";

/**
 * What the browser sends when a screen of the dashboard or the team area fails (ADR 0128, H3.1): a kind, a name, a
 * scrubbed message, places in our own files, the route's pattern and the language. Never the address, never a cookie.
 */

const state = vi.hoisted(() => ({ flag: true, accounts: true }));
vi.mock("@/lib/flags", async (original) => ({
  ...(await original<typeof Flags>()),
  get errorReportsEnabled() {
    return state.flag;
  },
}));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.accounts;
  },
}));

const { buildReport } = await import("./report");

const ADDRESS = "/en/app/orders/3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const STACK = [
  "TypeError: Broken for mila@example.com",
  "    at t (https://linkyo.app/_next/static/chunks/0a1b2c.js:1:2345)",
  "    at HTMLElement.<anonymous> (https://linkyo.app/_next/static/chunks/zz~9.js?dpl=abc:12:7)",
  "    at n (chrome-extension://abcdefgh/content.js:3:4)",
].join("\n");
/** An error as a browser hands it over, with the stack the test wants. */
const fail = (message: string, more: { name?: string; stack?: string; digest?: string } = {}) => Object.assign(new TypeError(message), { stack: STACK, ...more });

describe("buildReport", () => {
  it("says what failed and where in our files, by the route's pattern, in the address's language", () => {
    expect(buildReport("screen", fail("Broken for mila@example.com and \"Mila Sommer\"", { digest: "1234567" }), ADDRESS)).toEqual({
      k: "screen",
      n: "TypeError",
      m: "Broken for <email> and <text>",
      s: "0a1b2c.js:1:2345\nzz~9.js:12:7",
      p: "/app/orders/:id",
      l: "en",
      d: "1234567",
    });
  });

  it.each(["screen", "page", "root", "error", "promise"] as const)("keeps the kind %s", (kind) => {
    expect(buildReport(kind, fail("x is not a function"), "/admin/team")).toMatchObject({ k: kind, p: "/admin/team", l: "de" });
  });

  it("calls a file of ours that did not load a chunk, whoever noticed it", () => {
    for (const error of [
      fail("whatever", { name: "ChunkLoadError" }),
      fail("Failed to load chunk /_next/static/chunks/x.js from module 1"),
      fail("Loading CSS chunk 12 failed"),
      fail("Failed to fetch dynamically imported module: https://linkyo.app/_next/static/chunks/x.js"),
      fail("error loading dynamically imported module"),
      fail("Importing a module script failed."),
    ]) {
      expect(buildReport("promise", error, "/app")?.k, error.message).toBe("chunk");
    }
  });

  it("takes a text, or a thing with a message, for an error, under the name Error", () => {
    expect(buildReport("promise", "saveFailed", "/app")).toEqual({ k: "promise", n: "Error", m: "saveFailed", s: "", p: "/app", l: "de" });
    expect(buildReport("promise", { message: "saveFailed", name: "mila sommer", digest: "not one!" }, "/app")).toEqual({ k: "promise", n: "Error", m: "saveFailed", s: "", p: "/app", l: "de" });
    // A failure without words still says where it was, or which answer of the server it belongs to.
    expect(buildReport("screen", fail(""), "/app")).toMatchObject({ m: "", s: "0a1b2c.js:1:2345\nzz~9.js:12:7" });
    expect(buildReport("screen", { digest: "1234567" }, "/app")).toMatchObject({ m: "", s: "", d: "1234567" });
  });

  it.each([
    ["a request the app cancelled", fail("signal is aborted without reason", { name: "AbortError" })],
    ["Next's own not-found", fail("NEXT_HTTP_ERROR_FALLBACK;404", { digest: "NEXT_HTTP_ERROR_FALLBACK;404" })],
    ["Next's own redirect", fail("NEXT_REDIRECT", { digest: "NEXT_REDIRECT;replace;/de/app;307;" })],
    ["the browser's note about ResizeObserver", "ResizeObserver loop completed with undelivered notifications."],
    ["a script of another origin", "Script error."],
    ["nothing", null],
    ["nothing", undefined],
    ["an empty thing", {}],
    ["a number", 42],
    ["an extension's failure", fail("x is not a function", { stack: "at n (chrome-extension://abcdefgh/content.js:3:4)" })],
    ["an extension's failure in Safari", fail("x is not a function", { stack: "n@safari-web-extension://ABC/content.js:3:4" })],
  ])("says nothing about %s", (_what, error) => {
    expect(buildReport("error", error, "/app")).toBeNull();
  });

  it("says nothing about any other page", () => {
    for (const address of ["/", "/de", "/de/p/mila", "/mila", "/b/x", "/de/login", "/de/checkout/start", "/apple"]) expect(buildReport("root", fail("x"), address), address).toBeNull();
  });
});

/** `report` and `reportEvent` keep what this page load has sent: a fresh module is a fresh page load. */
describe("report", () => {
  const sent = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  const nav = { onLine: true, globalPrivacyControl: undefined as boolean | undefined, doNotTrack: null as string | null };
  const load = async () => {
    vi.resetModules();
    return import("./report");
  };
  const bodies = () => sent.mock.calls.map(([, init]) => JSON.parse(init.body as string) as { k: string; m: string });

  beforeEach(() => {
    state.flag = true;
    state.accounts = true;
    Object.assign(nav, { onLine: true, globalPrivacyControl: undefined, doNotTrack: null });
    sent.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", sent);
    vi.stubGlobal("navigator", nav);
    vi.stubGlobal("location", { pathname: ADDRESS });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends one POST without cookies and with nothing but the origin as referrer", async () => {
    const { report } = await load();
    report("screen", fail("Broken"));
    expect(sent.mock.calls).toEqual([
      [
        "/api/client-error",
        {
          method: "POST",
          body: '{"k":"screen","n":"TypeError","m":"Broken","s":"0a1b2c.js:1:2345\\nzz~9.js:12:7","p":"/app/orders/:id","l":"en"}',
          keepalive: true,
          credentials: "omit",
          referrerPolicy: "origin",
        },
      ],
    ]);
  });

  it("sends the same failure once, and at most five a page load", async () => {
    const { report } = await load();
    report("screen", fail("Broken"));
    report("screen", fail("Broken"));
    expect(sent).toHaveBeenCalledTimes(1);
    for (const word of ["one", "two", "three", "four", "five"]) report("error", fail(word));
    expect(bodies().map((body) => body.m)).toEqual(["Broken", "one", "two", "three", "four"]);
  });

  it.each([
    ["the switch is off", () => (state.flag = false)],
    ["there are no real accounts (the demo)", () => (state.accounts = false)],
    ["the browser is offline", () => (nav.onLine = false)],
    ["the person asked with Global Privacy Control", () => (nav.globalPrivacyControl = true)],
    ["the person asked with Do Not Track", () => (nav.doNotTrack = "1")],
    ["the page is not the dashboard's", () => vi.stubGlobal("location", { pathname: "/de/p/mila" })],
  ])("sends nothing when %s", async (_why, set) => {
    set();
    const { report } = await load();
    report("screen", fail("Broken"));
    expect(sent).not.toHaveBeenCalled();
  });

  it("leaves no rejection behind when the request fails", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    sent.mockRejectedValue(new TypeError("Failed to fetch"));
    const { report } = await load();
    report("screen", fail("Broken"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    process.off("unhandledRejection", unhandled);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("names an event's kind: a crash screen, an uncaught error, a rejection", async () => {
    const { reportEvent } = await load();
    const event = (type: string, more: object) => Object.assign(new Event(type), more);
    reportEvent(event("linkyo:crash", { error: fail("one") }));
    reportEvent(event("error", { error: fail("two"), message: "Uncaught TypeError: two" }));
    reportEvent(event("unhandledrejection", { reason: fail("three") }));
    // An uncaught error can come without its object; the browser's words are left then.
    reportEvent(event("error", { error: null, message: "Uncaught four" }));
    // A picture or a script that did not load fires no window event with a message.
    reportEvent(event("error", {}));
    expect(bodies().map(({ k, m }) => [k, m])).toEqual([["screen", "one"], ["error", "two"], ["promise", "three"], ["error", "Uncaught four"]]);
  });
});
