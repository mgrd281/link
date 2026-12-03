import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Provider from "@/features/event-feeds/server/provider";
import type { FeedProvider } from "@/features/event-feeds/server/provider";
import type { FeedArtist } from "@/features/event-feeds/types";

/**
 * GET /api/event-feeds/lookup (ADR 0104, spec §5.4): the query, a pasted artist link and its match, the limits, the
 * quota and the provider's answers. The provider is the real Ticketmaster client (its link rules) with `search`
 * faked; the database is a fake; the global fetch throws.
 */

const OWNER = "0f4c5a3e-1111-4222-8333-444455556666";
const NACHTFALTER: FeedArtist = { provider: "ticketmaster", id: "K8vZ9Tf0001", name: "Nachtfalter", url: "https://www.ticketmaster.com/nachtfalter-tickets/artist/1000001", genre: "Rock", upcoming: 12 };
const NACHTFALTER_TRIBUTE: FeedArtist = { provider: "ticketmaster", id: "K8vZ9Tf0002", name: "Nachtfalter Tribute", url: "https://www.ticketmaster.de/nachtfalter-tribute-tickets/artist/1000002", genre: null, upcoming: null };
const LINK = "https://www.ticketmaster.de/artist/nachtfalter-tickets/1000001";

interface Failure {
  code: string;
  message: string;
}
interface State {
  enabled: boolean;
  quota: { data: unknown; error: Failure | null };
  search: FeedArtist[] | Error;
  log: string[];
  takes: Record<string, unknown>[];
  provider: FeedProvider | null;
}

const state = vi.hoisted(
  (): State => ({
    enabled: true,
    quota: { data: "ok", error: null },
    search: [],
    log: [],
    takes: [],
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
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      state.log.push(`rpc ${name}`);
      if (name === "event_feed_quota_take") state.takes.push(args);
      return Promise.resolve(state.quota);
    },
  }),
}));
vi.mock("@/lib/server/user", () => ({
  requireUser: (request: Request) =>
    Promise.resolve(
      request.headers.get("authorization") === "Bearer session"
        ? { user: { id: OWNER, email: "mira@example.com" }, db: {} }
        : Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } }),
    ),
}));
vi.mock("@/features/event-feeds/server/provider", async (importOriginal) => ({
  ...(await importOriginal<typeof Provider>()),
  providerFor: () => state.provider,
}));

const { FeedUnavailable } = await import("@/features/event-feeds/server/provider");
const { createTicketmaster } = await import("@/features/event-feeds/server/ticketmaster");
const route = await import("./route");

function fakeProvider(): FeedProvider {
  const real = createTicketmaster({
    base: "http://127.0.0.1:55301/discovery/v2",
    key: "tm-route-test",
    fetch: () => Promise.reject(new Error("the lookup test never calls Ticketmaster")),
  });
  return {
    ...real,
    search: (query) => {
      state.log.push(`search ${query}`);
      return state.search instanceof Error ? Promise.reject(state.search) : Promise.resolve(state.search);
    },
    artist: () => Promise.reject(new Error("the lookup never reads one artist")),
  };
}

const lookup = (params: Record<string, string>, { token = "session", from }: { token?: string | null; from?: string } = {}) =>
  route.GET(
    new Request(`http://localhost/api/event-feeds/lookup?${new URLSearchParams(params).toString()}`, {
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(from ? { "x-forwarded-for": from } : {}) },
    }),
  );

const expectRefusal = async (response: Response, status: number, body: object) => {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ ok: false, ...body });
};

