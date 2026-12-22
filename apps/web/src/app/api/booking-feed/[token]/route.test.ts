import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import { parseCalendar } from "@/lib/ics";

/**
 * The calendar feed's address (ADR 0110 §13; plan B7 item 1): who gets the file, what a wrong or rotated token gets,
 * the headers, the conditional request and the brake, with the database stubbed. pgTAP proves `booking_feed()` itself.
 */

const flags = vi.hoisted(() => ({ bookings: true }));
const db = vi.hoisted(
  (): { answer: unknown; error: unknown; fails: Error | null; calls: [string, unknown][] } => ({
    answer: null,
    error: null,
    fails: null,
    calls: [],
  }),
);

vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get bookingsEnabled() {
    return flags.bookings;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: unknown) => {
      db.calls.push([name, args]);
      if (db.fails !== null) return Promise.reject(db.fails);
      return Promise.resolve({ data: db.error === null ? db.answer : null, error: db.error });
    },
  }),
}));

const { resetBrakes, ROUTE_LIMITS } = await import("@/features/bookings/server/guard");
const route = await import("./route");

const TOKEN = "0123456789abcdef".repeat(4);
const HASH = createHash("sha256").update(TOKEN).digest("hex");
const FEED = {
  locale: "de",
  timeZone: "Europe/Berlin",
  names: true,
  events: [
    {
      id: "8f14e45f-ceea-467a-9575-0b3c0c3a2f6e",
      sequence: 0,
      status: "confirmed",
      start: "2027-03-10T09:00:00+00:00",
      end: "2027-03-10T10:00:00+00:00",
      updatedAt: "2027-03-01T08:00:00+00:00",
      service: "Massage 60",
      firstName: "Lena",
    },
  ],
};

const params = (token: string) => ({ params: Promise.resolve({ token }) });
const request = (headers: Record<string, string> = {}, method = "GET") =>
  new Request(`http://localhost:3100/api/booking-feed/${TOKEN}`, {
    method,
    headers: { "x-forwarded-for": "203.0.113.7", ...headers },
  });
const get = (token = TOKEN, headers: Record<string, string> = {}) =>
  route.GET(request(headers), params(token));

const logged: string[] = [];
beforeEach(() => {
  flags.bookings = true;
  Object.assign(db, { answer: FEED, error: null, fails: null, calls: [] });
  logged.length = 0;
  resetBrakes();
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
      logged.push(parts.map(String).join(" "));
    });
  }
  return () => {
    vi.restoreAllMocks();
  };
});

/** 404 with no body and nothing said about why. */
async function expectAbsent(response: Response) {
  expect(response.status).toBe(404);
  expect(await response.text()).toBe("");
  expect(response.headers.get("cache-control")).toBe("no-store");
}

