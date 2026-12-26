import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Auth from "@/features/account/server/auth";
import type { AvailabilityRows } from "@/features/bookings/slots";
import type * as Flags from "@/lib/flags";

/**
 * The visitor routes against ADR 0110 §5's map and §8–§10's rules (plan B3 acceptance), with the database stubbed: each
 * test says what an RPC answers and checks what the route sends back and what it asked. The local stack proves the same
 * answers end to end in e2e/bookings-routes-real.spec.ts.
 */

const flags = vi.hoisted(() => ({ bookings: true }));
const blocked = vi.hoisted(() => ({ value: false }));

interface Answer {
  data: unknown;
  error: unknown;
  count?: number;
}

const db = vi.hoisted(() => ({
  rpcs: new Map<string, (args: Record<string, unknown>) => Answer>(),
  calls: [] as [string, Record<string, unknown>][],
  tables: new Map<string, Answer>(),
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
vi.mock("@/lib/supabase/server", () => {
  const chain = (table: string) => {
    const answer = () => db.tables.get(table) ?? { data: null, error: null, count: 0 };
    const query = {
      select: () => query,
      eq: () => query,
      gt: () => query,
      maybeSingle: () => Promise.resolve(answer()),
      then: (resolve: (value: Answer) => unknown) => Promise.resolve(answer()).then(resolve),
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

const { manageCode, manageToken, formStart } = await import("@/features/bookings/server/tokens");
const { resetBrakes } = await import("@/features/bookings/server/guard");
const { makeReceipt } = await import("@/features/bookings/server/receipt");
const create = await import("./[username]/route");
const slots = await import("./[username]/slots/route");
const status = await import("./[username]/status/route");
const code = await import("./[username]/code/route");
const link = await import("./[username]/link/route");
const email = await import("./[username]/email/route");
const manage = await import("./manage/route");
const ics = await import("./ics/route");

const SECRET = "a-booking-secret-for-the-route-tests-000001";
const secrets = { current: SECRET, previous: null };
const ACCOUNT = "6a1f3c7e-2b4d-4e8f-9a0b-1c2d3e4f5a6b";
const OPTION = "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11";
const BOOKING = "7b2e4d8f-3c5e-4f90-8b1c-2d3e4f5a6b7c";
const KEY = "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77";
const params = (username = "mila") => ({ params: Promise.resolve({ username }) });

/** A POST from the flow's own page, as a browser sends it. */
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3100${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3100",
      "sec-fetch-site": "same-origin",
      "x-forwarded-for": "203.0.113.7",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const booking = (over: Record<string, unknown> = {}) => ({
  optionId: OPTION,
  startsAt: "2027-03-02T09:00:00.000Z",
  name: "Mila Mustermann",
  email: "mila@example.com",
  idempotencyKey: KEY,
  locale: "de",
  ...over,
});

const answerRow = (over: Record<string, unknown> = {}) => ({
  id: BOOKING,
  reference: "LY-7K3M9Q",
  status: "confirmed",
  token_version: 0,
  starts_at: "2027-03-02T09:00:00+00:00",
  ends_at: "2027-03-02T10:00:00+00:00",
  expires_at: null,
  sequence: 0,
  claim: "9d9e8f7a-1111-4222-8333-944455556666",
  notifications: [{ id: "aaaaaaaa-1111-4222-8333-944455556666", kind: "confirmation", recipient: "visitor" }],
  ...over,
});

const rows: AvailabilityRows = {
  timeZone: "Europe/Berlin",
  holidayRegion: null,
  slotStepMinutes: null,
  dailyCap: null,
  hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start: 540, end: 720 })),
  overrides: [],
  timeOff: [],
  holidays: [],
  bookings: [{ start: "2027-03-02T09:00:00Z", end: "2027-03-02T10:00:00Z", before: 0, after: 0 }],
  counts: [],
  options: [{ id: OPTION, serviceId: "s", minutes: 60, before: 0, after: 0, minNoticeMinutes: 0, maxDaysAhead: 365, approval: "auto" }],
};

const manageRow = (over: Record<string, unknown> = {}) => ({
  id: BOOKING,
  reference: "LY-7K3M9Q",
  status: "confirmed",
  starts_at: "2027-03-02T09:00:00+00:00",
  ends_at: "2027-03-02T10:00:00+00:00",
  minutes: 60,
  service_id: "8c3f5e90-4d6f-4a01-9c2d-3e4f5a6b7c8d",
  option_id: OPTION,
  service_title: "Massage",
  price_mode: "fixed",
  price_cents: 6000,
  currency: "EUR",
  place: { kind: "studio", label: "Studio", detail: "Hauptstraße 2, 80331 München" },
  visitor: { name: "Mila Mustermann", email: "mila@example.com", phone: null, address: null, note: null, locale: "de", time_zone: "Europe/Lisbon" },
  expires_at: null,
  sequence: 1,
  token_version: 0,
  reschedules: 0,
  reschedule_max: 3,
  cancel_until: "2027-03-01T09:00:00+00:00",
  account: { username: "mila", display_name: "Mila Studio", time_zone: "Europe/Berlin", policy: null, payment_note: null, legal: null },
  ...over,
});

const raise = (message: string, details?: string) => ({ data: null, error: { code: "P0001", message: `linkyo:${message}`, ...(details ? { details } : {}) } });
const calledWith = (name: string) => db.calls.filter(([called]) => called === name).map(([, args]) => args);
const TOKEN = () => manageToken(secrets, BOOKING, 0);

beforeEach(() => {
  resetBrakes();
  flags.bookings = true;
  blocked.value = false;
  db.rpcs.clear();
  db.calls.length = 0;
  db.tables.clear();
  db.tables.set("profiles", { data: { id: ACCOUNT }, error: null });
  db.tables.set("bookings", { data: { profile_id: ACCOUNT }, error: null });
  db.tables.set("booking_limits", { data: null, error: null, count: 0 });
  db.rpcs.set("booking_token_version", (args) => ({ data: args.manage_id === BOOKING ? 0 : null, error: null }));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-02-26T07:00:00Z"));
  vi.stubEnv("BOOKING_TOKEN_SECRET", SECRET);
  vi.stubEnv("BOOKING_EMAIL_FROM", "termine@mail.linkyo.app");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  return () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  };
});

describe("POST /api/bookings/<username>: ADR 0110 §5's map", () => {
  it("books: 201 with the booking's state, the manage token and the receipt, never the claim", async () => {
    db.rpcs.set("booking_create", () => ({ data: answerRow(), error: null }));
    const response = await create.POST(post("/api/bookings/mila", booking()), params());
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({
      ok: true,
      booking: { reference: "LY-7K3M9Q", status: "confirmed", startsAt: "2027-03-02T09:00:00.000Z", endsAt: "2027-03-02T10:00:00.000Z", expiresAt: null },
      manageToken: TOKEN(),
      receipt: makeReceipt(secrets, BOOKING, new Date()),
    });
    expect(JSON.stringify(body)).not.toContain("9d9e8f7a");
  });

  it.each([
    ["taken", 409],
    ["busy", 409],
    ["closed", 409],
    ["cap", 409],
  ])("%s: %i with the three nearest free times", async (answer, statusCode) => {
    db.rpcs.set("booking_create", () => raise(answer));
    db.rpcs.set("booking_availability", () => ({ data: rows, error: null }));
    const response = await create.POST(post("/api/bookings/mila", booking()), params());
    expect(response.status).toBe(statusCode);
    const body = (await response.json()) as { ok: boolean; error: string; nearest: { start: string }[] };
    expect(body.ok).toBe(false);
    expect(body.error).toBe(answer);
    expect(body.nearest.map((slot) => slot.start)).toEqual(["2027-03-01T10:00:00.000Z", "2027-03-02T08:00:00.000Z", "2027-03-02T10:00:00.000Z"]);
  });

  it.each(["notice", "window"])("%s: 409 with its own words (the code) and the nearest times", async (answer) => {
    db.rpcs.set("booking_create", () => raise(answer));
    db.rpcs.set("booking_availability", () => ({ data: rows, error: null }));
    const response = await create.POST(post("/api/bookings/mila", booking()), params());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false, error: answer, nearest: expect.any(Array) as unknown });
  });

  it.each([
    ["service", 410, "service"],
    ["option", 410, "option"],
    ["unavailable", 423, "unavailable"],
    ["notPublic", 404, "notFound"],
    ["key_reuse", 422, "key_reuse"],
  ])("%s: %i %s", async (answer, statusCode, error) => {
    db.rpcs.set("booking_create", () => raise(answer));
    const response = await create.POST(post("/api/bookings/mila", booking()), params());
    expect(response.status).toBe(statusCode);
    expect(await response.json()).toEqual({ ok: false, error });
  });

  it("changed: 409 on its own, the digest and the ticked box passed on", async () => {
    db.rpcs.set("booking_create", () => raise("changed"));
    const response = await create.POST(post("/api/bookings/mila", booking({ agreed: "0123456789abcdef", early: true })), params());
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ ok: false, error: "changed" });
    expect(calledWith("booking_create")[0]?.input).toMatchObject({ agreed: "0123456789abcdef", early_text: expect.stringContaining("{name}") as unknown });
  });

  it("limit: 429 with Retry-After and the reason", async () => {
    db.rpcs.set("booking_create", () => raise("limit", "account_holds"));
    const response = await create.POST(post("/api/bookings/mila", booking()), params());
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("600");
    expect(await response.json()).toEqual({ ok: false, error: "limit", reason: "account_holds", retryAfter: 600 });
  });

  it("55P03 (lock_timeout): 503 busy_retry with Retry-After: 2", async () => {
    db.rpcs.set("booking_create", () => ({ data: null, error: { code: "55P03", message: "canceling statement due to lock timeout" } }));
    const response = await create.POST(post("/api/bookings/mila", booking()), params());
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("2");
    expect(await response.json()).toEqual({ ok: false, error: "busy_retry" });
  });

  it("the honeypot: refused without asking the database", async () => {
    const response = await create.POST(post("/api/bookings/mila", booking({ homepage: "https://spam.example" })), params());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "invalid" });
    expect(db.calls).toEqual([]);
  });

  it("a too fast or missing form start asks for the code (escalate), never a refusal", async () => {
    db.rpcs.set("booking_create", () => ({ data: answerRow({ status: "pending_code", expires_at: "2027-02-26T07:10:00+00:00" }), error: null }));
    const fast = formStart(secrets, "mila", new Date(Date.now() - 1_000));
    for (const extra of [{}, { formStart: fast }, { formStart: "forged.value" }]) {
      db.calls.length = 0;
      const response = await create.POST(post("/api/bookings/mila", booking(extra)), params());
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({ ok: true, booking: { status: "pending_code" } });
      expect((calledWith("booking_create")[0]?.input as Record<string, unknown>).escalate).toBe(true);
    }
    db.calls.length = 0;
    await create.POST(post("/api/bookings/mila", booking({ formStart: formStart(secrets, "mila", new Date(Date.now() - 30_000)) })), params());
    expect((calledWith("booking_create")[0]?.input as Record<string, unknown>).escalate).toBe(false);
  });

  it("refuses a POST from another site or with no origin at all (403), and a blocked address", async () => {
    for (const headers of [
      { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      { origin: "https://evil.example", "sec-fetch-site": "" },
      { "sec-fetch-site": "same-site" },
    ]) {
      const response = await create.POST(post("/api/bookings/mila", booking(), headers), params());
      expect(response.status, JSON.stringify(headers)).toBe(403);
    }
    const bare = new Request("http://localhost:3100/api/bookings/mila", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(booking()) });
    expect((await create.POST(bare, params())).status).toBe(403);
    blocked.value = true;
    expect((await create.POST(post("/api/bookings/mila", booking()), params())).status).toBe(403);
    expect(calledWith("booking_create")).toEqual([]);
  });

  it("refuses a body over 4 KB (413) and one that is no JSON (400)", async () => {
    const large = await create.POST(post("/api/bookings/mila", booking({ note: "x".repeat(5000) })), params());
    expect(large.status).toBe(413);
    expect(await large.json()).toEqual({ ok: false, error: "tooLarge" });
    expect((await create.POST(post("/api/bookings/mila", "{not json"), params())).status).toBe(400);
    expect(calledWith("booking_create")).toEqual([]);
  });

  it("does not exist with the flag off (404, no body), and answers GET with 405", async () => {
    expect(create.GET().status).toBe(405);
    expect(create.GET().headers.get("allow")).toBe("POST");
    flags.bookings = false;
    const off = await create.POST(post("/api/bookings/mila", booking()), params());
    expect(off.status).toBe(404);
    expect(await off.text()).toBe("");
    expect(create.GET().status).toBe(404);
    expect(db.calls).toEqual([]);
  });

  it("answers 503 unavailable without the booking secret, and nothing reaches the database", async () => {
    vi.stubEnv("BOOKING_TOKEN_SECRET", "short");
    const response = await create.POST(post("/api/bookings/mila", booking()), params());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: "unavailable" });
    expect(db.calls).toEqual([]);
  });
});

