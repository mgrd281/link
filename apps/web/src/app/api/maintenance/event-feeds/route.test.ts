import type { FeedShow } from "@linkyo/blocks/event-feeds";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Provider from "@/features/event-feeds/server/provider";
import type { FeedProvider } from "@/features/event-feeds/server/provider";

/**
 * /api/maintenance/event-feeds (ADR 0104, spec §5.4 and §5.5): MAINTENANCE_SECRET or CRON_SECRET, real accounts and
 * the feature on, or a 404; one run of the job with its counts; a database without the migration is skipped with a
 * 200; any other database error is a 500. The job itself is sync.test.ts's; here the database and the provider are
 * fakes and the global fetch throws.
 */

const SHOW: FeedShow = { id: "Z7Tf00001", date: "2027-05-14", city: "Leipzig", venue: "Werk 2", url: "https://www.ticketmaster.de/event/Z7Tf00001", status: "onsale" };

interface Failure {
  code: string;
  message: string;
}
interface State {
  enabled: boolean;
  /** The answers of event_feeds_claim, one per call; afterwards an empty chunk. */
  claims: { data: unknown; error: Failure | null }[];
  store: boolean | null;
  rpc: { name: string; args: Record<string, unknown> }[];
  revalidated: string[];
  provider: FeedProvider | null;
}

const state = vi.hoisted((): State => ({ enabled: true, claims: [], store: true, rpc: [], revalidated: [], provider: null }));

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
}));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => state.revalidated.push(path), revalidateTag: () => undefined }));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      state.rpc.push({ name, args });
      switch (name) {
        case "event_feeds_claim":
          return Promise.resolve(state.claims.shift() ?? { data: [], error: null });
        case "event_feed_quota_take":
          return Promise.resolve({ data: "ok", error: null });
        case "event_feed_store":
          return Promise.resolve({ data: state.store, error: null });
        default:
          return Promise.resolve({ data: null, error: null });
      }
    },
  }),
}));
vi.mock("@/features/event-feeds/server/provider", async (importOriginal) => ({
  ...(await importOriginal<typeof Provider>()),
  providerFor: () => state.provider,
}));

const route = await import("./route");

const claimed = (n: number, username: string) => ({
  feed: `6b1f0d2e-aaaa-4bbb-8ccc-00000000000${String(n)}`,
  claim: `6b1f0d2e-bbbb-4bbb-8ccc-00000000000${String(n)}`,
  username,
  provider: "ticketmaster",
  external_id: `K8vZ9Tf000${String(n)}`,
  fail_count: 0,
});

const fakeProvider = (): FeedProvider => ({
  id: "ticketmaster",
  search: () => Promise.reject(new Error("the job never searches")),
  artist: () => Promise.reject(new Error("the job never reads an artist")),
  shows: () => Promise.resolve({ items: [SHOW], total: 1 }),
  fromLink: () => null,
  linkMatch: () => null,
});

const request = (method: "GET" | "POST", token?: string) =>
  new Request("http://localhost/api/maintenance/event-feeds", { method, headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });

async function call(method: "GET" | "POST", token?: string) {
  const response = await route[method](request(method, token));
  const text = await response.text();
  return { status: response.status, store: response.headers.get("cache-control"), text, body: text ? (JSON.parse(text) as unknown) : null };
}
const NOTHING = { status: 404, store: "no-store", text: "", body: null };

let warnings: unknown[][] = [];
let errors: unknown[][] = [];

