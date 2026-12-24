import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createSilentServer, type AddressInfo, type Server as NetServer, type Socket } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The limits counted once for the whole site (lib/server/shared-limit.ts, programme H2.7), with the real Supabase client
 * against a server of this test on the machine itself: what it asks, what it does with an answer, and that this server's own
 * count decides whenever there is none. The function in the database is supabase/tests/rate_limits.test.sql.
 */

const MINUTE = 60_000;
const T0 = Date.parse("2026-12-23T12:00:00Z");
const CLIENT = "203.0.113.7";
const SECRET = "sb_secret_only-for-this-test-0000000000";

/** What PostgREST answers for a database before the migration (its own words, checked against the local stack). */
const MISSING = {
  status: 404,
  body: {
    code: "PGRST202",
    details: "Searched for the function public.rate_limit_take with parameters limit_key, limit_name, max_count, window_seconds or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.",
    hint: null,
    message: "Could not find the function public.rate_limit_take(limit_key, limit_name, max_count, window_seconds) in the schema cache",
  },
};

interface Asked {
  path: string;
  key: string;
  args: { limit_name: string; limit_key: string; max_count: number; window_seconds: number };
}
interface Answer { status: number; body: unknown; /** How long the database takes, in milliseconds. */ after?: number }
const taken: Answer = { status: 200, body: { ok: true, retryAfter: 0 } };

let database: Server;
let asked: Asked[] = [];
let answer: (args: Asked["args"]) => Answer = () => taken;
let warnings: string[] = [];

/** The table itself, for a test with several servers: `rate_limit_take` as the migration has it. */
function table(): typeof answer {
  const rows = new Map<string, { count: number; endsAt: number }>();
  return ({ limit_name: name, limit_key: key, max_count: max, window_seconds: seconds }) => {
    const known = rows.get(`${name} ${key}`);
    const row = known && known.endsAt > Date.now() ? known : { count: 0, endsAt: Date.now() + seconds * 1000 };
    rows.set(`${name} ${key}`, row);
    if (row.count >= max) return { status: 200, body: { ok: false, retryAfter: Math.ceil((row.endsAt - Date.now()) / 1000) } };
    row.count += 1;
    return taken;
  };
}

