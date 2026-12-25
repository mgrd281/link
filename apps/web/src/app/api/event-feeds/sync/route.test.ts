import type { FeedShow } from "@linkyo/blocks/event-feeds";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Provider from "@/features/event-feeds/server/provider";
import type { FeedProvider, FeedShows } from "@/features/event-feeds/server/provider";
import type { FeedArtist } from "@/features/event-feeds/types";

/**
 * POST /api/event-feeds/sync (ADR 0104, spec §5.4): "update now" and the refresh on open. The claim and its refusals,
 * the share each reason draws on, the provider's answers, the store and the lost claim. The provider and the database
 * are fakes; the global fetch throws.
 */

const OWNER = "0f4c5a3e-1111-4222-8333-444455556666";
const FEED = "6b1f0d2e-aaaa-4bbb-8ccc-000000000001";
const CLAIM = "6b1f0d2e-aaaa-4bbb-8ccc-000000000002";
const ID = "K8vZ9Tf0001";
const SHOW: FeedShow = { id: "Z7Tf00001", date: "2027-05-14", time: "20:00", city: "Leipzig", venue: "Werk 2", country: "DE", url: "https://www.ticketmaster.de/event/Z7Tf00001", status: "onsale" };
const ROW = { provider: "ticketmaster", external_id: ID, name: "Nachtfalter", url: null, items: [SHOW], upstream_total: 1, status: "ok", last_error: null, synced_at: "2027-03-01T12:00:00+00:00" };
const FEED_STATE = { provider: "ticketmaster", id: ID, name: "Nachtfalter", url: null, items: [SHOW], total: 1, status: "ok", lastError: null, syncedAt: "2027-03-01T12:00:00.000Z", fresh: [] };

interface Failure {
  code: string;
  message: string;
}
interface Answer {
  data: unknown;
  error: Failure | null;
}
interface State {
  enabled: boolean;
  claim: Answer;
  /** One answer for every take, or one per take in turn (the last one stays). */
  quota: Answer | Answer[];
  store: Answer;
  failed: Answer;
  row: Answer;
  /** The user client's read of event_feed_seen (the new shows). */
  seen: Answer;
  shows: FeedShows | null | Error;
  artist: FeedArtist | null | Error;
  log: string[];
  rpc: { client: string; name: string; args: Record<string, unknown> }[];
  revalidated: string[];
  provider: FeedProvider | null;
}

const state = vi.hoisted(
  (): State => ({
    enabled: true,
    claim: { data: null, error: null },
    quota: { data: "ok", error: null },
    store: { data: true, error: null },
    failed: { data: null, error: null },
    row: { data: null, error: null },
    seen: { data: [], error: null },
    shows: null,
    artist: null,
    log: [],
    rpc: [],
    revalidated: [],
    provider: null,
  }),
);

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
}));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => state.revalidated.push(path), revalidateTag: () => undefined }));

const ANSWERS: Record<string, keyof State> = { event_feed_claim_one: "claim", event_feed_quota_take: "quota", event_feed_store: "store", event_feed_failed: "failed" };

function client(kind: "user" | "service") {
  return {
    rpc: (name: string, args: Record<string, unknown>) => {
      state.rpc.push({ client: kind, name, args });
      state.log.push(`${kind} rpc ${name}${name === "event_feed_failed" ? ` ${String(args.code)}` : ""}`);
      const key = ANSWERS[name];
      const given = key ? state[key] : { data: null, error: { code: "PGRST202", message: `unexpected ${name}` } };
      return Promise.resolve(Array.isArray(given) ? (given.length > 1 ? given.shift() : given[0]) : given);
    },
    from: (table: string) => {
      const reads: string[] = [];
      const chain = {
        select: (columns: string) => {
          reads.push(`select ${columns}`);
          return chain;
        },
        eq: (column: string, value: unknown) => {
          reads.push(`eq ${column} ${String(value)}`);
          return chain;
        },
        maybeSingle: () => {
          state.log.push(`${kind} from ${table} ${reads.join(" ")}`);
          return Promise.resolve(state.row);
        },
        gte: (column: string, value: unknown) => {
          reads.push(`gte ${column} ${String(value)}`);
          state.log.push(`${kind} from ${table} ${reads.join(" ")}`);
          return Promise.resolve(state.seen);
        },
      };
      return chain;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ serviceSupabase: () => client("service") }));
vi.mock("@/lib/server/user", () => ({
  requireUser: (request: Request) =>
    Promise.resolve(
      request.headers.get("authorization") === "Bearer session"
        ? { user: { id: OWNER, email: "mira@example.com" }, db: client("user") }
        : Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } }),
    ),
}));
vi.mock("@/features/event-feeds/server/provider", async (importOriginal) => ({
  ...(await importOriginal<typeof Provider>()),
  providerFor: () => state.provider,
}));

