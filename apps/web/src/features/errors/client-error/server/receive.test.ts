import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseUserAgent } from "@/features/account/device";
import type * as Flags from "@/lib/flags";

/**
 * POST /api/client-error (ADR 0128, H3.1): 404 without the switch, 429 past the limit, else always 204 with nothing.
 * Whatever a browser sends is scrubbed again here, and the server's log never holds a word of it.
 */

interface State {
  flag: boolean;
  accounts: boolean;
  /** What the database got. */
  asked: { name: string; args: { report: Record<string, unknown> } }[];
  answer: () => Promise<{ data: unknown; error: { code: string; message: string } | null }>;
  signal: AbortSignal | null;
}
const state = vi.hoisted((): State => ({ flag: true, accounts: true, asked: [], answer: () => Promise.resolve({ data: "stored", error: null }), signal: null }));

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
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: State["asked"][number]["args"]) => {
      state.asked.push({ name, args });
      return {
        abortSignal: (signal: AbortSignal) => {
          state.signal = signal;
          return state.answer();
        },
      };
    },
  }),
}));

const { MAX_BODY, parseReport, recordOf, REPORT_LIMIT } = await import("./receive");
const { POST } = await import("@/app/api/client-error/route");

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const REPORT = { k: "screen", n: "TypeError", m: "Broken for <email>", s: "0a1b2c.js:1:2345\nzz~9.js:12:7", p: "/app/settings/legal", l: "en" };
const OWN = { host: "linkyo.app", origin: "https://linkyo.app", "sec-fetch-site": "same-origin", "user-agent": SAFARI };

const send = async (body: unknown = REPORT, headers: Record<string, string | undefined> = {}) => {
  const all = new Headers(OWN);
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) all.delete(name);
    else all.set(name, value);
  }
  const response = await POST(new Request("https://linkyo.app/api/client-error", { method: "POST", headers: all, body: typeof body === "string" ? body : JSON.stringify(body) }));
  return { status: response.status, body: await response.text(), store: response.headers.get("cache-control"), cookie: response.headers.get("set-cookie"), retry: response.headers.get("retry-after") };
};
const answered = (status: number) => ({ status, body: "", store: "no-store", cookie: null, retry: null });

const log = vi.fn<(...line: unknown[]) => void>();
beforeEach(() => {
  Object.assign(state, { flag: true, accounts: true, asked: [], answer: () => Promise.resolve({ data: "stored", error: null }), signal: null });
  REPORT_LIMIT.reset();
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "0123456789abcdef0123456789abcdef01234567");
  log.mockReset();
  vi.spyOn(console, "error").mockImplementation(log);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/client-error, what is stored", () => {
  it("stores the report with the browser's family, the device class and the release, and answers nothing", async () => {
    expect(await send()).toEqual(answered(204));
    expect(state.asked).toEqual([
      {
        name: "client_error_record",
        args: {
          report: {
            signature: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
            kind: "screen",
            route: "/app/settings/legal",
            name: "TypeError",
            message: "Broken for <email>",
            stack: REPORT.s,
            locale: "en",
            browser: "Safari",
            device: "mobile",
            release: "0123456",
          },
        },
      },
    ]);
    // Three seconds, never a waiting function.
    expect(state.signal).toBeInstanceOf(AbortSignal);
    expect(log).not.toHaveBeenCalled();
  });

  it("scrubs again: a report made by hand gets nothing personal in", async () => {
    await send({
      ...REPORT,
      m: "Broken for mila@example.com, +49 151 23456789, https://linkyo.app/mila?token=abc123 and \"Mila Sommer\"",
      n: "Mila Sommer",
      s: "https://linkyo.app/mila/x.js:1:2",
      l: "mila",
      d: "mila sommer",
      account: "mila",
      url: "https://linkyo.app/de/app?email=mila@example.com",
    });
    const report = state.asked[0]?.args.report;
    expect(report).toMatchObject({ message: "Broken for <email>, <number>, <url> and <text>", name: "Error", stack: "", locale: "de" });
    expect(Object.keys(report ?? {}).sort()).toEqual(["browser", "device", "kind", "locale", "message", "name", "release", "route", "signature", "stack"]);
    expect(JSON.stringify(report)).not.toMatch(/mila|sommer|23456789|linkyo\.app|abc123|\?/i);
  });

  it("stores no release where the platform names none, and no address or browser string anywhere", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
    await send(REPORT, { "x-forwarded-for": "203.0.113.7" });
    const stored = JSON.stringify(state.asked);
    expect(stored).not.toContain("release");
    expect(stored).not.toContain("203.0.113.7");
    expect(stored).not.toContain("iPhone OS");
  });
});