const listening = (server: Server | NetServer) =>
  new Promise<string>((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`)));

/** The module as a build with these settings has it: they are read when it is loaded. */
async function load(url: string, secret = SECRET) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", url === "" ? "" : "sb_publishable_test");
  vi.stubEnv("SUPABASE_SECRET_KEY", secret);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  return import("./shared-limit");
}

beforeEach(() => {
  asked = [];
  answer = () => taken;
  warnings = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  vi.spyOn(console, "warn").mockImplementation((...words: unknown[]) => {
    warnings.push(words.map(String).join(" "));
  });
  database = createHttpServer((request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const args = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Asked["args"];
      asked.push({ path: request.url ?? "", key: String(request.headers.apikey), args });
      const { status, body, after = 0 } = answer(args);
      const send = () => response.writeHead(status, { "content-type": "application/json" }).end(typeof body === "string" ? body : JSON.stringify(body));
      if (after > 0) setTimeout(send, after);
      else send();
    });
  });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  database.closeAllConnections();
  if (database.listening) await new Promise((resolve) => database.close(resolve));
});

describe("a limit counted for the whole site", () => {
  it("asks the database with a key that names nothing, and lets through what it lets through", async () => {
    const { sharedLimit, sharedKey } = await load(await listening(database));
    const limit = sharedLimit({ name: "auth-code-address", max: 30, windowMs: 15 * MINUTE });
    expect(await limit.take("address", CLIENT)).toEqual({ ok: true, remaining: 29 });
    expect(asked).toEqual([
      {
        path: "/rest/v1/rpc/rate_limit_take",
        key: SECRET,
        args: { limit_name: "auth-code-address", limit_key: sharedKey("auth-code-address", "address", CLIENT), max_count: 30, window_seconds: 900 },
      },
    ]);
    expect(JSON.stringify(asked[0]?.args)).not.toContain(CLIENT);
    expect(warnings).toEqual([]);
  });

  it("refuses what the database refuses, with its seconds, and does not ask again until they are over", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit({ name: "handoff-account", max: 3, windowMs: 10 * MINUTE });
    answer = () => ({ status: 200, body: { ok: false, retryAfter: 120 } });
    expect(await limit.take("account", "a")).toEqual({ ok: false, retryAfter: 120 });
    vi.setSystemTime(T0 + 90_500);
    // More tries than this server's own limit allows: they are answered from what is known, and none of them counts here.
    for (let n = 0; n < 9; n += 1) expect(await limit.take("account", "a")).toEqual({ ok: false, retryAfter: 30 });
    expect(asked).toHaveLength(1);
    // Somebody else goes on being asked about.
    answer = () => taken;
    expect((await limit.take("account", "b")).ok).toBe(true);
    // The seconds were the truth: once they are over, the first try goes through.
    vi.setSystemTime(T0 + 120_000);
    expect((await limit.take("account", "a")).ok).toBe(true);
    expect(asked).toHaveLength(3);
  });

  it("told to wait by one server, a person is let through by every server afterwards, with the whole share", async () => {
    const url = await listening(database);
    answer = table();
    const options = { name: "handoff-account", max: 10, windowMs: 8_000 };
    const one = (await load(url)).sharedLimit(options);
    const two = (await load(url)).sharedLimit(options);
    expect((await one.take("account", "a")).ok).toBe(true);
    // Five seconds later the other server counts for the first time: its own window would end five seconds after the table's.
    vi.setSystemTime(T0 + 5_000);
    for (let n = 0; n < 9; n += 1) expect((await two.take("account", "a")).ok, `request ${String(n + 1)}`).toBe(true);
    expect(await two.take("account", "a")).toEqual({ ok: false, retryAfter: 3 });
    vi.setSystemTime(T0 + 8_000);
    for (let n = 0; n < 9; n += 1) expect((await two.take("account", "a")).ok, `request ${String(n + 1)} of the next window`).toBe(true);
    expect((await one.take("account", "a")).ok).toBe(true);
    expect(await two.take("account", "a")).toEqual({ ok: false, retryAfter: 8 });
  });

  it("never makes anybody wait longer than the limit's own window, whatever the answer says", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit({ name: "t", max: 3, windowMs: MINUTE });
    answer = () => ({ status: 200, body: { ok: false, retryAfter: 86_400 } });
    expect(await limit.take("email", "a")).toEqual({ ok: false, retryAfter: 60 });
    answer = () => ({ status: 200, body: { ok: false, retryAfter: -5 } });
    expect(await limit.take("email", "b")).toEqual({ ok: false, retryAfter: 1 });
  });

  it("does not ask the database about what this server refuses itself", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit({ name: "reports-email", max: 2, windowMs: 60 * MINUTE });
    expect((await limit.take("email", "kai@example.com")).ok).toBe(true);
    expect((await limit.take("email", "kai@example.com")).ok).toBe(true);
    expect(await limit.take("email", "kai@example.com")).toEqual({ ok: false, retryAfter: 3600 });
    expect(asked).toHaveLength(2);
  });

  it("counts a value together with the address: the same one from elsewhere counts for itself", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit({ name: "auth-code-pair", max: 1, windowMs: 15 * MINUTE });
    expect((await limit.take("pair", "mila@example.com", CLIENT)).ok).toBe(true);
    expect((await limit.take("pair", "mila@example.com", CLIENT)).ok).toBe(false);
    expect((await limit.take("pair", "mila@example.com", "203.0.113.8")).ok).toBe(true);
    expect((await limit.take("pair", "kai@example.com", CLIENT)).ok).toBe(true);
    expect(new Set(asked.map((item) => item.args.limit_key)).size).toBe(3);
  });

  it("counts an IPv6 address by its /64, and never the machine itself or a request without an address", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit({ name: "t", max: 1, windowMs: MINUTE });
    for (const none of ["", "127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      for (let n = 0; n < 3; n += 1) expect((await limit.take("address", none)).ok).toBe(true);
      for (let n = 0; n < 3; n += 1) expect((await limit.take("pair", "mila@example.com", none)).ok).toBe(true);
    }
    for (let n = 0; n < 3; n += 1) expect((await limit.take("pair", "mila@example.com")).ok).toBe(true);
    expect(asked).toEqual([]);
    expect((await limit.take("address", "2001:db8:1:2::3")).ok).toBe(true);
    expect((await limit.take("address", "2001:db8:1:2:ffff::4")).ok).toBe(false);
  });
});

describe("what counts only once it has happened (an e-mail that went out)", () => {
  const options = { name: "auth-code-email", max: 3, windowMs: 10 * MINUTE };

  it("a place given back was never counted, here or in the database", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit(options);
    for (let n = 0; n < 9; n += 1) limit.hold("email", "mila@example.com")?.release();
    expect(asked).toEqual([]);
    for (let n = 0; n < 3; n += 1) {
      const place = limit.hold("email", "mila@example.com");
      expect(place, `e-mail ${String(n + 1)}`).not.toBeNull();
      await place?.count();
    }
    expect(asked).toHaveLength(3);
    expect(limit.hold("email", "mila@example.com")).toBeNull();
    expect(limit.hold("email", "kai@example.com")).not.toBeNull();
    vi.setSystemTime(T0 + 10 * MINUTE);
    expect(limit.hold("email", "mila@example.com")).not.toBeNull();
  });

  it("a place is taken while it is held, so that many at the same moment never get more than there are", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit(options);
    const held = Array.from({ length: 5 }, () => limit.hold("email", "mila@example.com"));
    expect(held.map((place) => place !== null)).toEqual([true, true, true, false, false]);
    held[0]?.release();
    held[0]?.release();
    expect([limit.hold("email", "mila@example.com") !== null, limit.hold("email", "mila@example.com") !== null]).toEqual([true, false]);
  });

  it("used up by other servers: this one learns it with its next e-mail and sends none after that, until the seconds are over", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit(options);
    answer = () => ({ status: 200, body: { ok: false, retryAfter: 120 } });
    await limit.hold("email", "mila@example.com")?.count();
    expect(limit.hold("email", "mila@example.com")).toBeNull();
    vi.setSystemTime(T0 + 119_000);
    expect(limit.hold("email", "mila@example.com")).toBeNull();
    expect(asked).toHaveLength(1);
    vi.setSystemTime(T0 + 120_000);
    expect(limit.hold("email", "mila@example.com")).not.toBeNull();
  });

  it("without an answer from the database this server's own count holds", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit(options);
    answer = () => MISSING;
    for (let n = 0; n < 3; n += 1) await limit.hold("email", "mila@example.com")?.count();
    expect(limit.hold("email", "mila@example.com")).toBeNull();
    expect(asked).toHaveLength(1);
  });
});

describe("no answer: this server's own count decides, and nobody is kept waiting", () => {
  const FAILURES: { name: string; answer: Answer; said: string }[] = [
    { name: "an error", answer: { status: 500, body: { code: "XX000", message: "internal error", details: "key (secret-looking)", hint: null } }, said: "XX000" },
    { name: "a refused argument", answer: { status: 400, body: { code: "23514", message: "violates check constraint", details: "Failing row contains (t, the-key)", hint: null } }, said: "23514" },
    { name: "a page that is no JSON", answer: { status: 502, body: "<html>Bad gateway</html>" }, said: "no answer" },
    { name: "null", answer: { status: 200, body: null }, said: "unreadable" },
    { name: "another shape", answer: { status: 200, body: { ok: "no", retryAfter: 9 } }, said: "unreadable" },
    { name: "a refusal without its seconds", answer: { status: 200, body: { ok: false } }, said: "unreadable" },
  ];
  it.each(FAILURES)("$name", async ({ answer: broken, said }) => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit({ name: "t", max: 3, windowMs: 10 * MINUTE });
    const other = sharedLimit({ name: "u", max: 3, windowMs: 10 * MINUTE });
    answer = () => broken;
    expect(await limit.take("account", "a")).toEqual({ ok: true, remaining: 2 });
    expect(asked).toHaveLength(1);
    // Left alone for 30 seconds, by every limit; the number holds all the same.
    vi.setSystemTime(T0 + 29_999);
    expect(await limit.take("account", "a")).toEqual({ ok: true, remaining: 1 });
    expect((await other.take("account", "a")).ok).toBe(true);
    expect((await limit.take("account", "a")).ok).toBe(true);
    expect((await limit.take("account", "a")).ok).toBe(false);
    expect(asked).toHaveLength(1);
    // Asked again after them. An outage is one line in the log, without a value; the next one says so anew.
    vi.setSystemTime(T0 + 30_000);
    expect((await limit.take("account", "b")).ok).toBe(true);
    expect(asked).toHaveLength(2);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(said);
    expect(warnings[0]).not.toMatch(/secret-looking|the-key|undefined/);
    vi.setSystemTime(T0 + 60_000);
    answer = () => taken;
    expect((await limit.take("account", "c")).ok).toBe(true);
    answer = () => broken;
    expect((await limit.take("account", "c")).ok).toBe(true);
    expect(warnings).toHaveLength(2);
  });

  it("a database before the migration: as before it, asked again only after ten minutes, and the log says so once", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit({ name: "contact", max: 5, windowMs: 60 * MINUTE });
    answer = () => MISSING;
    const verdicts: boolean[] = [];
    for (let n = 0; n < 6; n += 1) verdicts.push((await limit.take("address", CLIENT)).ok);
    expect(verdicts).toEqual([true, true, true, true, true, false]);
    expect(asked).toHaveLength(1);
    vi.setSystemTime(T0 + 10 * MINUTE - 1);
    await limit.take("address", "203.0.113.8");
    expect(asked).toHaveLength(1);
    vi.setSystemTime(T0 + 10 * MINUTE);
    await limit.take("address", "203.0.113.9");
    expect(asked).toHaveLength(2);
    expect(warnings).toEqual([expect.stringContaining("each server counts alone")]);
    // The migration has run: from the next question on the whole site counts.
    vi.setSystemTime(T0 + 20 * MINUTE);
    answer = () => ({ status: 200, body: { ok: false, retryAfter: 60 } });
    expect(await limit.take("address", "203.0.113.10")).toEqual({ ok: false, retryAfter: 60 });
  });

  it("the demo and a build without the server's key: this server alone, nothing asked", async () => {
    const url = await listening(database);
    for (const [address, secret] of [
      ["", SECRET],
      [url, ""],
    ] as const) {
      const { sharedLimit } = await load(address, secret);
      const limit = sharedLimit({ name: "t", max: 2, windowMs: MINUTE });
      expect([await limit.take("address", CLIENT), await limit.take("address", CLIENT), await limit.take("address", CLIENT)]).toEqual([
        { ok: true, remaining: 1 },
        { ok: true, remaining: 0 },
        { ok: false, retryAfter: 60 },
      ]);
    }
    expect(asked).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("a database that takes the connection and never answers: 1.5 seconds once, then at once, and the number still holds", async () => {
    vi.useRealTimers();
    const sockets = new Set<Socket>();
    const silent = createSilentServer((socket) => {
      sockets.add(socket);
      socket.on("error", () => undefined);
    });
    try {
      const { sharedLimit } = await load(await listening(silent));
      const limit = sharedLimit({ name: "auth-verify-address", max: 3, windowMs: 15 * MINUTE });
      const timed = async () => {
        const start = performance.now();
        const verdict = await limit.take("address", CLIENT);
        return { ok: verdict.ok, ms: performance.now() - start };
      };
      const first = await timed();
      expect(first.ok).toBe(true);
      expect(first.ms).toBeGreaterThan(1400);
      expect(first.ms).toBeLessThan(3000);
      const rest = [await timed(), await timed(), await timed()];
      expect(rest.map((item) => item.ok)).toEqual([true, true, false]);
      for (const item of rest) expect(item.ms).toBeLessThan(200);
      expect(sockets.size).toBe(1);
      expect(warnings).toHaveLength(1);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => silent.close(resolve));
    }
  });

  it("a slow database is left alone after the second slow answer in a row: a request waits for it now and then, not every one three times", async () => {
    const { sharedLimit } = await load(await listening(database));
    const limit = sharedLimit({ name: "auth-code-address", max: 9, windowMs: 15 * MINUTE });
    const timed = async () => {
      const start = performance.now();
      expect((await limit.take("address", CLIENT)).ok).toBe(true);
      return performance.now() - start;
    };
    const slow = { ...taken, after: 600 };
    // One slow answer is a server that has just started, not a slow database.
    for (const next of [slow, taken, slow, taken]) {
      answer = () => next;
      await timed();
    }
    expect([asked.length, warnings]).toEqual([4, []]);
    answer = () => slow;
    const waits = [await timed(), await timed(), await timed(), await timed()];
    expect(waits.map((ms) => ms > 500)).toEqual([true, true, false, false]);
    expect(asked).toHaveLength(6);
    expect(warnings).toEqual(["shared limit: slow answers from the database; each server counts alone"]);
    // Asked again after 30 seconds. What a slow answer says still holds.
    vi.setSystemTime(T0 + 30_000);
    answer = () => ({ status: 200, body: { ok: false, retryAfter: 60 }, after: 600 });
    expect(await limit.take("address", CLIENT)).toEqual({ ok: false, retryAfter: 60 });
    expect(warnings).toHaveLength(1);
  });

  it("nobody listening at all: the same, and at once", async () => {
    const url = await listening(database);
    await new Promise((resolve) => database.close(resolve));
    const { sharedLimit } = await load(url);
    const limit = sharedLimit({ name: "t", max: 1, windowMs: MINUTE });
    expect((await limit.take("email", "mila@example.com")).ok).toBe(true);
    expect((await limit.take("email", "mila@example.com")).ok).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toContain("mila");
  });
});

describe("the key", () => {
  it("has the 43 characters the table asks for, holds nothing of the value, and differs by limit, kind, value and Berlin day", async () => {
    const { sharedKey } = await load("");
    const at = (iso: string) => new Date(iso);
    const key = sharedKey("contact-email", "email", "mila@example.com", at("2026-12-23T12:00:00Z"));
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(key).not.toContain("mila");
    expect(Buffer.from(key, "base64url").toString("latin1")).not.toContain("mila");
    expect(sharedKey("contact-email", "email", "mila@example.com", at("2026-12-23T22:59:59Z"))).toBe(key);
    const others = [
      sharedKey("reports-email", "email", "mila@example.com", at("2026-12-23T12:00:00Z")),
      sharedKey("contact-email", "account", "mila@example.com", at("2026-12-23T12:00:00Z")),
      sharedKey("contact-email", "email", "kai@example.com", at("2026-12-23T12:00:00Z")),
      // Midnight in Berlin is 23:00 UTC in winter.
      sharedKey("contact-email", "email", "mila@example.com", at("2026-12-23T23:00:00Z")),
    ];
    expect(new Set([key, ...others]).size).toBe(5);
    // Another server key, other keys: nobody without it can make one.
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_another");
    expect(sharedKey("contact-email", "email", "mila@example.com", at("2026-12-23T12:00:00Z"))).not.toBe(key);
  });
});