describe("GET /api/booking-feed/<token>", () => {
  it("answers the calendar with its headers", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    const headers = Object.fromEntries(response.headers);
    expect(headers).toMatchObject({
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, max-age=300",
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "content-disposition": 'inline; filename="linkyo.ics"',
    });
    expect(headers.etag).toMatch(/^"[0-9a-f]{32}"$/);
    expect(headers).not.toHaveProperty("set-cookie");
    const calendar = parseCalendar(await response.text());
    expect(calendar.components).toHaveLength(1);
    // The database gets the token's hash, never the token.
    expect(db.calls).toEqual([["booking_feed", { token_hash: HASH }]]);
  });

  it("accepts the address with .ics at its end, for calendars that want a file name", async () => {
    expect((await get(`${TOKEN}.ics`)).status).toBe(200);
    expect(db.calls).toEqual([["booking_feed", { token_hash: HASH }]]);
  });

  it("answers a malformed token like an unknown or a rotated one, and asks the database nothing", async () => {
    for (const token of [
      "",
      "feed",
      TOKEN.slice(1),
      `${TOKEN}0`,
      TOKEN.toUpperCase(),
      `${TOKEN}.txt`,
      `${TOKEN}.ics.ics`,
      `${TOKEN.slice(0, 63)}g`,
      `${TOKEN}\n`,
    ])
      await expectAbsent(await get(token));
    expect(db.calls).toEqual([]);
    db.answer = null;
    await expectAbsent(await get());
    expect(db.calls).toHaveLength(1);
  });

  it("answers 304 to a copy that is still good, whatever form the tag comes back in", async () => {
    const etag = (await get()).headers.get("etag") ?? "";
    for (const sent of [etag, `W/${etag}`, `"other", ${etag}`]) {
      const response = await get(TOKEN, { "if-none-match": sent });
      expect(response.status, sent).toBe(304);
      expect(await response.text()).toBe("");
      expect(response.headers.get("etag")).toBe(etag);
      expect(response.headers.get("cache-control")).toBe("private, max-age=300");
      expect(response.headers.get("content-type")).toBeNull();
    }
    expect((await get(TOKEN, { "if-none-match": '"other"' })).status).toBe(200);
    // A moved booking is a new file.
    db.answer = {
      ...FEED,
      events: FEED.events.map((event) => ({ ...event, sequence: 1, updatedAt: "2027-03-02T08:00:00+00:00" })),
    };
    const changed = await get(TOKEN, { "if-none-match": etag });
    expect(changed.status).toBe(200);
    expect(changed.headers.get("etag")).not.toBe(etag);
  });

  it("answers 503 with no body when the database cannot say, so a calendar keeps its copy", async () => {
    db.error = { code: "PGRST202", message: `Could not find the function with ${HASH}` };
    const refused = await get();
    expect(refused.status).toBe(503);
    expect(await refused.text()).toBe("");
    expect(refused.headers.get("cache-control")).toBe("no-store");
    db.error = null;
    db.fails = new TypeError(`fetch failed for ${TOKEN}`);
    expect((await get()).status).toBe(503);
    expect(logged).toEqual(["bookings: feed failed PGRST202", "bookings: feed failed TypeError"]);
  });

  it("never logs the token or its hash", async () => {
    await get();
    db.answer = null;
    await get();
    db.error = { code: `x${TOKEN}`, message: TOKEN, details: HASH };
    await get();
    for (const line of logged) {
      expect(line).not.toContain(TOKEN);
      expect(line).not.toContain(HASH);
    }
  });

  it("brakes one address at 30 reads a minute, before the database is asked", async () => {
    expect(ROUTE_LIMITS.feed).toEqual({ max: 30, windowMs: 60_000 });
    for (let n = 0; n < 30; n++) expect((await get()).status).toBe(200);
    const refused = await get();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(db.calls).toHaveLength(30);
    expect((await get(TOKEN, { "x-forwarded-for": "203.0.113.8" })).status).toBe(200);
  });
});

describe("the other methods", () => {
  it("HEAD answers what GET would, without the body", async () => {
    const head = await route.HEAD(request({}, "HEAD"), params(TOKEN));
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    expect(head.headers.get("etag")).toBe((await get()).headers.get("etag"));
    expect(head.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    await expectAbsent(await route.HEAD(request({}, "HEAD"), params("feed")));
  });

  it("anything that would write is 405", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
      const response = route[method]();
      expect(response.status, method).toBe(405);
      expect(response.headers.get("allow")).toBe("GET, HEAD");
      expect(response.body).toBeNull();
    }
    expect(db.calls).toEqual([]);
  });
});

describe("while bookings are off", () => {
  it("the address does not exist: 404 with no body for every method, and the database is not asked", async () => {
    flags.bookings = false;
    await expectAbsent(await get());
    await expectAbsent(await get("feed"));
    await expectAbsent(await route.HEAD(request({}, "HEAD"), params(TOKEN)));
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const)
      await expectAbsent(route[method]());
    expect(db.calls).toEqual([]);
  });
});
