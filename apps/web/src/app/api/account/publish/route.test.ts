import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { creatorKeys } from "@/lib/creator-language";
import type * as Flags from "@/lib/flags";

/**
 * POST /api/account/publish (ADR 0098, spec §5.1): availability, the limits, the body, the account, the reads of both
 * copies before the action, the database's answers and the cache. The database is faked: each read and each function
 * call is logged in order.
 */

const OWNER = "0f4c5a3e-1111-4222-8333-444455556666";
const VERSION = "2026-12-04T10:00:00.123456+00:00";
const PUBLISHED = "2026-12-04T10:00:05.654321+00:00";

/** The working copy: "tidewatch" lived at "tide-old" before. */
const WORKING = { profile: { username: "mira" }, blocks: [{ id: "p1", type: "project", slug: "tidewatch", was: ["tide-old"] }] };
/** The published copy, from before: the project at its old address, and one the working copy has removed. */
const RELEASED = {
  profile: { username: "mira" },
  blocks: [
    { id: "p1", type: "project", slug: "tide-old" },
    { id: "p2", type: "project", slug: "night-ferry" },
  ],
};

interface Failure {
  code: string;
  message: string;
}

interface State {
  /** Real accounts (Supabase) in this build. */
  enabled: boolean;
  /** The build's manual publishing flag (NEXT_PUBLIC_MANUAL_PUBLISHING). */
  flag: boolean;
  /** The request's address is on the blocked list. */
  blocked: boolean;
  /** The account's status; null: no profile. */
  status: string | null;
  profileError: boolean;
  /** The read of the working copy before a publish or a stop fails. */
  siteError: boolean;
  /** The read of the current version after a stale answer fails. */
  versionError: boolean;
  /** The published copy's page (null: no release). */
  release: Record<string, unknown> | null;
  releaseError: Failure | null;
  /** What the function answers, or the error it raises (null: its usual answer). */
  rpc: { data: unknown } | { error: Failure } | null;
  /** Every read and function call, in order. */
  log: string[];
  revalidated: string[];
}

const state = vi.hoisted(
  (): State => ({
    enabled: true,
    flag: true,
    blocked: false,
    status: "active",
    profileError: false,
    siteError: false,
    versionError: false,
    release: null,
    releaseError: null,
    rpc: null,
    log: [],
    revalidated: [],
  }),
);

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
  SUPABASE_URL: "http://127.0.0.1:54321",
}));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get manualPublishingEnabled() {
    return state.flag;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => state.revalidated.push(path), revalidateTag: () => undefined }));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({ rpc: (name: string) => Promise.resolve({ data: name === "is_ip_blocked" ? state.blocked : null, error: null }) }),
}));

const fetchFailed = { code: "", message: "TypeError: fetch failed" };

function db() {
  return {
    from: (table: string) => {
      let columns = "";
      const run = () => {
        state.log.push(`read ${table}${table === "sites" ? ` ${columns}` : ""}`);
        if (table === "profiles") {
          if (state.profileError) return { data: null, error: fetchFailed };
          return { data: state.status === null ? null : { status: state.status, username: "mira" }, error: null };
        }
        if (table === "site_releases") return state.releaseError ? { data: null, error: state.releaseError } : { data: state.release === null ? null : { page: state.release }, error: null };
        if (columns === "updated_at") return state.versionError ? { data: null, error: fetchFailed } : { data: { updated_at: "2026-12-04T10:00:09.000001+00:00" }, error: null };
        return state.siteError ? { data: null, error: fetchFailed } : { data: { page: WORKING }, error: null };
      };
      const chain = {
        select: (value: string) => {
          columns = value;
          return chain;
        },
        eq: () => chain,
        maybeSingle: () => Promise.resolve(run()),
      };
      return chain;
    },
    rpc: (name: string, args?: Record<string, unknown>) => {
      state.log.push(`rpc ${name}${args ? ` ${JSON.stringify(args)}` : ""}`);
      const answer = state.rpc ?? { data: name === "stop_manual_publishing" ? { stopped: true } : { publishedAt: PUBLISHED } };
      return Promise.resolve("error" in answer ? { data: null, error: answer.error } : { data: answer.data, error: null });
    },
  };
}