beforeEach(() => {
  vi.stubGlobal("fetch", () => {
    throw new Error("a test reached the global fetch");
  });
  vi.stubEnv("MAINTENANCE_SECRET", "maint-secret");
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.stubEnv("TICKETMASTER_API_KEY", "tm-route-test");
  vi.stubEnv("TICKETMASTER_API_BASE", "");
  warnings = [];
  errors = [];
  vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
    warnings.push(args);
  });
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args);
  });
  Object.assign(state, { enabled: true, claims: [], store: true, rpc: [], revalidated: [], provider: fakeProvider() } satisfies State);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("event-feeds job: who may call it", () => {
  it("answers 404 with an empty body without a bearer, with a wrong one, or while the secrets are empty", async () => {
    expect(await call("GET")).toEqual(NOTHING);
    expect(await call("POST", "wrong")).toEqual(NOTHING);
    vi.stubEnv("MAINTENANCE_SECRET", "");
    vi.stubEnv("CRON_SECRET", "");
    expect(await call("GET", "")).toEqual(NOTHING);
    expect(await call("GET", "anything")).toEqual(NOTHING);
    expect(state.rpc).toEqual([]);
  });

  it("answers 404 in a demo build, without the key, and with a base address it refuses", async () => {
    state.enabled = false;
    expect(await call("GET", "cron-secret")).toEqual(NOTHING);
    state.enabled = true;
    vi.stubEnv("TICKETMASTER_API_KEY", "");
    expect(await call("GET", "cron-secret")).toEqual(NOTHING);
    vi.stubEnv("TICKETMASTER_API_KEY", "tm-route-test");
    vi.stubEnv("TICKETMASTER_API_BASE", "https://tickets.example.com/discovery/v2");
    expect(await call("POST", "maint-secret")).toEqual(NOTHING);
    expect(state.rpc).toEqual([]);
  });

  it("runs for GET with CRON_SECRET (Vercel Cron) and for POST with MAINTENANCE_SECRET (manual)", async () => {
    const empty = { ok: true, claimed: 0, synced: 0, changed: 0, failed: 0, skipped: 0, quota: false };
    expect(await call("GET", "cron-secret")).toMatchObject({ status: 200, store: "no-store", body: empty });
    expect(await call("POST", "maint-secret")).toMatchObject({ status: 200, store: "no-store", body: empty });
  });

  it("exports only what Next allows a route to export, with a 60-second limit", () => {
    expect(Object.keys(route).sort()).toEqual(["GET", "POST", "dynamic", "maxDuration", "runtime"]);
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.maxDuration).toBe(60);
  });
});

describe("event-feeds job: the run", () => {
  it("syncs the due feeds, answers the counts and drops the pages whose shows changed", async () => {
    state.claims = [{ data: [claimed(1, "anna"), claimed(2, "bert")], error: null }];
    const answer = await call("GET", "cron-secret");
    expect(answer).toMatchObject({ status: 200, body: { ok: true, claimed: 2, synced: 2, changed: 2, failed: 0, skipped: 0, quota: false } });
    expect(state.rpc.filter((entry) => entry.name === "event_feeds_claim").map((entry) => entry.args)).toEqual([
      { max_feeds: 12, lease_seconds: 300 },
      { max_feeds: 12, lease_seconds: 300 },
    ]);
    expect(state.revalidated).toEqual(expect.arrayContaining(["/u/anna", "/u/bert"]));
  });

  it("drops no page when nothing changed", async () => {
    state.claims = [{ data: [claimed(1, "anna")], error: null }];
    state.store = false;
    expect(await call("GET", "cron-secret")).toMatchObject({ status: 200, body: { claimed: 1, synced: 1, changed: 0 } });
    expect(state.revalidated).toEqual([]);
  });

  it("is skipped with a 200 and one warning while the database lacks the migration", async () => {
    for (const failure of [
      { code: "PGRST202", message: "Could not find the function public.event_feeds_claim(lease_seconds, max_feeds) in the schema cache" },
      { code: "PGRST205", message: "Could not find the table 'public.event_feeds' in the schema cache" },
      { code: "42883", message: "function public.event_feeds_claim(integer, integer) does not exist" },
    ]) {
      warnings = [];
      state.claims = [{ data: null, error: failure }];
      expect(await call("GET", "cron-secret")).toMatchObject({ status: 200, store: "no-store", body: { ok: true, skipped: "migration" } });
      expect(warnings).toEqual([["event_feeds_migration_missing"]]);
    }
    expect(state.revalidated).toEqual([]);
  });

  it("answers 500 on any other database error of the first claim", async () => {
    state.claims = [{ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }];
    expect(await call("GET", "cron-secret")).toEqual({ status: 500, store: "no-store", text: '{"ok":false}', body: { ok: false } });
    expect(warnings).toEqual([]);
  });

  it("logs nothing about the key, an account or a feed", async () => {
    state.claims = [{ data: [claimed(1, "anna")], error: null }];
    state.provider = { ...fakeProvider(), shows: () => Promise.reject(new (class extends Error {})("tm-route-test")) };
    await call("GET", "cron-secret");
    const logged = JSON.stringify([warnings, errors]);
    expect(logged).not.toContain("tm-route-test");
    expect(logged).not.toContain("anna");
    expect(logged).not.toContain("K8vZ9Tf0001");
  });
});