describe("POST /api/bookings/<username>/status (EW19, EG6)", () => {
  it("answers {status, mail} for this creator's booking with that key, and nothing else", async () => {
    db.rpcs.set("booking_status", () => ({ data: { status: "confirmed", mail: "accepted" }, error: null }));
    const response = await status.POST(post("/api/bookings/mila/status", { key: KEY.toUpperCase() }), params("Mila"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "confirmed", mail: "accepted" });
    expect(calledWith("booking_status")).toEqual([{ handle: "mila", request_key: KEY }]);
  });

  it("is a 404 for a key of another creator (booking_status is scoped to the handle) and refuses a GET (405)", async () => {
    db.rpcs.set("booking_status", () => ({ data: null, error: null }));
    expect((await status.POST(post("/api/bookings/chili/status", { key: KEY }), params("chili"))).status).toBe(404);
    expect((await status.POST(post("/api/bookings/mila/status", { key: KEY, receipt: "x" }), params())).status).toBe(400);
    const get = status.GET();
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
  });

  it("maps 55P03 to 503 busy_retry with Retry-After: 2", async () => {
    db.rpcs.set("booking_status", () => ({ data: null, error: { code: "55P03" } }));
    const response = await status.POST(post("/api/bookings/mila/status", { key: KEY }), params());
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("2");
  });
});