vi.mock("@/lib/server/user", () => ({
  // As the real one answers (lib/server/user.test.ts): "Bearer auth-down" stands for Supabase Auth failing itself.
  requireUser: (request: Request, options: { outage?: string } = {}) => {
    const header = request.headers.get("authorization");
    if (header === "Bearer session") return Promise.resolve({ user: { id: OWNER, email: "mira@example.com" }, db: db() });
    if (header === "Bearer auth-down" && options.outage === "unavailable") return Promise.resolve(Response.json({ ok: false, error: "unavailable" }, { status: 503 }));
    return Promise.resolve(Response.json({ ok: false, error: "unauthorized" }, { status: 401 }));
  },
}));

const route = await import("./route");

const call = (body: unknown, { token = "session", raw, from }: { token?: string | null; raw?: string; from?: string } = {}) =>
  route.POST(
    new Request("http://localhost/api/account/publish", {
      method: "POST",
      headers: { "content-type": "application/json", ...(from ? { "x-forwarded-for": from } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: raw ?? JSON.stringify(body),
    }),
  );

const rpcs = () => state.log.filter((entry) => entry.startsWith("rpc "));
/**
 * The page, its link preview, its media kit and the kit's link preview, then each project page and its link preview:
 * under every key the proxy makes of the name (ADR 0124, the plain one first).
 */
const dropped = (...slugs: string[]) =>
  creatorKeys("mira").flatMap((key) => [
    `/u/${key}`,
    `/u/${key}/opengraph-image`,
    `/u/${key}/media-kit`,
    `/u/${key}/media-kit/opengraph-image`,
    ...slugs.flatMap((slug) => [`/u/${key}/${slug}`, `/u/${key}/${slug}/opengraph-image`]),
  ]);
const fail = (code: string, message: string) => ({ error: { code, message } });

let run = 0;
beforeEach(() => {
  // The limits count in memory: each test starts after the last one's window.
  run += 1;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-12-04T12:00:00Z") + run * 2 * 60_000);
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  Object.assign(state, {
    enabled: true,
    flag: true,
    blocked: false,
    status: "active",
    profileError: false,
    siteError: false,
    versionError: false,
    release: null,
    releaseError: null,
    rpc: null,
    log: [],
    revalidated: [],
  });
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.SUPABASE_SECRET_KEY;
});

describe("POST /api/account/publish: who may call", () => {
  it("answers the methods it does not take with 405, Allow: POST and no-store", () => {
    for (const method of ["GET", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
      const response = route[method]();
      expect(response.status, method).toBe(405);
      expect(response.headers.get("allow"), method).toBe("POST");
      expect(response.headers.get("cache-control"), method).toBe("no-store");
    }
  });

  it("answers 409 unavailable without real accounts, without the build flag or without the server's key, and calls nothing", async () => {
    const unavailable = async () => {
      const response = await call({ action: "publish", expected: VERSION });
      expect(response.status).toBe(409);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: false, error: "unavailable" });
    };
    state.enabled = false;
    await unavailable();
    state.enabled = true;
    state.flag = false;
    await unavailable();
    state.flag = true;
    delete process.env.SUPABASE_SECRET_KEY;
    await unavailable();
    expect(state.log).toEqual([]);
    expect(state.revalidated).toEqual([]);
  });

  it("answers 401 without a token, 503 when Supabase Auth could not check it, and 403 from a blocked address", async () => {
    expect((await call({ action: "start" }, { token: null })).status).toBe(401);
    const down = await call({ action: "start" }, { token: "auth-down" });
    expect(down.status).toBe(503);
    state.blocked = true;
    const blocked = await call({ action: "start" }, { from: "203.0.113.9" });
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({ ok: false, error: "blocked" });
    expect(state.log).toEqual([]);
  });

  it("counts 60 calls per address a minute before Auth is asked, then 10 per account after it, with Retry-After", async () => {
    // The address limit counts calls Auth turns down too.
    for (let i = 0; i < 60; i++) expect((await call({ action: "start" }, { token: "someone-else", from: "10.9.0.1" })).status).toBe(401);
    const byAddress = await call({ action: "start" }, { from: "10.9.0.1" });
    expect(byAddress.status).toBe(429);
    expect(await byAddress.json()).toEqual({ ok: false, error: "tooManyRequests" });
    expect(state.log).toEqual([]);

    for (let i = 0; i < 10; i++) expect((await call({ action: "start" }, { from: `10.9.1.${String(i + 1)}` })).status).toBe(200);
    const byAccount = await call({ action: "start" }, { from: "10.9.2.1" });
    expect(byAccount.status).toBe(429);
    expect(Number(byAccount.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(byAccount.headers.get("retry-after"))).toBeLessThanOrEqual(60);
    expect(byAccount.headers.get("cache-control")).toBe("no-store");
    expect(rpcs()).toHaveLength(10);
  });
});

describe("POST /api/account/publish: the body and the account", () => {
  it("refuses broken JSON (400), a body over 1 KB (413) and a body that is not one action (422)", async () => {
    expect((await call(null, { raw: "{" })).status).toBe(400);
    expect((await call(null, { raw: JSON.stringify({ action: "start", note: "x".repeat(1100) }) })).status).toBe(413);
    for (const body of [{}, { action: "unpublish" }, { action: "publish", expected: 5 }, [{ action: "start" }], "start"]) {
      const response = await call(body);
      expect(response.status, JSON.stringify(body)).toBe(422);
      expect(await response.json()).toMatchObject({ ok: false, error: "invalidBody" });
    }
    expect(rpcs()).toEqual([]);
  });

  it("needs the version to publish and to stop, of 1 to 64 characters; starting needs none", async () => {
    for (const action of ["publish", "stop"]) {
      for (const expected of [undefined, "", "x".repeat(65)]) {
        const response = await call({ action, ...(expected === undefined ? {} : { expected }) });
        expect(response.status, `${action} ${String(expected?.length)}`).toBe(422);
        expect(await response.json()).toEqual({ ok: false, error: "invalidBody", path: "expected" });
      }
    }
    expect(rpcs()).toEqual([]);
    expect((await call({ action: "publish", expected: "x".repeat(64) })).status).toBe(200);
    expect((await call({ action: "start" })).status).toBe(200);
  });

  it("answers 502 when the account cannot be read, 404 without a profile and 403 for a suspended account, and calls nothing", async () => {
    state.profileError = true;
    const unread = await call({ action: "publish", expected: VERSION });
    expect(unread.status).toBe(502);
    expect(await unread.json()).toEqual({ ok: false, error: "serverError" });
    state.profileError = false;
    state.status = null;
    expect((await call({ action: "publish", expected: VERSION })).status).toBe(404);
    state.status = "suspended";
    const suspended = await call({ action: "publish", expected: VERSION });
    expect(suspended.status).toBe(403);
    expect(await suspended.json()).toEqual({ ok: false, error: "suspended" });
    expect(rpcs()).toEqual([]);
  });
});

describe("POST /api/account/publish: the three actions", () => {
  it("starts manual publishing without reading the copies, and drops nothing (visitors see no change)", async () => {
    const response = await call({ action: "start" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, publishedAt: PUBLISHED });
    expect(state.log).toEqual(["read profiles", "rpc start_manual_publishing"]);
    expect(state.revalidated).toEqual([]);
  });

  it("publishes the version exactly as received, after reading both copies' project addresses, then drops them all", async () => {
    state.release = RELEASED;
    const response = await call({ action: "publish", expected: VERSION });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, publishedAt: PUBLISHED });
    expect(state.log).toEqual(["read profiles", "read sites page", "read site_releases", `rpc publish_my_page {"expected":"${VERSION}"}`]);
    expect(state.revalidated).toEqual(dropped("tidewatch", "tide-old", "night-ferry"));
  });

  it("stops manual publishing with the version, answers no time, and drops both copies' pages", async () => {
    state.release = RELEASED;
    const response = await call({ action: "stop", expected: VERSION });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, publishedAt: null });
    expect(rpcs()).toEqual([`rpc stop_manual_publishing {"expected":"${VERSION}"}`]);
    expect(state.revalidated).toEqual(dropped("tidewatch", "tide-old", "night-ferry"));
  });

  it("still publishes when the release cannot be read (unknown), dropping the working copy's pages", async () => {
    state.releaseError = fetchFailed;
    const response = await call({ action: "publish", expected: VERSION });
    expect(response.status).toBe(200);
    expect(rpcs()).toHaveLength(1);
    expect(state.revalidated).toEqual(dropped("tidewatch", "tide-old"));
  });

  it("answers 502 and calls nothing when the working copy cannot be read before a publish or a stop", async () => {
    state.siteError = true;
    for (const action of ["publish", "stop"]) expect((await call({ action, expected: VERSION })).status, action).toBe(502);
    expect(rpcs()).toEqual([]);
    expect(state.revalidated).toEqual([]);
  });
});

