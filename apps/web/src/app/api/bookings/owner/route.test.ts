import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as NextServer from "next/server";

import type * as Auth from "@/features/account/server/auth";
import type { SafeFetch } from "@/features/ai/server/safe-fetch";
import type * as CalendarFetch from "@/features/bookings/server/calendar-fetch";
import type * as Flags from "@/lib/flags";

/**
 * The owner's route (plan B6 item 2a) with Auth and the database stubbed: the signed-in account goes first into every
 * service-role function, the address keys are computed here and never taken from the body, the e-mails a call wrote are
 * claimed by id and handed to `after()`, and the refusals follow ADR 0110 §5's map. The local stack proves the same end
 * to end in e2e/bookings-dashboard-app.spec.ts (@real).
 */

const flags = vi.hoisted(() => ({ bookings: true }));
const blocked = vi.hoisted(() => ({ value: false }));
const afterQueue = vi.hoisted(() => [] as (() => unknown)[]);
const calendarSite = vi.hoisted(() => vi.fn<SafeFetch>());

interface Answer {
  data: unknown;
  error: unknown;
}

const db = vi.hoisted(() => ({
  rpcs: new Map<string, (args: Record<string, unknown>) => Answer>(),
  calls: [] as [string, Record<string, unknown>][],
  tables: new Map<string, Answer>(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: (work: () => unknown) => {
    afterQueue.push(work);
  },
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get bookingsEnabled() {
    return flags.bookings;
  },
}));
vi.mock("@/features/account/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof Auth>()),
  isBlocked: () => Promise.resolve(blocked.value),
}));
vi.mock("@/features/bookings/server/calendar-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof CalendarFetch>()),
  calendarFetcher: () => calendarSite,
}));
vi.mock("@/lib/server/user", () => ({
  requireUser: (request: Request) =>
    Promise.resolve(
      request.headers.get("authorization") === "Bearer good"
        ? { user: { id: ACCOUNT, email: "owner@example.com" }, db: {} }
        : Response.json({ ok: false, error: "unauthorized" }, { status: 401 }),
    ),
}));
vi.mock("@/lib/supabase/server", () => {
  const chain = (table: string) => {
    const answer = () => db.tables.get(table) ?? { data: null, error: null };
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: () => Promise.resolve(answer()),
    };
    return query;
  };
  return {
    serviceSupabase: () => ({
      rpc: (name: string, args: Record<string, unknown>) => {
        db.calls.push([name, args]);
        const handler = db.rpcs.get(name);
        return Promise.resolve(handler ? handler(args) : { data: null, error: null });
      },
      from: chain,
    }),
  };
});

const ACCOUNT = "6a1f3c7e-2b4d-4e8f-9a0b-1c2d3e4f5a6b";
const OTHER = "1d2c3b4a-5f6e-4d7c-8b9a-0f1e2d3c4b5a";
const OPTION = "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11";
const BOOKING = "7b2e4d8f-3c5e-4f90-8b1c-2d3e4f5a6b7c";
const KEY = "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77";
const MAIL = "aaaaaaaa-1111-4222-8333-944455556666";
const SECRET = "a-booking-secret-for-the-route-tests-000001";

const route = await import("./route");
const { emailKeys } = await import("@/features/bookings/server/keys");
const { CALENDAR_FETCH_MS } = await import("@/features/bookings/server/calendar-fetch");
const { CALENDAR_PARSE_MS } = await import("@/features/bookings/server/ical-import");

const post = (body: unknown, token = "good") =>
  new Request("http://localhost:3100/api/bookings/owner", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": "203.0.113.7" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const answerRow = (over: Record<string, unknown> = {}) => ({
  id: BOOKING,
  reference: "LY-7K3M9Q",
  status: "confirmed",
  token_version: 0,
  starts_at: "2027-03-02T09:00:00+00:00",
  ends_at: "2027-03-02T10:00:00+00:00",
  expires_at: null,
  sequence: 1,
  claim: null,
  notifications: [{ id: MAIL, kind: "confirmation", recipient: "visitor" }],
  ...over,
});