describe("GET /api/bookings/<username>/slots", () => {
  const get = (query: string) => slots.GET(new Request(`http://localhost:3100/api/bookings/mila/slots?${query}`, { headers: { "x-forwarded-for": "203.0.113.9" } }), params());

  it("answers the week's days in the creator's zone, no-store", async () => {
    db.rpcs.set("booking_availability", () => ({ data: rows, error: null }));
    const response = await get(`option=${OPTION}&from=2027-03-01&days=7`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { timeZone: string; days: { day: string; slots: unknown[] }[] };
    expect(body.timeZone).toBe("Europe/Berlin");
    expect(body.days.map((day) => day.day)).toEqual(["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-06", "2027-03-07"]);
    expect(body.days[1]?.slots).toHaveLength(2);
    expect(calledWith("booking_availability")).toEqual([{ handle: "mila", from_day: "2027-03-01", to_day: "2027-03-07" }]);
  });

  it("refuses a bad option, date or range (400), a gone option (410), no offer (423) and no public page (404)", async () => {
    expect((await get("option=x&from=2027-03-01")).status).toBe(400);
    expect((await get(`option=${OPTION}&from=2027-02-31`)).status).toBe(400);
    expect((await get(`option=${OPTION}&from=2027-03-01&days=32`)).status).toBe(400);
    db.rpcs.set("booking_availability", () => ({ data: { ...rows, options: [] }, error: null }));
    expect((await get(`option=${OPTION}&from=2027-03-01`)).status).toBe(410);
    db.rpcs.set("booking_availability", () => ({ data: null, error: null }));
    db.rpcs.set("public_page", () => ({ data: { page: {} }, error: null }));
    expect((await get(`option=${OPTION}&from=2027-03-01`)).status).toBe(423);
    db.rpcs.set("public_page", () => ({ data: null, error: null }));
    expect((await get(`option=${OPTION}&from=2027-03-01`)).status).toBe(404);
  });
});

describe("POST /api/bookings/<username>/email: the correction (ADR 0110 §8)", () => {
  it("is refused with only the success address (the receipt), and with a wrong token: booking_email_correct is never asked", async () => {
    const receipt = makeReceipt(secrets, BOOKING, new Date());
    expect((await email.POST(post("/api/bookings/mila/email", { receipt, email: "neu@example.com" }), params())).status).toBe(400);
    expect((await email.POST(post(`/api/bookings/mila/email?receipt=${receipt}`, { email: "neu@example.com" }), params())).status).toBe(400);
    const forged = manageToken({ current: "someone-elses-secret-of-forty-bytes-00003", previous: null }, BOOKING, 0);
    const wrong = await email.POST(post("/api/bookings/mila/email", { token: forged, email: "neu@example.com" }), params());
    expect(wrong.status).toBe(404);
    expect(calledWith("booking_email_correct")).toEqual([]);
  });

  it("corrects with the manage token and answers the new token (token_version raised)", async () => {
    db.rpcs.set("booking_email_correct", () => ({ data: answerRow({ token_version: 1, claim: "c" }), error: null }));
    const response = await email.POST(post("/api/bookings/mila/email", { token: TOKEN(), email: " Neu@Example.com " }), params());
    expect(response.status).toBe(200);
    const body = (await response.json()) as { manageToken: string };
    expect(body.manageToken).toBe(manageToken(secrets, BOOKING, 1));
    const [args] = calledWith("booking_email_correct");
    expect(args).toMatchObject({ manage_id: BOOKING, manage_version: 0, new_email: "neu@example.com" });
    expect(args?.address_hmac).toMatch(/^[0-9a-f]{64}$/);
    expect(args?.global_hmac).toMatch(/^[0-9a-f]{64}$/);
  });

  it("answers once and too_late with 409, and a lock wait with 503 busy_retry", async () => {
    for (const [answer, statusCode] of [
      ["once", 409],
      ["too_late", 409],
    ] as const) {
      db.rpcs.set("booking_email_correct", () => raise(answer));
      const response = await email.POST(post("/api/bookings/mila/email", { token: TOKEN(), email: "neu@example.com" }), params());
      expect(response.status).toBe(statusCode);
      expect(await response.json()).toEqual({ ok: false, error: answer });
    }
    db.rpcs.set("booking_email_correct", () => ({ data: null, error: { code: "55P03" } }));
    const busy = await email.POST(post("/api/bookings/mila/email", { token: TOKEN(), email: "neu@example.com" }), params());
    expect(busy.status).toBe(503);
    expect(busy.headers.get("retry-after")).toBe("2");
  });
});

describe("POST /api/bookings/<username>/code: the hold's code", () => {
  it("confirms with the manage token, says how many tries are left after a wrong code, and maps limits", async () => {
    db.rpcs.set("booking_code", (args) =>
      args.code === "123456" ? { data: { ...answerRow(), ok: true }, error: null } : { data: { ...answerRow({ status: "pending_code" }), ok: false, tries_left: 4 }, error: null },
    );
    const right = await code.POST(post("/api/bookings/mila/code", { token: TOKEN(), action: "confirm", code: " 123456 " }), params());
    expect(await right.json()).toMatchObject({ ok: true, accepted: true, booking: { status: "confirmed" } });
    expect(calledWith("booking_code")[0]).toEqual({ hold_id: BOOKING, code_action: "confirm", code: "123456" });
    const wrong = await code.POST(post("/api/bookings/mila/code", { token: TOKEN(), action: "confirm", code: "000000" }), params());
    expect(await wrong.json()).toMatchObject({ ok: true, accepted: false, triesLeft: 4 });
    db.rpcs.set("booking_code", () => raise("limit", "extend"));
    const extend = await code.POST(post("/api/bookings/mila/code", { token: TOKEN(), action: "extend" }), params());
    expect(extend.status).toBe(429);
    expect(extend.headers.get("retry-after")).toBe("600");
  });

  it("is a 404 for a wrong token and never asks booking_code", async () => {
    const response = await code.POST(post("/api/bookings/mila/code", { token: manageToken(secrets, KEY, 0), action: "confirm", code: "123456" }), params());
    expect(response.status).toBe(404);
    expect(calledWith("booking_code")).toEqual([]);
  });
});

describe("POST /api/bookings/<username>/link", () => {
  it("answers the same whether or not the address has bookings, the account exists or the database sent anything", async () => {
    db.rpcs.set("booking_link_resend", () => ({ data: { sent: false }, error: null }));
    const nothing = await link.POST(post("/api/bookings/mila/link", { email: "kim@example.com" }), params());
    db.rpcs.set("booking_link_resend", () => ({ data: { sent: true, claim: "c", notifications: [] }, error: null }));
    const sent = await link.POST(post("/api/bookings/mila/link", { email: "kim@example.com" }), params());
    db.tables.set("profiles", { data: null, error: null });
    const nobody = await link.POST(post("/api/bookings/nobody/link", { email: "kim@example.com" }), params("nobody"));
    for (const response of [nothing, sent, nobody]) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    }
  });

  it("asks under the previous secret too during a rotation, counting the IP key once", async () => {
    vi.stubEnv("BOOKING_TOKEN_SECRET_PREVIOUS", "an-old-booking-secret-of-forty-bytes-0001");
    db.rpcs.set("booking_link_resend", () => ({ data: { sent: false }, error: null }));
    await link.POST(post("/api/bookings/mila/link", { email: "kim@example.com" }), params());
    const asked = calledWith("booking_link_resend");
    expect(asked).toHaveLength(2);
    expect(asked[0]?.ip_key).toMatch(/^[0-9a-f]{64}$/);
    expect(asked[1]).not.toHaveProperty("ip_key");
    expect(asked[0]?.hmac).not.toBe(asked[1]?.hmac);
  });
});