const { FeedUnavailable } = await import("@/features/event-feeds/server/provider");
const route = await import("./route");

const fakeProvider = (): FeedProvider => ({
  id: "ticketmaster",
  search: () => Promise.reject(new Error("sync never searches")),
  artist: (id) => {
    state.log.push(`provider artist ${id}`);
    return state.artist instanceof Error ? Promise.reject(state.artist) : Promise.resolve(state.artist);
  },
  shows: (id) => {
    state.log.push(`provider shows ${id}`);
    return state.shows instanceof Error ? Promise.reject(state.shows) : Promise.resolve(state.shows);
  },
  fromLink: () => null,
  linkMatch: () => null,
});

const sync = (body: unknown, { token = "session", raw }: { token?: string | null; raw?: string | undefined } = {}) =>
  route.POST(
    new Request("http://localhost/api/event-feeds/sync", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: raw ?? JSON.stringify(body),
    }),
  );
const BUTTON = { provider: "ticketmaster", id: ID, reason: "button" };
const OPEN = { ...BUTTON, reason: "open" };

const expectRefusal = async (response: Response, status: number, body: object) => {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ ok: false, ...body });
};

beforeEach(() => {
  vi.stubGlobal("fetch", () => {
    throw new Error("a test reached the global fetch");
  });
  vi.stubEnv("TICKETMASTER_API_KEY", "tm-route-test");
  vi.stubEnv("TICKETMASTER_API_BASE", "");
  Object.assign(state, {
    enabled: true,
    claim: { data: { feed: FEED, claim: CLAIM, username: "mira" }, error: null },
    quota: { data: "ok", error: null },
    store: { data: true, error: null },
    failed: { data: null, error: null },
    row: { data: ROW, error: null },
    seen: { data: [], error: null },
    shows: { items: [SHOW], total: 1 },
    artist: new Error("read only when the provider lists no shows"),
    log: [],
    rpc: [],
    revalidated: [],
    provider: fakeProvider(),
  } satisfies State);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/event-feeds/sync: before the provider", () => {
  it("is not there in a demo build, and answers 401 without a session", async () => {
    state.enabled = false;
    expect((await sync(BUTTON)).status).toBe(404);
    state.enabled = true;
    expect((await sync(BUTTON, { token: null })).status).toBe(401);
    expect(state.log).toEqual([]);
  });

  it("answers 400 invalid for a body that is no JSON or of another shape", async () => {
    for (const request of [{ raw: "[" }, { body: { provider: "ticketmaster", id: ID } }, { body: { ...BUTTON, reason: "always" } }, { body: { ...BUTTON, id: "a b" } }, { body: { ...BUTTON, account: OWNER } }]) {
      await expectRefusal(await sync(request.body, { raw: request.raw }), 400, { error: "invalid" });
    }
    expect(state.log).toEqual([]);
  });

  it("answers 503 unavailable without the key", async () => {
    vi.stubEnv("TICKETMASTER_API_KEY", "");
    await expectRefusal(await sync(BUTTON), 503, { error: "unavailable" });
    expect(state.log).toEqual([]);
  });

  it("claims the account's own feed, at most once per 5 minutes, leased for a minute", async () => {
    await sync(BUTTON);
    expect(state.rpc[0]).toEqual({ client: "service", name: "event_feed_claim_one", args: { account: OWNER, feed_provider: "ticketmaster", feed_id: ID, min_gap_seconds: 300, lease_seconds: 60 } });
  });

  it("answers 404 notFound when the account has no such feed", async () => {
    state.claim = { data: { error: "notFound" }, error: null };
    await expectRefusal(await sync(BUTTON), 404, { error: "notFound" });
    expect(state.log).toEqual(["service rpc event_feed_claim_one"]);
  });

  it("answers 403 inactive for a suspended account, and takes no quota and calls no provider", async () => {
    state.claim = { data: { error: "inactive" }, error: null };
    await expectRefusal(await sync(BUTTON), 403, { error: "inactive" });
    expect(state.log).toEqual(["service rpc event_feed_claim_one"]);
  });

  it("answers 429 tooSoon and busy with Retry-After and retryAfter", async () => {
    for (const error of ["tooSoon", "busy"] as const) {
      state.claim = { data: { error, retryAfter: 217 }, error: null };
      const response = await sync(BUTTON);
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("217");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: false, error, retryAfter: 217 });
    }
    expect(state.log.every((entry) => entry === "service rpc event_feed_claim_one")).toBe(true);
  });

  it("takes from the interactive share on a press and from the sync share on open, with the account's day", async () => {
    await sync(BUTTON);
    await sync(OPEN);
    expect(state.rpc.filter((call) => call.name === "event_feed_quota_take").map((call) => call.args)).toEqual([
      { wanted: 1, share: "interactive", cap: 500, account: OWNER, account_cap: 100 },
      { wanted: 1, share: "sync", cap: 4000, account: OWNER, account_cap: 100 },
    ]);
  });

  it("answers 503 quota and 429 accountQuota as the quota take refuses, and calls no provider", async () => {
    state.quota = { data: "quota", error: null };
    await expectRefusal(await sync(BUTTON), 503, { error: "quota" });
    state.quota = { data: "accountQuota", error: null };
    const refused = await sync(OPEN);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await refused.json()).toMatchObject({ ok: false, error: "accountQuota" });
    expect(state.log.filter((entry) => entry.startsWith("provider"))).toEqual([]);
  });

  it("answers 503 unavailable when the claim or the quota function is missing (PGRST202 or PGRST205), else 502", async () => {
    for (const code of ["PGRST202", "PGRST205"]) {
      state.claim = { data: null, error: { code, message: "Could not find the function public.event_feed_claim_one" } };
      await expectRefusal(await sync(BUTTON), 503, { error: "unavailable" });
      state.claim = { data: { feed: FEED, claim: CLAIM, username: "mira" }, error: null };
      state.quota = { data: null, error: { code, message: "Could not find the function public.event_feed_quota_take" } };
      await expectRefusal(await sync(BUTTON), 503, { error: "unavailable" });
      state.quota = { data: "ok", error: null };
    }
    state.claim = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
    await expectRefusal(await sync(BUTTON), 502, { error: "failed" });
    state.claim = { data: { something: "else" }, error: null };
    await expectRefusal(await sync(BUTTON), 502, { error: "failed" });
  });
});

