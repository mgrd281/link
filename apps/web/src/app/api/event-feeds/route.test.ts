import type { FeedShow } from "@linkyo/blocks/event-feeds";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Provider from "@/features/event-feeds/server/provider";
import type { FeedProvider, FeedShows } from "@/features/event-feeds/server/provider";
import type { FeedArtist } from "@/features/event-feeds/types";

/**
 * /api/event-feeds (ADR 0104, spec §5.4): GET lists the account's connected artists, read as the account; POST
 * connects one: the body, the limits, the quota, the provider's answers and the database's, and that
 * event_feed_connect runs on the service client for the verified account. The provider and the database are fakes;
 * the global fetch throws.
 */

const OWNER = "0f4c5a3e-1111-4222-8333-444455556666";
const SHOW: FeedShow = { id: "Z7Tf00001", date: "2027-05-14", time: "20:00", city: "Leipzig", venue: "Werk 2", country: "DE", url: "https://www.ticketmaster.de/event/Z7Tf00001", status: "onsale" };
const ARTIST: FeedArtist = { provider: "ticketmaster", id: "K8vZ9Tf0001", name: "Nachtfalter", url: "https://www.ticketmaster.com/nachtfalter-tickets/artist/1000001", genre: "Rock", upcoming: 1 };
const SHOWS: FeedShows = { items: [SHOW], total: 1 };
const CONNECTED = { provider: "ticketmaster", id: ARTIST.id, name: ARTIST.name, url: ARTIST.url, items: [SHOW], total: 1, status: "ok", lastError: null, syncedAt: "2027-03-01T12:00:00.123456+00:00" };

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
  /** The user client's read of event_feeds. */
  rows: Answer;
  /** The user client's read of event_feed_seen (the new shows). */
  seen: Answer;
  quota: Answer;
  connect: Answer;
  artist: FeedArtist | null | Error;
  shows: FeedShows | null | Error;
  /** Every database call and provider call, in order. */
  log: string[];
  rpc: { client: "user" | "service"; name: string; args: Record<string, unknown> }[];
  revalidated: string[];
  provider: FeedProvider | null;
}