describe("POST /api/client-error, its answers in order", () => {
  it("404 without the switch: the route does not exist", async () => {
    state.flag = false;
    expect(await send()).toEqual(answered(404));
    expect(state.asked).toEqual([]);
  });

  it("429 with Retry-After for the 21st report of an address in a minute; another address goes on", async () => {
    const from = (ip: string) => send(REPORT, { "x-forwarded-for": ip });
    for (let at = 1; at <= 20; at += 1) expect((await from("203.0.113.7")).status, String(at)).toBe(204);
    expect(await from("203.0.113.7")).toEqual({ ...answered(429), retry: "60" });
    expect((await from("203.0.113.8")).status).toBe(204);
    expect(state.asked).toHaveLength(21);
  });

  it("counts before anything else, so junk uses the limit up as well", async () => {
    for (let at = 1; at <= 20; at += 1) await send("junk", { "x-forwarded-for": "203.0.113.7" });
    expect((await send(REPORT, { "x-forwarded-for": "203.0.113.7" })).status).toBe(429);
    expect(state.asked).toEqual([]);
  });

  it("204 in the demo, where nothing is stored", async () => {
    state.accounts = false;
    expect(await send()).toEqual(answered(204));
    expect(state.asked).toEqual([]);
  });

  it.each<[string, Record<string, string | undefined>]>([
    ["another site's page", { origin: "https://example.com", "sec-fetch-site": "cross-site" }],
    ["no origin at all", { origin: undefined, "sec-fetch-site": undefined }],
    ["a prefetch", { "sec-purpose": "prefetch" }],
    ["a bot", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }],
    ["no user agent", { "user-agent": undefined }],
    ["Global Privacy Control", { "sec-gpc": "1" }],
    ["Do Not Track", { dnt: "1" }],
  ])("204 and nothing asked for %s", async (_who, headers) => {
    expect(await send(REPORT, headers)).toEqual(answered(204));
    expect(state.asked).toEqual([]);
  });

  it("knows the page by the platform's forwarded host", async () => {
    expect((await send(REPORT, { host: "internal.example", "x-forwarded-host": "linkyo.app" })).status).toBe(204);
    expect(state.asked).toHaveLength(1);
  });

  it.each<[string, unknown]>([
    ["a body over the limit", JSON.stringify({ ...REPORT, m: "x".repeat(2048) })],
    ["no JSON", "{"],
    ["an empty body", ""],
    ["an array", [REPORT]],
    ["null", "null"],
    ["a text", '"mila"'],
    ["an unknown kind", { ...REPORT, k: "warning" }],
    ["a kind the object inherits", { ...REPORT, k: "constructor" }],
    ["an address where the pattern belongs", { ...REPORT, p: "/app/orders/3f2a9c1e" }],
    ["another page's pattern", { ...REPORT, p: "/:username" }],
    ["no message", { ...REPORT, m: undefined }],
  ])("204 and nothing asked for %s", async (_what, body) => {
    expect(await send(body)).toEqual(answered(204));
    expect(state.asked).toEqual([]);
    expect(log).not.toHaveBeenCalled();
  });

  it("204 without a word in the log on a database without the table", async () => {
    for (const code of ["PGRST202", "PGRST205", "42883", "42P01"]) {
      state.answer = () => Promise.resolve({ data: null, error: { code, message: "missing" } });
      expect(await send()).toEqual(answered(204));
    }
    expect(state.asked).toHaveLength(4);
    expect(log).not.toHaveBeenCalled();
  });

  it("204 and one line with the code when the database fails; never a word of the report or the error", async () => {
    state.answer = () => Promise.resolve({ data: null, error: { code: "57014", message: "Broken for mila@example.com" } });
    expect(await send()).toEqual(answered(204));
    state.answer = () => Promise.reject(new TypeError("fetch failed for mila@example.com"));
    expect(await send()).toEqual(answered(204));
    expect(log.mock.calls).toEqual([["client-error: not stored", "57014"], ["client-error: not stored"]]);
  });

  it.each(["stored", "counted", "capped", "invalid"])("204 whether the database says %s", async (word) => {
    state.answer = () => Promise.resolve({ data: word, error: null });
    expect(await send()).toEqual(answered(204));
    expect(log).not.toHaveBeenCalled();
  });
});