let run = 0;
beforeEach(() => {
  // The limits count in memory per 10 minutes: each test starts in its own window.
  run += 1;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2027-03-01T08:00:00Z") + run * 3_600_000);
  vi.stubGlobal("fetch", () => {
    throw new Error("a test reached the global fetch");
  });
  vi.stubEnv("TICKETMASTER_API_KEY", "tm-route-test");
  vi.stubEnv("TICKETMASTER_API_BASE", "");
  Object.assign(state, { enabled: true, quota: { data: "ok", error: null }, search: [NACHTFALTER, NACHTFALTER_TRIBUTE], log: [], takes: [], provider: fakeProvider() } satisfies State);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /api/event-feeds/lookup", () => {
  it("is not there in a demo build, and answers 401 without a session", async () => {
    state.enabled = false;
    const absent = await lookup({ q: "Nachtfalter" });
    expect(absent.status).toBe(404);
    expect(await absent.text()).toBe("");
    state.enabled = true;
    expect((await lookup({ q: "Nachtfalter" }, { token: null })).status).toBe(401);
    expect(state.log).toEqual([]);
  });

  it("answers 400 invalid for a query shorter than 2 or longer than 200 characters, or an unknown provider", async () => {
    for (const params of [{}, { q: "" }, { q: "  a  " }, { q: "x".repeat(201) }, { q: "Nachtfalter", provider: "eventim" }]) {
      await expectRefusal(await lookup(params), 400, { error: "invalid" });
    }
    expect(state.log).toEqual([]);
  });

  it("searches a typed name, trimmed, with one call from the interactive share and the account's day", async () => {
    const response = await lookup({ q: "  Nachtfalter  " });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, artists: [NACHTFALTER, NACHTFALTER_TRIBUTE], match: null });
    expect(state.log).toEqual(["rpc event_feed_quota_take", "search Nachtfalter"]);
    expect(state.takes).toEqual([{ wanted: 1, share: "interactive", cap: 500, account: OWNER, account_cap: 100 }]);
  });

  it("searches the name of a pasted artist link and names the result the link points to", async () => {
    for (const q of [LINK, "https://www.ticketmaster.com/nachtfalter-tickets/artist/1000001", "www.ticketmaster.de/artist/nachtfalter-tickets/1000001"]) {
      state.log = [];
      const response = await lookup({ q });
      expect(response.status, q).toBe(200);
      expect(await response.json()).toEqual({ ok: true, artists: [NACHTFALTER, NACHTFALTER_TRIBUTE], match: NACHTFALTER.id });
      expect(state.log).toEqual(["rpc event_feed_quota_take", "search nachtfalter"]);
    }
  });

  it("answers 400 invalidLink for a link that is no artist link of this provider, and calls nobody", async () => {
    for (const q of ["https://www.ticketmaster.de/event/Z7Tf00001", "https://example.com/artist/nachtfalter-tickets/1000001", "https://faketicketmaster.de/artist/nachtfalter-tickets/1000001", "eventim.de/artist/nachtfalter/"]) {
      await expectRefusal(await lookup({ q }), 400, { error: "invalidLink" });
    }
    expect(state.log).toEqual([]);
  });

  it("finds nothing, without a call, for an artist link without a name", async () => {
    const response = await lookup({ q: "https://www.ticketmaster.de/artist/1000001" });
    expect(await response.json()).toEqual({ ok: true, artists: [], match: null });
    expect(state.log).toEqual([]);
  });

  it("answers 503 unavailable without the key, and calls nobody", async () => {
    vi.stubEnv("TICKETMASTER_API_KEY", "");
    await expectRefusal(await lookup({ q: "Nachtfalter" }), 503, { error: "unavailable" });
    expect(state.log).toEqual([]);
  });

  it("answers 503 quota and 429 accountQuota as the quota take refuses, and searches nothing", async () => {
    state.quota = { data: "quota", error: null };
    await expectRefusal(await lookup({ q: "Nachtfalter" }), 503, { error: "quota" });
    state.quota = { data: "accountQuota", error: null };
    const refused = await lookup({ q: "Nachtfalter" });
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await refused.json()).toMatchObject({ ok: false, error: "accountQuota" });
    expect(state.log.filter((entry) => entry.startsWith("search"))).toEqual([]);
  });

  it("answers 503 unavailable while the database lacks the quota function (PGRST202 or PGRST205), else 502 failed", async () => {
    for (const code of ["PGRST202", "PGRST205"]) {
      state.quota = { data: null, error: { code, message: "Could not find the function public.event_feed_quota_take" } };
      await expectRefusal(await lookup({ q: "Nachtfalter" }), 503, { error: "unavailable" });
    }
    state.quota = { data: null, error: { code: "", message: "TypeError: fetch failed" } };
    await expectRefusal(await lookup({ q: "Nachtfalter" }), 502, { error: "failed" });
  });

  it("answers 502 failed when the provider cannot be read", async () => {
    state.search = new FeedUnavailable("upstream");
    await expectRefusal(await lookup({ q: "Nachtfalter" }), 502, { error: "failed" });
  });

  it("answers 429 rateLimited after 30 lookups of one account in 10 minutes, whatever the address", async () => {
    for (let n = 0; n < 30; n++) expect((await lookup({ q: "Nachtfalter" }, { from: `198.51.100.${String(n + 1)}` })).status).toBe(200);
    const refused = await lookup({ q: "Nachtfalter" }, { from: "198.51.100.99" });
    expect(refused.status).toBe(429);
    const retry = Number(refused.headers.get("retry-after"));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(600);
    expect(await refused.json()).toEqual({ ok: false, error: "rateLimited" });
  });
});