const raise = (message: string, details?: string) => ({ data: null, error: { code: "P0001", message: `linkyo:${message}`, ...(details ? { details } : {}) } });
const json = async (response: Response) => (await response.json()) as Record<string, unknown>;
const calledWith = (name: string) => db.calls.filter(([called]) => called === name).map(([, args]) => args);

const entry = (over: Record<string, unknown> = {}) => ({
  action: "add",
  optionId: OPTION,
  startsAt: "2027-03-02T09:00:00.000Z",
  name: "Mila Mustermann",
  email: "Mila.Muster@Example.com",
  phone: "+49 30 1234567",
  locale: "de",
  override: false,
  key: KEY,
  ...over,
});

beforeEach(() => {
  flags.bookings = true;
  blocked.value = false;
  afterQueue.length = 0;
  db.rpcs.clear();
  db.calls.length = 0;
  db.tables.clear();
  db.tables.set("profiles", { data: { username: "mila" }, error: null });
  db.rpcs.set("booking_notifications_claim_ids", (args) => ({
    data: (args.ids as string[]).map((id) => ({ id, claim: "9d9e8f7a-1111-4222-8333-944455556666", kind: "confirmation", recipient: "visitor" })),
    error: null,
  }));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-02-26T07:00:00Z"));
  vi.stubEnv("BOOKING_TOKEN_SECRET", SECRET);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  return () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  };
});

describe("POST /api/bookings/owner: who may call it", () => {
  it("does not exist with the flag off (404, no body) and answers other methods with 405", async () => {
    flags.bookings = false;
    const off = await route.POST(post(entry()));
    expect(off.status).toBe(404);
    expect(await off.text()).toBe("");
    flags.bookings = true;
    const get = route.GET();
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
    expect(db.calls).toEqual([]);
  });

  it("refuses without a valid session (401) and a blocked address (403), before any function runs", async () => {
    expect((await route.POST(post(entry(), "bad"))).status).toBe(401);
    blocked.value = true;
    expect((await route.POST(post(entry()))).status).toBe(403);
    expect(db.calls).toEqual([]);
  });

  it("answers 503 unavailable without the booking secret", async () => {
    vi.stubEnv("BOOKING_TOKEN_SECRET", "");
    const response = await route.POST(post(entry()));
    expect(response.status).toBe(503);
    expect(await json(response)).toEqual({ ok: false, error: "unavailable" });
    expect(db.calls).toEqual([]);
  });

  it("takes no account, hash or unknown field from the body (400), no JSON (400) and nothing over 4 KB (413)", async () => {
    for (const body of [entry({ account: OTHER }), entry({ email_hmac: "a".repeat(64) }), { action: "cancel", booking: BOOKING, account: OTHER }]) {
      const response = await route.POST(post(body));
      expect(response.status).toBe(400);
      expect((await json(response)).error).toBe("invalid");
    }
    expect((await route.POST(post("{"))).status).toBe(400);
    expect((await route.POST(post(entry({ note: "x".repeat(5000) })))).status).toBe(413);
    expect(db.calls).toEqual([]);
  });
});