describe("the parts", () => {
  it("a full report fits the limit with room to spare", () => {
    const full = { k: "promise", n: "E".repeat(40), m: "x".repeat(200), s: Array.from({ length: 5 }, () => `${"f".repeat(80)}.js:123456:1234567`).join("\n"), p: "/admin/orders/:id/proposal", l: "ar", d: "d".repeat(40) };
    expect(parseReport(JSON.stringify(full))).toEqual({ ...full, m: "<token>" });
    expect(JSON.stringify(full).length).toBeLessThan(MAX_BODY / 2);
  });

  it("the same failure has one signature, whoever reports it; another message, place or page has its own", () => {
    const report = parseReport(JSON.stringify(REPORT));
    if (!report) throw new Error("the report was not read");
    const signature = (change: Partial<typeof report>, agent = SAFARI) => recordOf({ ...report, ...change }, agent, "0123456").signature;
    const one = signature({});
    expect(signature({ l: "ar", d: "1" }, "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0.0.0")).toBe(one);
    // The first place decides: the same failure reached another way counts as the same.
    expect(signature({ s: "0a1b2c.js:1:2345" })).toBe(one);
    for (const change of [{ m: "Other" }, { n: "Error" }, { p: "/app" }, { k: "error" as const }, { s: "zz.js:1:1" }]) expect(signature(change), JSON.stringify(change)).not.toBe(one);
  });

  /** A name the table does not know would refuse the whole report ("invalid"): the two lists belong together. */
  it("browser and device names are the table's", () => {
    const folder = path.resolve(import.meta.dirname, "../../../../../../../supabase/migrations");
    const sql = readFileSync(path.join(folder, readdirSync(folder).find((name) => name.endsWith("_client_errors.sql")) ?? ""), "utf8");
    const listed = (column: string) => [...(new RegExp(`${column} <@ array\\[([^\\]]+)\\]`).exec(sql)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((match) => match[1]);
    const source = readFileSync(path.resolve(import.meta.dirname, "../../../account/device.ts"), "utf8");
    const browsers = [...(/const browser = ([\s\S]*?);/.exec(source)?.[1] ?? "").matchAll(/[?:] "([^"]+)"/g)].map((match) => match[1]);
    expect(browsers.length).toBeGreaterThan(5);
    expect(browsers.sort()).toEqual(listed("browsers").sort());
    const devices = [...(/const type = ([\s\S]*?);/.exec(source)?.[1] ?? "").matchAll(/[?:] "([^"]+)"/g)].map((match) => match[1]);
    expect(devices.sort()).toEqual(listed("devices").sort());
    expect(listed("browsers")).toContain(parseUserAgent(SAFARI).browser);
  });
});