const state = vi.hoisted(
  (): State => ({
    enabled: true,
    rows: { data: [], error: null },
    seen: { data: [], error: null },
    quota: { data: "ok", error: null },
    connect: { data: null, error: null },
    artist: null,
    shows: null,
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

function client(kind: "user" | "service") {
  return {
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
        order: (column: string) => {
          reads.push(`order ${column}`);
          state.log.push(`${kind} from ${table} ${reads.join(" ")}`);
          return Promise.resolve(state.rows);
        },
        gte: (column: string, value: unknown) => {
          reads.push(`gte ${column} ${String(value)}`);
          state.log.push(`${kind} from ${table} ${reads.join(" ")}`);
          return Promise.resolve(state.seen);
        },
        maybeSingle: () => {
          state.log.push(`${kind} from ${table} ${reads.join(" ")}`);
          return Promise.resolve(table === "profiles" ? { data: { username: "mira" }, error: null } : { data: null, error: null });
        },
      };
      return chain;
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      state.rpc.push({ client: kind, name, args });
      state.log.push(`${kind} rpc ${name}`);
      if (name === "event_feed_quota_take") return Promise.resolve(state.quota);
      if (name === "event_feed_connect") return Promise.resolve(state.connect);
      return Promise.resolve({ data: null, error: { code: "PGRST202", message: `unexpected ${name}` } });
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

const settle = <T>(value: T | Error): Promise<T> => (value instanceof Error ? Promise.reject(value) : Promise.resolve(value));
const fakeProvider = (): FeedProvider => ({
  id: "ticketmaster",
  search: () => Promise.reject(new Error("connect never searches")),
  artist: (id) => {
    state.log.push(`provider artist ${id}`);
    return settle(state.artist);
  },
  shows: (id) => {
    state.log.push(`provider shows ${id}`);
    return settle(state.shows);
  },
  fromLink: () => null,
  linkMatch: () => null,
});

const headers = (token: string | null, from?: string) => ({ "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(from ? { "x-forwarded-for": from } : {}) });
const list = (token: string | null = "session") => route.GET(new Request("http://localhost/api/event-feeds", { headers: headers(token) }));
const connect = (body: unknown, { token = "session", raw, from }: { token?: string | null; raw?: string | undefined; from?: string } = {}) =>
  route.POST(new Request("http://localhost/api/event-feeds", { method: "POST", headers: headers(token, from), body: raw ?? JSON.stringify(body) }));
const BODY = { provider: "ticketmaster", id: ARTIST.id };
/** The read of the account's new shows, as the account: first seen after the connect, in the last 7 days. */
const seenRead = () =>
  `user from event_feed_seen select show_id, event_feeds!inner(provider, external_id) eq event_feeds.profile_id ${OWNER} eq at_connect false gte first_seen_at ${new Date(Date.now() - 7 * 86_400_000).toISOString()}`;
const seenRow = (show: string, artist = ARTIST.id) => ({ show_id: show, event_feeds: { provider: "ticketmaster", external_id: artist } });

const expectRefusal = async (response: Response, status: number, body: object) => {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ ok: false, ...body });
};

let run = 0;
beforeEach(() => {
  // The limits count in memory and per hour: each test starts in its own window.
  run += 1;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2027-03-01T08:00:00Z") + run * 2 * 3_600_000);
  vi.stubGlobal("fetch", () => {
    throw new Error("a test reached the global fetch");
  });
  vi.stubEnv("TICKETMASTER_API_KEY", "tm-route-test");
  vi.stubEnv("TICKETMASTER_API_BASE", "");
  Object.assign(state, {
    enabled: true,
    rows: { data: [], error: null },
    seen: { data: [], error: null },
    quota: { data: "ok", error: null },
    connect: { data: CONNECTED, error: null },
    artist: ARTIST,
    shows: SHOWS,
    log: [],
    rpc: [],
    revalidated: [],
    provider: fakeProvider(),
  } satisfies State);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /api/event-feeds", () => {
  it("is not there in a demo build", async () => {
    state.enabled = false;
    const response = await list();
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
  });

  it("answers 401 without a session", async () => {
    expect((await list(null)).status).toBe(401);
    expect(state.log).toEqual([]);
  });

  it("reads the account's feeds as the account, the granted columns only, and drops a row that does not parse", async () => {
    state.rows = {
      data: [
        { provider: "ticketmaster", external_id: ARTIST.id, name: ARTIST.name, url: ARTIST.url, items: [SHOW], upstream_total: 1, status: "ok", last_error: null, synced_at: "2027-03-01T12:00:00+00:00" },
        { provider: "eventim", external_id: "x", name: "Other", url: null, items: [], upstream_total: null, status: "ok", last_error: null, synced_at: null },
      ],
      error: null,
    };
    const response = await list();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      ok: true,
      available: true,
      feeds: [{ provider: "ticketmaster", id: ARTIST.id, name: ARTIST.name, url: ARTIST.url, items: [SHOW], total: 1, status: "ok", lastError: null, syncedAt: "2027-03-01T12:00:00.000Z", fresh: [] }],
    });
    expect(state.log).toEqual([`user from event_feeds select provider, external_id, name, url, items, upstream_total, status, last_error, synced_at eq profile_id ${OWNER} order created_at`, seenRead()]);
  });

  it("marks each feed's new shows, read as the account, only among the shows it lists", async () => {
    const SECOND = { ...SHOW, id: "Z7Tf00002", date: "2027-06-01" };
    state.rows = {
      data: [{ provider: "ticketmaster", external_id: ARTIST.id, name: ARTIST.name, url: null, items: [SHOW, SECOND], upstream_total: 2, status: "ok", last_error: null, synced_at: null }],
      error: null,
    };
    state.seen = { data: [seenRow(SECOND.id), seenRow("Z7Tf00099"), seenRow(SHOW.id, "K8vZ9Tf0002")], error: null };
    const body = (await (await list()).json()) as { feeds: { fresh: string[] }[] };
    expect(body.feeds.map((feed) => feed.fresh)).toEqual([[SECOND.id]]);
  });

  it("answers fresh [] while the database lacks event_feed_seen, and lists the feeds as before", async () => {
    state.rows = { data: [{ provider: "ticketmaster", external_id: ARTIST.id, name: ARTIST.name, url: null, items: [SHOW], upstream_total: 1, status: "ok", last_error: null, synced_at: null }], error: null };
    for (const failure of [
      { code: "PGRST205", message: "Could not find the table 'public.event_feed_seen' in the schema cache" },
      { code: "57014", message: "canceling statement due to statement timeout" },
    ]) {
      state.seen = { data: null, error: failure };
      const response = await list();
      expect(response.status).toBe(200);
      expect(((await response.json()) as { feeds: { fresh: string[] }[] }).feeds).toEqual([expect.objectContaining({ id: ARTIST.id, items: [SHOW], fresh: [] })]);
    }
  });

  it("says unavailable without the key, and still lists what is stored", async () => {
    vi.stubEnv("TICKETMASTER_API_KEY", "");
    state.rows = { data: [{ provider: "ticketmaster", external_id: ARTIST.id, name: ARTIST.name, url: null, items: [], upstream_total: 0, status: "ok", last_error: null, synced_at: null }], error: null };
    const body = (await (await list()).json()) as { available: boolean; feeds: unknown[] };
    expect(body.available).toBe(false);
    expect(body.feeds).toHaveLength(1);
  });

  it("answers an empty, unavailable list while the database lacks the table (PGRST205 or 42P01)", async () => {
    for (const failure of [
      { code: "PGRST205", message: "Could not find the table 'public.event_feeds' in the schema cache" },
      { code: "42P01", message: 'relation "public.event_feeds" does not exist' },
    ]) {
      state.rows = { data: null, error: failure };
      const response = await list();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, available: false, feeds: [] });
    }
  });

  it("answers 502 failed on any other database error", async () => {
    state.rows = { data: null, error: { code: "", message: "TypeError: fetch failed" } };
    await expectRefusal(await list(), 502, { error: "failed" });
  });
});

