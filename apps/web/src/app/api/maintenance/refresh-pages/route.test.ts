import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { creatorKeys } from "@/lib/creator-language";

/**
 * /api/maintenance/refresh-pages (ADR 0097): MAINTENANCE_SECRET or CRON_SECRET, or a 404; the
 * fictional routes are always dropped; with real accounts, `/u/<name>` for each name
 * `pages_due_refresh` lists, 1000 at a time after the last name, within a 45-second budget; a
 * database without the function is skipped with a 200.
 */

interface RpcCall {
  name: string;
  args: { since: string; until: string; after: string };
}

type Answer = { data: { username: string }[] | null; error: { code?: string; message?: string } | null } | Error;

const state = vi.hoisted(() => ({
  enabled: true,
  calls: [] as RpcCall[],
  answers: [] as Answer[],
  /** Milliseconds the clock moves on during each RPC call. */
  rpcTakes: 0,
  revalidated: [] as { path: string; type: string | undefined }[],
}));

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
}));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string, type?: string) => state.revalidated.push({ path, type }),
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: RpcCall["args"]) => {
      state.calls.push({ name, args });
      vi.setSystemTime(Date.now() + state.rpcTakes);
      const answer = state.answers.shift() ?? { data: [], error: null };
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  }),
}));

const route = await import("./route");

const NOW = new Date("2026-12-06T12:01:00.000Z");
const FICTIONAL = [
  { path: "/[locale]/p/[slug]", type: "page" },
  { path: "/[locale]/directions", type: "page" },
  { path: "/[locale]/directions/[direction]/dashboard", type: "page" },
];

const names = (count: number, prefix = "n") => Array.from({ length: count }, (_, index) => ({ username: `${prefix}${String(index).padStart(4, "0")}` }));
const page = (rows: { username: string }[]): Answer => ({ data: rows, error: null });

const request = (method: "GET" | "POST", token?: string) =>
  new Request("http://localhost/api/maintenance/refresh-pages", { method, headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });

async function run(method: "GET" | "POST", token?: string) {
  const response = await route[method](request(method, token));
  const text = await response.text();
  return { status: response.status, store: response.headers.get("cache-control"), text, body: text ? (JSON.parse(text) as unknown) : null };
}