describe("POST /api/bookings/owner: the actions", () => {
  it("Buchung eintragen: the account first, both HMACs computed here, the confirmation claimed by id and sent after the answer", async () => {
    db.rpcs.set("booking_owner_add", () => ({ data: { ...answerRow(), saved: true, warnings: [], mailed: true }, error: null }));
    const response = await route.POST(post(entry()));
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(body).toMatchObject({ ok: true, id: BOOKING, saved: true, mailed: true, warnings: [] });
    expect(body).not.toHaveProperty("claim");
    expect(body).not.toHaveProperty("notifications");
    const [args] = calledWith("booking_owner_add");
    const keys = emailKeys({ current: SECRET, previous: null }, ACCOUNT, "Mila.Muster@Example.com");
    expect(args?.account).toBe(ACCOUNT);
    expect(args?.input).toMatchObject({
      option_id: OPTION,
      email: "mila.muster@example.com",
      email_hmac: keys?.account,
      global_hmac: keys?.global,
      override: false,
      idempotency_key: KEY,
    });
    expect((args?.input as { request_hash: string }).request_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(calledWith("booking_notifications_claim_ids")).toEqual([{ ids: [MAIL], lease_seconds: 60 }]);
    expect(afterQueue).toHaveLength(1);
  });

  it("an entry without an address carries no HMAC; warnings come back unsaved; over the cap it is saved without mail", async () => {
    db.rpcs.set("booking_owner_add", (args) =>
      (args.input as { override: boolean }).override
        ? { data: { ...answerRow({ notifications: [] }), saved: true, warnings: ["hours"], mailed: false }, error: null }
        : { data: { saved: false, warnings: ["hours"] }, error: null },
    );
    const first = await json(await route.POST(post(entry({ email: undefined }))));
    expect(first).toEqual({ ok: true, saved: false, warnings: ["hours"] });
    expect(calledWith("booking_owner_add")[0]?.input).toMatchObject({ email: null, email_hmac: null, global_hmac: null });
    const second = await json(await route.POST(post(entry({ email: undefined, override: true }))));
    expect(second).toMatchObject({ ok: true, saved: true, mailed: false, warnings: ["hours"] });
    expect(calledWith("booking_notifications_claim_ids")).toEqual([]);
    expect(afterQueue).toHaveLength(0);
  });

  it("the same entry with and without override hashes alike (a retry after the warning is no key_reuse)", async () => {
    db.rpcs.set("booking_owner_add", () => ({ data: { saved: false, warnings: ["hours"] }, error: null }));
    await route.POST(post(entry()));
    await route.POST(post(entry({ override: true })));
    const [first, second] = calledWith("booking_owner_add").map((args) => (args.input as { request_hash: string }).request_hash);
    expect(first).toBe(second);
  });

  it("moves, cancels and decides for the signed-in account; a decision that lost to the expiry answers decided: false", async () => {
    db.rpcs.set("booking_owner_move", () => ({ data: { ...answerRow(), saved: true, warnings: [], mailed: true }, error: null }));
    db.rpcs.set("booking_owner_cancel", () => ({ data: { ...answerRow({ status: "cancelled_owner", notifications: [] }), mailed: false }, error: null }));
    db.rpcs.set("booking_owner_decide", () => ({ data: { ...answerRow({ status: "expired", notifications: [] }), decided: false, expired: true }, error: null }));
    const move = await route.POST(post({ action: "move", booking: BOOKING, startsAt: "2027-03-03T10:00:00.000Z", optionId: OPTION, key: KEY, override: false }));
    expect(move.status).toBe(200);
    expect(calledWith("booking_owner_move")[0]).toMatchObject({ account: ACCOUNT, booking: BOOKING, move_option: OPTION, move_key: KEY, override: false });
    const cancel = await json(await route.POST(post({ action: "cancel", booking: BOOKING, message: "  Bin krank  " })));
    expect(cancel).toMatchObject({ ok: true, status: "cancelled_owner", mailed: false });
    expect(calledWith("booking_owner_cancel")[0]).toEqual({ account: ACCOUNT, booking: BOOKING, message: "Bin krank" });
    const decide = await json(await route.POST(post({ action: "decide", booking: BOOKING, accept: true })));
    expect(decide).toMatchObject({ ok: true, decided: false, expired: true });
    expect(calledWith("booking_owner_decide")[0]).toEqual({ account: ACCOUNT, booking: BOOKING, accept: true });
  });

  it("cancels once: the body carries no key (the booking's state is the guard), and a second cancellation is 409 state with no e-mail", async () => {
    // The dashboard's "Absagen" (features/app/bookings/cancel.ts): booking_owner_cancel refuses a booking that has ended.
    let live = true;
    db.rpcs.set("booking_owner_cancel", () => {
      if (!live) return raise("state");
      live = false;
      return { data: { ...answerRow({ status: "cancelled_owner", sequence: 2, notifications: [{ id: MAIL, kind: "cancelled", recipient: "visitor" }] }), mailed: true }, error: null };
    });
    db.rpcs.set("booking_notifications_claim_ids", () => ({ data: [{ id: MAIL }], error: null }));
    const keyed = await route.POST(post({ action: "cancel", booking: BOOKING, key: KEY }));
    expect(keyed.status).toBe(400);
    expect(calledWith("booking_owner_cancel")).toHaveLength(0);
    const first = await route.POST(post({ action: "cancel", booking: BOOKING }));
    expect(await json(first)).toMatchObject({ ok: true, status: "cancelled_owner", mailed: true });
    expect(afterQueue).toHaveLength(1);
    const again = await route.POST(post({ action: "cancel", booking: BOOKING }));
    expect(again.status).toBe(409);
    expect(await json(again)).toEqual({ ok: false, error: "state" });
    expect(afterQueue).toHaveLength(1);
    expect(calledWith("booking_owner_cancel")).toHaveLength(2);
  });

  it("resends: the fourth of a Berlin day is 429 limit 'resend' with the wait until Berlin midnight", async () => {
    db.rpcs.set("booking_owner_resend", () => raise("limit", "resend"));
    const response = await route.POST(post({ action: "resend", notification: MAIL }));
    expect(response.status).toBe(429);
    expect(await json(response)).toEqual({ ok: false, error: "limit", reason: "resend" });
    // 2027-02-26 07:00 UTC is 08:00 in Berlin: 16 hours to midnight.
    expect(response.headers.get("retry-after")).toBe(String(16 * 60 * 60));
    expect(calledWith("booking_owner_resend")[0]).toEqual({ account: ACCOUNT, notification: MAIL });
  });

  it("resends: an e-mail nobody could settle ('unknown') is refused by the database, 409 state, nothing is sent (B5-R7)", async () => {
    db.rpcs.set("booking_owner_resend", () => raise("state", "unknown"));
    const response = await route.POST(post({ action: "resend", notification: MAIL }));
    expect(response.status).toBe(409);
    expect(await json(response)).toEqual({ ok: false, error: "state" });
    expect(afterQueue).toHaveLength(0);
    expect(calledWith("booking_notifications_claim_ids")).toEqual([]);
  });

  it("the notification address: only the global HMAC goes to the database, the code limit is 429 'notify_code'", async () => {
    db.rpcs.set("booking_notify_email_start", () => ({ data: { revision: 4, expires_at: "2027-02-26T07:15:00Z", notifications: [{ id: MAIL, kind: "notify_email_code", recipient: "owner" }] }, error: null }));
    const response = await route.POST(post({ action: "notifyEmail", email: " Me@Example.com " }));
    expect(await json(response)).toEqual({ ok: true, revision: 4, expires_at: "2027-02-26T07:15:00Z" });
    const keys = emailKeys({ current: SECRET, previous: null }, ACCOUNT, "me@example.com");
    expect(calledWith("booking_notify_email_start")[0]).toEqual({ account: ACCOUNT, email: "me@example.com", global_hmac: keys?.global });
    expect(afterQueue).toHaveLength(1);
    db.rpcs.set("booking_notify_email_start", () => raise("limit", "notify_code"));
    const limited = await route.POST(post({ action: "notifyEmail", email: "me@example.com" }));
    expect(limited.status).toBe(429);
    expect((await json(limited)).reason).toBe("notify_code");
    expect((await route.POST(post({ action: "notifyEmail", email: "no address" }))).status).toBe(400);
  });

  it("maps the database's refusals: taken 409, notice 409, state 409, too_late 409, agreed 409, option 410, notFound 404, key_reuse 422, forbidden 403", async () => {
    const cases: [string, number, string][] = [
      ["taken", 409, "taken"],
      ["closed", 409, "taken"],
      ["notice", 409, "notice"],
      ["state", 409, "state"],
      ["too_late", 409, "too_late"],
      ["agreed", 409, "agreed"],
      ["option", 410, "option"],
      ["service", 410, "option"],
      ["notFound", 404, "notFound"],
      ["key_reuse", 422, "key_reuse"],
      ["forbidden", 403, "forbidden"],
    ];
    for (const [code, status, error] of cases) {
      db.rpcs.set("booking_owner_move", () => raise(code));
      const response = await route.POST(post({ action: "move", booking: BOOKING, startsAt: "2027-03-03T10:00:00.000Z", optionId: OPTION, key: KEY, override: true }));
      expect([code, response.status, (await json(response)).error]).toEqual([code, status, error]);
    }
    // Which of the two is missing goes along: the screen says it in words (§17). Without a detail it is the contract.
    for (const [detail, reason] of [["dpa", "dpa"], ["health", "health"], [undefined, "dpa"]] as const) {
      db.rpcs.set("booking_owner_add", () => raise("agreement", detail));
      const refusedEntry = await route.POST(post(entry()));
      expect([refusedEntry.status, await json(refusedEntry)]).toEqual([409, { ok: false, error: "agreement", reason }]);
    }
    db.rpcs.set("booking_owner_add", () => raise("invalid", "phone"));
    const invalid = await route.POST(post(entry()));
    expect([invalid.status, await json(invalid)]).toEqual([400, { ok: false, error: "invalid", field: "phone" }]);
  });

  it("55P03 and 40P01 are 503 busy_retry with Retry-After: 2; nothing is claimed", async () => {
    for (const code of ["55P03", "40P01"]) {
      db.rpcs.set("booking_owner_cancel", () => ({ data: null, error: { code, message: "lock" } }));
      const response = await route.POST(post({ action: "cancel", booking: BOOKING }));
      expect(response.status).toBe(503);
      expect(response.headers.get("retry-after")).toBe("2");
      expect(await json(response)).toEqual({ ok: false, error: "busy_retry" });
    }
    expect(calledWith("booking_notifications_claim_ids")).toEqual([]);
  });

  it("times: the account's own availability without the booking, by its username; a range over 31 days is refused", async () => {
    db.rpcs.set("booking_availability", () => ({ data: null, error: null }));
    const response = await route.POST(post({ action: "times", booking: BOOKING, fromDay: "2027-03-01", toDay: "2027-03-07" }));
    expect(await json(response)).toEqual({ ok: true, rows: null });
    expect(calledWith("booking_availability")[0]).toEqual({ handle: "mila", from_day: "2027-03-01", to_day: "2027-03-07", except_booking: BOOKING });
    expect((await route.POST(post({ action: "times", booking: BOOKING, fromDay: "2027-03-01", toDay: "2027-05-01" }))).status).toBe(400);
  });
});

describe("POST /api/bookings/owner: calendarRead (plan B7)", () => {
  const CONNECTION = "3f2b1a0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c";
  const CLAIM = "4a3c2b1d-0e9f-4a8b-9c7d-6e5f4a3b2c1d";
  const ADDRESS = "https://calendar.example.org/private-7f3a9c/basic.ics";
  const claimed = {
    id: CONNECTION,
    profile_id: ACCOUNT,
    claim: CLAIM,
    url: ADDRESS,
    etag: null,
    last_modified: null,
    time_zone: "Europe/Berlin",
    window_from: "2027-02-25T07:00:00+00:00",
    window_to: "2027-05-09T07:00:00+00:00",
    own_ids: [],
  };
  const file = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:1", "DTSTART:20270301T090000Z", "DTEND:20270301T100000Z", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  const readNow = (connection: unknown = CONNECTION) => route.POST(post({ action: "calendarRead", connection }));

  beforeEach(() => {
    calendarSite.mockReset();
    calendarSite.mockResolvedValue({ ok: true, url: ADDRESS, status: 200, contentType: "text/calendar", body: file, etag: '"v1"' });
    db.rpcs.set("booking_calendars_claim", () => ({ data: [claimed], error: null }));
    db.rpcs.set("booking_calendar_store", () => ({ data: true, error: null }));
    db.rpcs.set("is_active", () => ({ data: true, error: null }));
  });

  it("reads the signed-in account's calendar before it answers and stores it; the answer holds nothing of the address", async () => {
    const response = await readNow();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await json(response)).toEqual({ ok: true });
    expect(calledWith("booking_calendars_claim")).toEqual([{ max_rows: 1, lease_seconds: 60, min_age_seconds: 60, connection: CONNECTION, account: ACCOUNT }]);
    expect(calendarSite).toHaveBeenCalledTimes(1);
    expect(calledWith("booking_calendar_store")).toMatchObject([
      { connection: CONNECTION, claim: CLAIM, spans: [{ start: "2027-03-01T09:00:00.000Z", end: "2027-03-01T10:00:00.000Z", allDay: false }], etag: '"v1"', window_end: claimed.window_to },
    ]);
    expect(afterQueue).toHaveLength(0);
    // The longest read (the file's 15 s, the parser's 3 s) ends well before the function does.
    expect(CALENDAR_FETCH_MS + CALENDAR_PARSE_MS + 5_000).toBeLessThan(route.maxDuration * 1_000);
  });

  it("answers 200 for a calendar that cannot be read too: its state in the list says so", async () => {
    calendarSite.mockResolvedValue({ ok: false, reason: "notFound", status: 404 });
    db.rpcs.set("booking_calendar_failed", () => ({ data: "broken", error: null }));
    const response = await readNow();
    expect([response.status, await json(response)]).toEqual([200, { ok: true }]);
    expect(calledWith("booking_calendar_failed")).toEqual([{ connection: CONNECTION, claim: CLAIM, code: "gone", permanent: true }]);
  });

  it("429 tooSoon with the wait while the last read is under a minute old or running", async () => {
    db.rpcs.set("booking_calendars_claim", () => ({ data: [], error: null }));
    db.tables.set("connections", { data: { id: CONNECTION }, error: null });
    const response = await readNow();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect(await json(response)).toEqual({ ok: false, error: "tooSoon" });
    expect(calendarSite).not.toHaveBeenCalled();
  });

  it("403 forbidden for a suspended account: the claim hands out none of its calendars", async () => {
    db.rpcs.set("booking_calendars_claim", () => ({ data: [], error: null }));
    db.rpcs.set("is_active", () => ({ data: false, error: null }));
    db.tables.set("connections", { data: { id: CONNECTION }, error: null });
    const response = await readNow();
    expect([response.status, await json(response)]).toEqual([403, { ok: false, error: "forbidden" }]);
    expect(calledWith("is_active")).toEqual([{ account: ACCOUNT }]);
    expect(calendarSite).not.toHaveBeenCalled();
  });

  it("404 for a calendar that is gone or another account's", async () => {
    db.rpcs.set("booking_calendars_claim", () => ({ data: [], error: null }));
    const response = await readNow();
    expect([response.status, await json(response)]).toEqual([404, { ok: false, error: "notFound" }]);
    expect(calendarSite).not.toHaveBeenCalled();
  });

  it("takes a calendar's id and nothing else (400), and maps the database's trouble as every action does", async () => {
    for (const body of [{ action: "calendarRead" }, { action: "calendarRead", connection: "x" }, { action: "calendarRead", connection: CONNECTION, url: ADDRESS }, { action: "calendarRead", connection: CONNECTION, account: OTHER }]) {
      expect((await route.POST(post(body))).status).toBe(400);
    }
    expect(db.calls).toEqual([]);
    db.rpcs.set("booking_calendars_claim", () => ({ data: null, error: { code: "PGRST202", message: "no such function" } }));
    expect((await readNow()).status).toBe(503);
    db.rpcs.set("booking_calendars_claim", () => ({ data: null, error: { code: "40P01", message: "deadlock" } }));
    const locked = await readNow();
    expect([locked.status, await json(locked)]).toEqual([503, { ok: false, error: "busy_retry" }]);
  });
});