describe("POST /api/event-feeds: refusals before the provider", () => {
  it("is not there in a demo build, and answers 401 without a session", async () => {
    state.enabled = false;
    expect((await connect(BODY)).status).toBe(404);
    state.enabled = true;
    expect((await connect(BODY, { token: null })).status).toBe(401);
    expect(state.log).toEqual([]);
  });

  it("answers 400 invalid for a body that is no JSON, too large, of another shape, or names an account", async () => {
    for (const request of [
      { raw: "{" },
      { raw: JSON.stringify({ ...BODY, pad: "x".repeat(2000) }) },
      { body: { provider: "eventim", id: ARTIST.id } },
      { body: { provider: "ticketmaster", id: "has space" } },
      { body: { provider: "ticketmaster", id: "x".repeat(65) } },
      { body: { provider: "ticketmaster" } },
      { body: { ...BODY, account: "11111111-2222-4333-8444-555566667777" } },
    ]) {
      await expectRefusal(await connect(request.body, { raw: request.raw }), 400, { error: "invalid" });
    }
    expect(state.log).toEqual([]);
  });

  it("answers 503 unavailable without the key, with a refused base address, or without the provider, and calls nobody", async () => {
    vi.stubEnv("TICKETMASTER_API_KEY", "");
    await expectRefusal(await connect(BODY), 503, { error: "unavailable" });
    vi.stubEnv("TICKETMASTER_API_KEY", "tm-route-test");
    vi.stubEnv("TICKETMASTER_API_BASE", "https://tickets.example.com/discovery/v2");
    await expectRefusal(await connect(BODY), 503, { error: "unavailable" });
    vi.stubEnv("TICKETMASTER_API_BASE", "");
    state.provider = null;
    await expectRefusal(await connect(BODY), 503, { error: "unavailable" });
    expect(state.log).toEqual([]);
  });

  it("takes two calls from the interactive share and the verified account's day", async () => {
    await connect(BODY);
    expect(state.rpc[0]).toEqual({ client: "service", name: "event_feed_quota_take", args: { wanted: 2, share: "interactive", cap: 500, account: OWNER, account_cap: 100 } });
  });

  it("answers 503 quota when the share is spent, and calls no provider", async () => {
    state.quota = { data: "quota", error: null };
    await expectRefusal(await connect(BODY), 503, { error: "quota" });
    expect(state.log).toEqual(["service rpc event_feed_quota_take"]);
  });

  it("answers 429 accountQuota with Retry-After until the next UTC day", async () => {
    state.quota = { data: "accountQuota", error: null };
    const midnight = new Date(Date.now());
    midnight.setUTCHours(24, 0, 0, 0);
    const wait = Math.ceil((midnight.getTime() - Date.now()) / 1000);
    const response = await connect(BODY);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe(String(wait));
    expect(await response.json()).toEqual({ ok: false, error: "accountQuota", retryAfter: wait });
    expect(state.log).toEqual(["service rpc event_feed_quota_take"]);
  });

  it("answers 429 rateLimited after 10 connects of one account in an hour, whatever the address", async () => {
    for (let n = 0; n < 10; n++) expect((await connect(BODY, { from: `198.51.100.${String(n + 1)}` })).status).toBe(200);
    const refused = await connect(BODY, { from: "198.51.100.99" });
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await refused.json()).toEqual({ ok: false, error: "rateLimited" });
  });
});