describe("POST /api/event-feeds/sync: the provider and the store", () => {
  it("stores the shows under the claim, drops the page when they changed, and answers the feed as the account reads it", async () => {
    const response = await sync(BUTTON);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, feed: FEED_STATE, changed: true });
    expect(state.log.slice(0, -1)).toEqual([
      "service rpc event_feed_claim_one",
      "service rpc event_feed_quota_take",
      `provider shows ${ID}`,
      "service rpc event_feed_store",
      `user from event_feeds select provider, external_id, name, url, items, upstream_total, status, last_error, synced_at eq id ${FEED}`,
    ]);
    // The new shows, read as the account (the time bound is checked below).
    expect(state.log.at(-1)).toMatch(
      new RegExp(String.raw`^user from event_feed_seen select show_id, event_feeds!inner\(provider, external_id\) eq event_feeds\.profile_id ${OWNER} eq at_connect false gte first_seen_at \d{4}-\d{2}-\d{2}T[\d:.]+Z$`),
    );
    expect(state.rpc.find((call) => call.name === "event_feed_store")?.args).toMatchObject({ feed: FEED, feed_claim: CLAIM, feed_items: [SHOW], feed_total: 1, interval_hours: 6 });
    expect(state.revalidated).toContain("/u/mira");
  });

  it("answers the feed's new shows after the read, as the account reads them, and [] without the table", async () => {
    const LATER = { ...SHOW, id: "Z7Tf00002", date: "2027-06-01" };
    state.row = { data: { ...ROW, items: [SHOW, LATER], upstream_total: 2 }, error: null };
    state.seen = { data: [{ show_id: LATER.id, event_feeds: { provider: "ticketmaster", external_id: ID } }], error: null };
    const before = Date.now();
    expect(await (await sync(BUTTON)).json()).toEqual({ ok: true, feed: { ...FEED_STATE, items: [SHOW, LATER], total: 2, fresh: [LATER.id] }, changed: true });
    const since = Date.parse(String(state.log.at(-1)?.split(" ").at(-1)));
    expect(since).toBeGreaterThanOrEqual(before - 7 * 86_400_000 - 1_000);
    expect(since).toBeLessThanOrEqual(Date.now() - 7 * 86_400_000);
    state.seen = { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.event_feed_seen' in the schema cache" } };
    expect(await (await sync(BUTTON)).json()).toEqual({ ok: true, feed: { ...FEED_STATE, items: [SHOW, LATER], total: 2 }, changed: true });
  });

  it("answers changed false and drops nothing when the shows are the same", async () => {
    state.store = { data: false, error: null };
    expect(await (await sync(BUTTON)).json()).toEqual({ ok: true, feed: FEED_STATE, changed: false });
    expect(state.revalidated).toEqual([]);
  });

  it("answers 429 busy when the claim was lost meanwhile, and drops nothing", async () => {
    state.store = { data: null, error: null };
    const response = await sync(BUTTON);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ ok: false, error: "busy", retryAfter: 60 });
    expect(state.revalidated).toEqual([]);
  });

  it("records a provider failure and answers 502 failed", async () => {
    for (const code of ["rateLimited", "timeout", "upstream", "unauthorized"] as const) {
      state.log = [];
      state.shows = new FeedUnavailable(code);
      await expectRefusal(await sync(BUTTON), 502, { error: "failed" });
      expect(state.log.at(-1)).toBe(`service rpc event_feed_failed ${code}`);
    }
    expect(state.revalidated).toEqual([]);
  });

  it("records an artist the provider no longer knows and answers the feed, now gone, as changed", async () => {
    state.shows = null;
    state.row = { data: { ...ROW, items: [], status: "gone", last_error: "notFound" }, error: null };
    const response = await sync(BUTTON);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, feed: { ...FEED_STATE, items: [], status: "gone", lastError: "notFound" }, changed: true });
    expect(state.log).toContain("service rpc event_feed_failed notFound");
    expect(state.rpc.some((call) => call.name === "event_feed_store")).toBe(false);
    expect(state.revalidated).toContain("/u/mira");
  });

  it("asks whether the artist still exists when the provider lists no shows at all: unknown, it is recorded as gone", async () => {
    // The Discovery API answers an unknown artist's events with an empty page (200); only the lookup answers 404.
    state.shows = { items: [], total: 0 };
    state.artist = null;
    state.row = { data: { ...ROW, items: [], status: "gone", last_error: "notFound" }, error: null };
    const response = await sync(BUTTON);
    expect(await response.json()).toEqual({ ok: true, feed: { ...FEED_STATE, items: [], status: "gone", lastError: "notFound" }, changed: true });
    expect(state.log.slice(0, 6)).toEqual([
      "service rpc event_feed_claim_one",
      "service rpc event_feed_quota_take",
      `provider shows ${ID}`,
      "service rpc event_feed_quota_take",
      `provider artist ${ID}`,
      "service rpc event_feed_failed notFound",
    ]);
    // Both calls from the same share and the account's day.
    const takes = state.rpc.filter((call) => call.name === "event_feed_quota_take").map((call) => call.args);
    expect(takes).toEqual([
      { wanted: 1, share: "interactive", cap: 500, account: OWNER, account_cap: 100 },
      { wanted: 1, share: "interactive", cap: 500, account: OWNER, account_cap: 100 },
    ]);
    expect(state.rpc.some((call) => call.name === "event_feed_store")).toBe(false);
  });

  it("stores the empty list when the artist is still known, when the second call has no quota, or when the lookup fails", async () => {
    const empty = { items: [], total: 0 };
    const known: FeedArtist = { provider: "ticketmaster", id: ID, name: "Nachtfalter", url: null, genre: null, upcoming: 0 };
    for (const [artist, quota, looked] of [
      [known, { data: "ok", error: null }, true],
      [null, { data: "quota", error: null }, false],
      [null, { data: "accountQuota", error: null }, false],
      [new FeedUnavailable("timeout"), { data: "ok", error: null }, true],
    ] as const) {
      Object.assign(state, { shows: empty, artist, quota: [{ data: "ok", error: null }, quota], log: [], rpc: [], store: { data: true, error: null } });
      const response = await sync(OPEN);
      expect(response.status).toBe(200);
      expect(state.rpc.find((call) => call.name === "event_feed_store")?.args).toMatchObject({ feed_items: [], feed_total: 0 });
      expect(state.log.includes(`provider artist ${ID}`)).toBe(looked);
      expect(state.log.some((entry) => entry.startsWith("service rpc event_feed_failed"))).toBe(false);
    }
  });

  it("never asks about the artist when the provider lists shows, or counts some it did not send", async () => {
    state.shows = { items: [], total: 3 };
    expect((await sync(BUTTON)).status).toBe(200);
    expect(state.log).not.toContain(`provider artist ${ID}`);
    expect(state.rpc.filter((call) => call.name === "event_feed_quota_take")).toHaveLength(1);
  });

  it("answers 503 unavailable when the store is missing, and 502 when it fails otherwise", async () => {
    state.store = { data: null, error: { code: "PGRST202", message: "Could not find the function public.event_feed_store" } };
    await expectRefusal(await sync(BUTTON), 503, { error: "unavailable" });
    state.store = { data: null, error: { code: "40001", message: "could not serialize access" } };
    await expectRefusal(await sync(BUTTON), 502, { error: "failed" });
  });
});