describe("POST /api/bookings/manage (ADR 0110 §9)", () => {
  beforeEach(() => {
    db.rpcs.set("booking_for_manage", (args) => ({ data: args.manage_id === BOOKING && args.manage_version === 0 ? manageRow() : null, error: null }));
  });

  it("shows the booking for its token, and a generic 404 for a token of another id or under another secret", async () => {
    const response = await manage.POST(post("/api/bookings/manage", { token: TOKEN(), action: "view" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, booking: { reference: "LY-7K3M9Q", serviceTitle: "Massage", changeable: true, account: { username: "mila" } } });
    for (const token of [manageToken(secrets, KEY, 0), manageToken({ current: "someone-elses-secret-of-forty-bytes-00003", previous: null }, BOOKING, 0), "x"]) {
      const refused = await manage.POST(post("/api/bookings/manage", { token, action: "view" }));
      expect(refused.status).toBe(404);
      expect(await refused.json()).toEqual({ ok: false, error: "notFound" });
    }
  });

  it("opens with the reference and the manage code, never stored, and locks a reference after five wrong codes", async () => {
    db.rpcs.set("booking_id_by_reference", () => ({ data: { id: BOOKING, token_version: 0 }, error: null }));
    const typed = manageCode(secrets, BOOKING, 0).toLowerCase();
    const opened = await manage.POST(post("/api/bookings/manage", { reference: "ly-7k3m9q", code: `${typed.slice(0, 5)}-${typed.slice(5)}`, action: "view" }));
    expect(opened.status).toBe(200);
    expect(calledWith("booking_id_by_reference")).toEqual([{ ref: "LY-7K3M9Q" }]);
    const wrong = await manage.POST(post("/api/bookings/manage", { reference: "LY-7K3M9Q", code: "0000000000", action: "view" }));
    expect(wrong.status).toBe(404);
    expect(calledWith("booking_limit_take")).toHaveLength(1);
    db.tables.set("booking_limits", { data: null, error: null, count: 5 });
    const locked = await manage.POST(post("/api/bookings/manage", { reference: "LY-7K3M9Q", code: manageCode(secrets, BOOKING, 0), action: "view" }));
    expect(locked.status).toBe(429);
    expect(locked.headers.get("retry-after")).toBe("3600");
  });

  it("cancels, moves (409 with the nearest times, the booking left out) and forgets", async () => {
    db.rpcs.set("booking_visitor_cancel", () => ({ data: answerRow({ status: "cancelled_visitor" }), error: null }));
    const cancelled = await manage.POST(post("/api/bookings/manage", { token: TOKEN(), action: "cancel", reason: "krank", idempotencyKey: KEY }));
    expect(await cancelled.json()).toMatchObject({ ok: true, booking: { status: "cancelled_visitor" } });
    expect(calledWith("booking_visitor_cancel")[0]).toEqual({ manage_id: BOOKING, manage_version: 0, reason: "krank", request_key: KEY });

    db.rpcs.set("booking_visitor_reschedule", () => raise("taken"));
    db.rpcs.set("booking_availability", () => ({ data: rows, error: null }));
    const taken = await manage.POST(post("/api/bookings/manage", { token: TOKEN(), action: "reschedule", startsAt: "2027-03-02T09:00:00Z", idempotencyKey: KEY }));
    expect(taken.status).toBe(409);
    expect(await taken.json()).toMatchObject({ ok: false, error: "taken", nearest: expect.any(Array) as unknown });
    expect(calledWith("booking_availability")[0]).toMatchObject({ handle: "mila", except_booking: BOOKING });
    const [move] = calledWith("booking_visitor_reschedule");
    expect(move).toMatchObject({ manage_id: BOOKING, manage_version: 0, move_to: "2027-03-02T09:00:00.000Z", move_option: OPTION, move_key: KEY });
    expect(move?.move_hash).toMatch(/^[0-9a-f]{64}$/);

    db.rpcs.set("booking_visitor_reschedule", () => ({ data: null, error: { code: "55P03" } }));
    const busy = await manage.POST(post("/api/bookings/manage", { token: TOKEN(), action: "reschedule", startsAt: "2027-03-02T10:00:00Z", idempotencyKey: KEY }));
    expect(busy.status).toBe(503);
    expect(busy.headers.get("retry-after")).toBe("2");

    db.rpcs.set("booking_visitor_forget", () => raise("state"));
    expect((await manage.POST(post("/api/bookings/manage", { token: TOKEN(), action: "forget" }))).status).toBe(409);
  });

  it("answers 410 option for a move once the creator deleted the booking's option, and still shows the booking", async () => {
    db.rpcs.set("booking_for_manage", () => ({ data: manageRow({ option_id: null, service_id: null }), error: null }));
    const gone = await manage.POST(post("/api/bookings/manage", { token: TOKEN(), action: "reschedule", startsAt: "2027-03-02T10:00:00Z", idempotencyKey: KEY }));
    expect(gone.status).toBe(410);
    expect(await gone.json()).toEqual({ ok: false, error: "option" });
    expect(calledWith("booking_visitor_reschedule")).toEqual([]);
    const shown = await manage.POST(post("/api/bookings/manage", { token: TOKEN(), action: "view" }));
    expect(shown.status).toBe(200);
    expect(await shown.json()).toMatchObject({ ok: true, booking: { serviceId: null, optionId: null, serviceTitle: "Massage" } });
    // Another option than the booking's is the database's refusal (booking_visitor_reschedule), passed on as 410.
    db.rpcs.set("booking_for_manage", () => ({ data: manageRow(), error: null }));
    db.rpcs.set("booking_visitor_reschedule", () => raise("option"));
    const other = await manage.POST(
      post("/api/bookings/manage", { token: TOKEN(), action: "reschedule", startsAt: "2027-03-02T10:00:00Z", optionId: BOOKING, idempotencyKey: KEY }),
    );
    expect(other.status).toBe(410);
    expect(await other.json()).toEqual({ ok: false, error: "option" });
    expect(calledWith("booking_visitor_reschedule")[0]).toMatchObject({ move_option: BOOKING });
  });

  it("closes 30 days after the end, and a GET changes nothing (405)", async () => {
    vi.setSystemTime(new Date("2027-04-02T10:00:01Z"));
    expect((await manage.POST(post("/api/bookings/manage", { token: TOKEN(), action: "view" }))).status).toBe(404);
    expect(manage.GET().status).toBe(405);
  });
});

describe("POST /api/bookings/ics", () => {
  beforeEach(() => {
    db.rpcs.set("booking_for_manage", () => ({ data: manageRow(), error: null }));
  });

  it("answers the visitor's invite as an attachment for a valid token, from a form without JavaScript too", async () => {
    const form = new Request("http://localhost:3100/api/bookings/ics", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "http://localhost:3100", "sec-fetch-site": "same-origin" },
      body: new URLSearchParams({ token: TOKEN() }).toString(),
    });
    const response = await ics.POST(form);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="LY-7K3M9Q.ics"');
    expect(response.headers.get("cache-control")).toBe("no-store");
    // Unfolded: long lines are folded at 75 octets.
    const file = (await response.text()).replace(/\r\n /g, "");
    expect(file).toContain(`UID:${BOOKING}`);
    expect(file).toContain("METHOD:REQUEST");
    expect(file).toContain("SEQUENCE:1");
    expect(file).toContain("mailto:termine@mail.linkyo.app");
    expect(file).toContain("mailto:mila@example.com");
    expect(file).toContain(`/de/termin#${TOKEN()}`);
    expect(file).toContain("Buchungsnummer: LY-7K3M9Q");
  });

  it("refuses a request that is not confirmed (409), a wrong token (404) and a GET (405)", async () => {
    db.rpcs.set("booking_for_manage", () => ({ data: manageRow({ status: "requested" }), error: null }));
    expect((await ics.POST(post("/api/bookings/ics", { token: TOKEN() }))).status).toBe(409);
    expect((await ics.POST(post("/api/bookings/ics", { token: manageToken(secrets, KEY, 0) }))).status).toBe(404);
    const get = ics.GET();
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
  });
});