describe("POST /api/account/publish: the database's answers", () => {
  it("maps each refusal to its answer, and drops nothing", async () => {
    const cases: [{ error: Failure }, number, Record<string, unknown>][] = [
      [fail("P0001", "linkyo:notManual"), 409, { ok: false, error: "notManual" }],
      [fail("P0001", "linkyo:notReady"), 409, { ok: false, error: "notReady" }],
      [fail("P0001", "linkyo:notFound"), 404, { ok: false, error: "notFound" }],
      [fail("42501", "linkyo:forbidden"), 403, { ok: false, error: "suspended" }],
      // The function is not on this database (the flag came before the migration).
      [fail("PGRST202", "Could not find the function public.publish_my_page(expected) in the schema cache"), 409, { ok: false, error: "unavailable" }],
      [fail("42883", "function public.publish_my_page(timestamp with time zone) does not exist"), 409, { ok: false, error: "unavailable" }],
      // A version that is no time at all was never one the store received.
      [fail("22007", 'invalid input syntax for type timestamp with time zone: "soon"'), 422, { ok: false, error: "invalidBody", path: "expected" }],
      [fail("XX000", "internal error"), 502, { ok: false, error: "serverError" }],
      [fail("", "TypeError: fetch failed"), 502, { ok: false, error: "serverError" }],
    ];
    for (const [rpc, status, body] of cases) {
      state.rpc = rpc;
      const response = await call({ action: "publish", expected: VERSION });
      expect(response.status, rpc.error.message).toBe(status);
      expect(await response.json(), rpc.error.message).toEqual(body);
    }
    expect(state.revalidated).toEqual([]);
  });

  it("answers a stale version with 409 and the current version as a hint (null when it cannot be read)", async () => {
    state.rpc = fail("P0001", "linkyo:stale");
    for (const action of ["publish", "stop"]) {
      const response = await call({ action, expected: VERSION });
      expect(response.status, action).toBe(409);
      expect(await response.json(), action).toEqual({ ok: false, error: "stale", updatedAt: "2026-12-04T10:00:09.000001+00:00" });
    }
    state.versionError = true;
    expect(await (await call({ action: "publish", expected: VERSION })).json()).toEqual({ ok: false, error: "stale", updatedAt: null });
    expect(state.revalidated).toEqual([]);
  });

  it("answers the start's refusals the same way: not onboarded is notReady, a missing function unavailable", async () => {
    state.rpc = fail("P0001", "linkyo:notReady");
    expect(await (await call({ action: "start" })).json()).toEqual({ ok: false, error: "notReady" });
    state.rpc = fail("PGRST202", "Could not find the function public.start_manual_publishing without parameters in the schema cache");
    expect(await (await call({ action: "start" })).json()).toEqual({ ok: false, error: "unavailable" });
  });

  it("drops the cache after a publish even when its answer is not the expected one, and says the server failed", async () => {
    state.rpc = { data: { publishedAt: 7 } };
    const response = await call({ action: "publish", expected: VERSION });
    expect(response.status).toBe(502);
    expect(state.revalidated).toEqual(dropped("tidewatch", "tide-old"));
  });
});