describe("POST /api/event-feeds: the provider and the database", () => {
  it("connects: reads the artist and its shows, stores them on the service client for the verified account, drops the page", async () => {
    const response = await connect(BODY);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, feed: { ...CONNECTED, syncedAt: "2027-03-01T12:00:00.123Z", fresh: [] } });
    expect(state.log).toEqual([
      "service rpc event_feed_quota_take",
      `provider artist ${ARTIST.id}`,
      `provider shows ${ARTIST.id}`,
      "service rpc event_feed_connect",
      seenRead(),
      `service from profiles select username eq id ${OWNER}`,
    ]);
    const stored = state.rpc.find((call) => call.name === "event_feed_connect");
    expect(stored?.client).toBe("service");
    expect(stored?.args).toMatchObject({
      account: OWNER,
      feed_provider: "ticketmaster",
      feed_id: ARTIST.id,
      feed_name: "Nachtfalter",
      feed_items: [SHOW],
      feed_total: 1,
      max_feeds: 5,
      interval_hours: 6,
      recent_minutes: 60,
      feed_url: ARTIST.url,
    });
    expect(stored?.args.feed_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(state.revalidated).toContain("/u/mira");
  });

  it("keeps the shows that were new before a reconnect, read as the account", async () => {
    state.seen = { data: [seenRow(SHOW.id)], error: null };
    expect(await (await connect(BODY)).json()).toEqual({ ok: true, feed: { ...CONNECTED, syncedAt: "2027-03-01T12:00:00.123Z", fresh: [SHOW.id] } });
    state.seen = { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.event_feed_seen' in the schema cache" } };
    expect(await (await connect(BODY)).json()).toMatchObject({ ok: true, feed: { fresh: [] } });
  });

  it("sends no feed_url when the artist has no page", async () => {
    state.artist = { ...ARTIST, url: null };
    await connect(BODY);
    expect(state.rpc.find((call) => call.name === "event_feed_connect")?.args).not.toHaveProperty("feed_url");
  });

  it("answers 404 notFound when the provider does not know the artist, and stores nothing", async () => {
    state.artist = null;
    await expectRefusal(await connect(BODY), 404, { error: "notFound" });
    state.artist = ARTIST;
    state.shows = null;
    await expectRefusal(await connect(BODY), 404, { error: "notFound" });
    expect(state.rpc.some((call) => call.name === "event_feed_connect")).toBe(false);
    expect(state.revalidated).toEqual([]);
  });

  it("answers 502 failed when the provider cannot be read", async () => {
    state.artist = new FeedUnavailable("rateLimited");
    await expectRefusal(await connect(BODY), 502, { error: "failed" });
    state.artist = ARTIST;
    state.shows = new FeedUnavailable("timeout");
    await expectRefusal(await connect(BODY), 502, { error: "failed" });
    expect(state.rpc.some((call) => call.name === "event_feed_connect")).toBe(false);
  });

  it("answers 409 tooMany with the cap, and 403 inactive, as the database refuses", async () => {
    state.connect = { data: null, error: { code: "P0001", message: "linkyo:tooMany" } };
    await expectRefusal(await connect(BODY), 409, { error: "tooMany", max: 5 });
    state.connect = { data: null, error: { code: "P0001", message: "linkyo:inactive" } };
    await expectRefusal(await connect(BODY), 403, { error: "inactive" });
    expect(state.revalidated).toEqual([]);
  });

  it("answers 503 unavailable when a function is missing (PGRST202 or PGRST205), and 502 failed on anything else", async () => {
    for (const code of ["PGRST202", "PGRST205"]) {
      state.quota = { data: null, error: { code, message: "Could not find the function public.event_feed_quota_take" } };
      await expectRefusal(await connect(BODY), 503, { error: "unavailable" });
      state.quota = { data: "ok", error: null };
      state.connect = { data: null, error: { code, message: "Could not find the function public.event_feed_connect" } };
      await expectRefusal(await connect(BODY), 503, { error: "unavailable" });
    }
    state.connect = { data: null, error: { code: "23514", message: "new row violates check constraint" } };
    await expectRefusal(await connect(BODY), 502, { error: "failed" });
    state.connect = { data: { unexpected: true }, error: null };
    await expectRefusal(await connect(BODY), 502, { error: "failed" });
  });
});