const userPaths = () => state.revalidated.filter((entry) => entry.path.startsWith("/u/"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("MAINTENANCE_SECRET", "maint-secret");
  vi.stubEnv("CRON_SECRET", "cron-secret");
  state.enabled = true;
  state.calls = [];
  state.answers = [];
  state.rpcTakes = 0;
  state.revalidated = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("refresh-pages: who may call it", () => {
  it("answers 404 with an empty body and no-store without an Authorization header", async () => {
    for (const method of ["GET", "POST"] as const) {
      expect(await run(method)).toEqual({ status: 404, store: "no-store", text: "", body: null });
    }
    expect(state.calls).toEqual([]);
    expect(state.revalidated).toEqual([]);
  });

  it("answers 404 for a wrong token", async () => {
    expect(await run("GET", "wrong")).toEqual({ status: 404, store: "no-store", text: "", body: null });
    expect(await run("POST", "cron-secret-x")).toEqual({ status: 404, store: "no-store", text: "", body: null });
    expect(state.calls).toEqual([]);
    expect(state.revalidated).toEqual([]);
  });

  it("answers 404 while the configured secrets are empty", async () => {
    vi.stubEnv("MAINTENANCE_SECRET", "");
    vi.stubEnv("CRON_SECRET", "");
    expect(await run("GET", "anything")).toEqual({ status: 404, store: "no-store", text: "", body: null });
    vi.stubEnv("CRON_SECRET", undefined);
    expect(await run("POST", "anything")).toEqual({ status: 404, store: "no-store", text: "", body: null });
    expect(state.calls).toEqual([]);
    expect(state.revalidated).toEqual([]);
  });

  it("runs for GET with CRON_SECRET (Vercel Cron) and for POST with MAINTENANCE_SECRET (manual)", async () => {
    state.answers = [page(names(2))];
    expect(await run("GET", "cron-secret")).toMatchObject({ status: 200, store: "no-store", body: { ok: true, pages: 2, capped: false } });
    state.answers = [page(names(3))];
    expect(await run("POST", "maint-secret")).toMatchObject({ status: 200, store: "no-store", body: { ok: true, pages: 3, capped: false } });
  });

  it("exports only what Next allows a route to export", () => {
    expect(Object.keys(route).sort()).toEqual(["GET", "POST", "dynamic", "maxDuration", "runtime"]);
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.maxDuration).toBe(60);
  });
});

describe("refresh-pages: the work", () => {
  it("asks for the last 26 hours, from the first name on", async () => {
    await run("GET", "cron-secret");
    expect(state.calls).toEqual([{ name: "pages_due_refresh", args: { since: "2026-12-05T10:01:00.000Z", until: "2026-12-06T12:01:00.000Z", after: "" } }]);
  });

  it("drops the three fictional routes as pages", async () => {
    await run("GET", "cron-secret");
    expect(state.revalidated).toEqual(FICTIONAL);
  });

  it("drops the page of each valid name, under every key of it (ADR 0124), and nothing for a name that is not an address", async () => {
    state.answers = [page([{ username: "anna" }, { username: "Bad Name" }, { username: "bert" }, { username: "ab" }, { username: "../etc" }, { username: "-zed" }, { username: "zora" }])];
    expect(await run("GET", "cron-secret")).toMatchObject({ status: 200, body: { ok: true, pages: 3, capped: false } });
    // The page only: no link preview, media kit or project paths (they draw no shows). Once in each language and
    // ranking the proxy asks for: the plain key, "anna~en", "anna~~ar-de" and the rest.
    const keyed = (name: string) => creatorKeys(name).map((key) => ({ path: `/u/${key}`, type: undefined }));
    expect(state.revalidated).toEqual([...FICTIONAL, ...keyed("anna"), ...keyed("bert"), ...keyed("zora")]);
    expect(keyed("anna")[0]?.path).toBe("/u/anna");
    expect(keyed("anna")).toContainEqual({ path: "/u/anna~en", type: undefined });
    expect(keyed("anna")).toContainEqual({ path: "/u/anna~~ar-de", type: undefined });
  });

  it("reads the next 1000 names after the last name of a full page, and stops at a short page", async () => {
    const first = names(1000, "a");
    state.answers = [page(first), page(names(3, "b"))];
    expect(await run("GET", "cron-secret")).toMatchObject({ status: 200, body: { ok: true, pages: 1003, capped: false } });
    expect(state.calls).toHaveLength(2);
    expect(state.calls[1]?.args).toEqual({ since: "2026-12-05T10:01:00.000Z", until: "2026-12-06T12:01:00.000Z", after: "a0999" });
    expect(userPaths()).toHaveLength(1003 * creatorKeys("a").length);
    expect(new Set(userPaths().map((entry) => entry.path)).size).toBe(1003 * creatorKeys("a").length);
  });

  it("keeps the cursor on the database's last name even when that name is skipped", async () => {
    state.answers = [page([...names(999, "a"), { username: "Zz" }]), page([])];
    expect(await run("GET", "cron-secret")).toMatchObject({ status: 200, body: { ok: true, pages: 999, capped: false } });
    expect(state.calls.map((call) => call.args.after)).toEqual(["", "Zz"]);
  });

  it("stops after a full page once 45 seconds have passed, and says it was capped", async () => {
    state.rpcTakes = 45_001;
    state.answers = [page(names(1000)), page(names(5, "late"))];
    expect(await run("GET", "cron-secret")).toMatchObject({ status: 200, store: "no-store", body: { ok: true, pages: 1000, capped: true } });
    expect(state.calls).toHaveLength(1);
    expect(state.answers).toHaveLength(1);
  });

  it("goes on while the budget lasts", async () => {
    state.rpcTakes = 20_000;
    state.answers = [page(names(1000, "a")), page(names(1000, "b")), page(names(1000, "c"))];
    // 20 s after the first page, 40 s after the second: both below 45 s; 60 s after the third.
    expect(await run("GET", "cron-secret")).toMatchObject({ body: { ok: true, pages: 3000, capped: true } });
    expect(state.calls.map((call) => call.args.after)).toEqual(["", "a0999", "b0999"]);
  });

  it("skips the creator part with a 200 while the database lacks pages_due_refresh", async () => {
    state.answers = [{ data: null, error: { code: "PGRST202", message: "Could not find the function public.pages_due_refresh(after, since, until) in the schema cache" } }];
    expect(await run("GET", "cron-secret")).toEqual({
      status: 200,
      store: "no-store",
      text: JSON.stringify({ ok: true, pages: 0, capped: false, creators: "skipped" }),
      body: { ok: true, pages: 0, capped: false, creators: "skipped" },
    });
    expect(state.revalidated).toEqual(FICTIONAL);

    state.answers = [{ data: null, error: { code: "42883", message: "function public.pages_due_refresh does not exist" } }];
    expect(await run("POST", "maint-secret")).toMatchObject({ status: 200, body: { ok: true, pages: 0, capped: false, creators: "skipped" } });
  });

  it("answers 500 for any other database error, and when the call throws", async () => {
    state.answers = [{ data: null, error: { code: "P0001", message: "linkyo:window" } }];
    expect(await run("GET", "cron-secret")).toEqual({ status: 500, store: "no-store", text: JSON.stringify({ ok: false }), body: { ok: false } });

    state.answers = [page(names(1000)), { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }];
    expect(await run("GET", "cron-secret")).toMatchObject({ status: 500, store: "no-store", body: { ok: false } });

    state.answers = [new Error("fetch failed")];
    expect(await run("POST", "maint-secret")).toMatchObject({ status: 500, store: "no-store", body: { ok: false } });
  });

  it("in demo mode drops the fictional routes only, without asking the database", async () => {
    state.enabled = false;
    expect(await run("GET", "cron-secret")).toEqual({
      status: 200,
      store: "no-store",
      text: JSON.stringify({ ok: true, pages: 0, capped: false }),
      body: { ok: true, pages: 0, capped: false },
    });
    expect(state.calls).toEqual([]);
    expect(state.revalidated).toEqual(FICTIONAL);
  });
});
