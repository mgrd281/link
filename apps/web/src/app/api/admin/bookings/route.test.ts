import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as NextServer from "next/server";

/**
 * The team's route (programme B8 item 1a) with Auth and the database stubbed: the member's own client decides, never the
 * service role; the rows a call wrote are claimed by id and sent after the answer; the refusals keep their words. The
 * second step's 403s are in ../second-step.test.ts; the local stack proves the rest in e2e/bookings-admin-real-app.spec.ts.
 */
interface Answer {
  data: unknown;
  error: unknown;
}
interface State {
  on: boolean;
  /** The calls made with the member's client, and with the service role's. */
  asMember: [string, unknown][];
  asServer: [string, unknown][];
  answers: Map<string, Answer>;
  after: (() => unknown)[];
  /** The service role's client cannot be made (its key is missing), or its claim fails. */
  serverFails: boolean;
  /** The creators told of a mass cancellation (creator-mail.ts), and whether that e-mail went out. */
  told: [string, number][];
  mailed: boolean;
}

const state = vi.hoisted((): State => ({ on: true, asMember: [], asServer: [], answers: new Map(), after: [], serverFails: false, told: [], mailed: true }));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof NextServer>()), after: (work: () => unknown) => void state.after.push(work) }));
vi.mock("@/features/bookings/server/guard", () => ({ bookingRoutesOn: () => state.on }));
vi.mock("@/lib/server/user", () => ({
  requireUser: (request: Request) =>
    Promise.resolve(
      request.headers.get("authorization") === "Bearer good"
        ? {
            user: { id: request.headers.get("x-member") ?? "member", email: "team@example.com" },
            db: {
              rpc: (name: string, args: unknown) => {
                state.asMember.push([name, args]);
                return Promise.resolve(state.answers.get(name) ?? { data: null, error: null });
              },
            },
          }
        : Response.json({ ok: false, error: "unauthorized" }, { status: 401 }),
    ),
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => {
    if (state.serverFails) throw new TypeError("no key for mira@example.com");
    return {
    rpc: (name: string, args: { ids: string[] }) => {
      state.asServer.push([name, args]);
      return Promise.resolve({ data: args.ids.map((id) => ({ id, claim: `claim-${id.slice(0, 1)}`, kind: "cancelled", recipient: "visitor" })), error: null });
    },
    };
  },
}));
vi.mock("@/features/admin/bookings/creator-mail", () => ({
  mailCancelledCreator: (customer: string, cancelled: number) => {
    state.told.push([customer, cancelled]);
    return Promise.resolve(state.mailed);
  },
}));
const { POST, GET, DELETE } = await import("./route");

const CUSTOMER = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const VISITOR_ROW = "aaaaaaaa-1111-4222-8333-944455556666";
const OWNER_ROW = "bbbbbbbb-1111-4222-8333-944455556666";
const REFERENCE = "LY-7K3M9Q";

const call = async (body: unknown, headers: Record<string, string> = {}) => {
  const response = await POST(
    new Request("http://localhost/api/admin/bookings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer good", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : (JSON.parse(text) as unknown), headers: response.headers };
};
const refuse = (name: string, message: string, details?: string, code = "P0001") => state.answers.set(name, { data: null, error: { code, message, ...(details ? { details } : {}) } });

const resend = { action: "resend", reference: REFERENCE, notification: VISITOR_ROW };
const cancel = { action: "cancel", reference: REFERENCE, reason: "creator_asked" };
const cancelFuture = { action: "cancelFuture", customer: CUSTOMER };

beforeEach(() => {
  state.on = true;
  state.asMember.length = state.asServer.length = state.after.length = state.told.length = 0;
  state.answers.clear();
  state.serverFails = false;
  state.mailed = true;
});

describe("the route", () => {
  it("does not exist while bookings are off", async () => {
    state.on = false;
    expect(await call(cancel)).toMatchObject({ status: 404, body: null });
    expect(GET().status).toBe(404);
    expect(state.asMember).toEqual([]);
  });

  it("takes POST from a signed-in member only", async () => {
    expect((await call(cancel, { authorization: "Bearer bad" })).status).toBe(401);
    expect(DELETE().status).toBe(405);
    expect(DELETE().headers.get("allow")).toBe("POST");
    expect(state.asMember).toEqual([]);
  });

  it.each([
    ["no JSON", "{", 400, "input"],
    ["an unknown action", { action: "find", email: "jonas@example.net" }, 400, "action"],
    ["a reference that is none", { ...cancel, reference: "7K3M9Q" }, 400, "reference"],
    ["a reason in one's own words", { ...cancel, reason: "Jonas hat angerufen" }, 400, "reason"],
    ["no reason", { action: "cancel", reference: REFERENCE }, 400, "reason"],
    ["a field too many", { ...cancelFuture, reason: "legal" }, 400, "input"],
  ])("refuses %s before the database is asked", async (_what, body, status, field) => {
    const refused = await call(body);
    expect(refused).toMatchObject({ status, body: { ok: false, error: "invalid", field } });
    expect(state.asMember).toEqual([]);
  });

  it("refuses more than 1 KB, and a member's 31st call in a minute", async () => {
    expect(await call({ ...cancel, reference: "x".repeat(1100) })).toMatchObject({ status: 413, body: { error: "tooLarge" } });
    const answers = [];
    for (let i = 0; i < 31; i += 1) answers.push((await call(resend, { "x-member": "eager" })).status);
    expect(answers.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(answers[30]).toBe(429);
  });
});

describe("what each action does", () => {
  it("resends as the member, claims the row by id and sends it after the answer", async () => {
    state.answers.set("admin_booking_resend", { data: { notifications: [{ id: VISITOR_ROW, kind: "confirmation", recipient: "visitor" }] }, error: null });
    // The reference as somebody typed it.
    expect(await call({ ...resend, reference: " ly 7k3m9q" })).toMatchObject({ status: 200, body: { ok: true } });
    expect(state.asMember).toEqual([["admin_booking_resend", { ref: REFERENCE, notification: VISITOR_ROW }]]);
    expect(state.asServer).toEqual([["booking_notifications_claim_ids", { ids: [VISITOR_ROW], lease_seconds: 60 }]]);
    expect(state.after).toHaveLength(1);
  });

  it("cancels with a code for a reason and sends both copies; the answer names no row and nobody", async () => {
    state.answers.set("admin_booking_cancel", {
      data: { reference: REFERENCE, status: "cancelled_owner", mailed: true, notifications: [{ id: VISITOR_ROW }, { id: OWNER_ROW }] },
      error: null,
    });
    const done = await call(cancel);
    expect(done).toMatchObject({ status: 200 });
    expect(done.body).toEqual({ ok: true, mailed: true });
    expect(done.headers.get("cache-control")).toBe("no-store");
    expect(state.asMember).toEqual([["admin_booking_cancel", { ref: REFERENCE, reason: "creator_asked" }]]);
    expect(state.asServer).toEqual([["booking_notifications_claim_ids", { ids: [VISITOR_ROW, OWNER_ROW], lease_seconds: 60 }]]);
  });

  it("cancels the future bookings and answers the count; every row waits for the job", async () => {
    state.answers.set("admin_bookings_cancel_future", { data: { cancelled: 3 }, error: null });
    expect((await call(cancelFuture)).body).toEqual({ ok: true, cancelled: 3, creatorMailed: true });
    expect(state.asMember).toEqual([["admin_bookings_cancel_future", { customer: CUSTOMER }]]);
    expect(state.asServer).toEqual([]);
    expect(state.after).toEqual([]);
    expect(state.told).toEqual([[CUSTOMER, 3]]);
  });

  it("still answers 200 when the creator's e-mail did not go out, and tells nobody of a cancellation of nothing", async () => {
    state.mailed = false;
    state.answers.set("admin_bookings_cancel_future", { data: { cancelled: 3 }, error: null });
    const unheard = await call(cancelFuture);
    expect(unheard).toMatchObject({ status: 200 });
    expect(unheard.body).toEqual({ ok: true, cancelled: 3, creatorMailed: false });
    state.told.length = 0;
    state.answers.set("admin_bookings_cancel_future", { data: { cancelled: 0 }, error: null });
    expect((await call(cancelFuture)).body).toEqual({ ok: true, cancelled: 0 });
    expect(state.told).toEqual([]);
  });

  it("still answers 200 when the claim fails after the booking is cancelled: the job sends the rows", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.serverFails = true;
    state.answers.set("admin_booking_cancel", { data: { reference: REFERENCE, status: "cancelled_owner", mailed: true, notifications: [{ id: VISITOR_ROW }] }, error: null });
    expect(await call(cancel)).toMatchObject({ status: 200, body: { ok: true, mailed: true } });
    expect(state.after).toEqual([]);
    expect(logged.mock.calls).toEqual([["bookings: team mails wait for the job", "TypeError"]]);
    logged.mockRestore();
  });
});

describe("what the database refuses", () => {
  it.each([
    ["linkyo:notFound", undefined, 404, { error: "notFound" }],
    ["linkyo:state", undefined, 409, { error: "state" }],
    ["linkyo:state", "unknown", 409, { error: "state", reason: "unknown" }],
    ["linkyo:too_late", undefined, 409, { error: "too_late" }],
    ["linkyo:invalid", "kind", 400, { error: "invalid", field: "kind" }],
    ["linkyo:limit", "resend", 429, { error: "limit", reason: "resend" }],
    ["linkyo:limit", "email", 429, { error: "limit", reason: "email" }],
  ])("%s (%s) is %i", async (message, details, status, body) => {
    refuse("admin_booking_resend", message, details);
    const refused = await call(resend);
    expect(refused).toMatchObject({ status, body: { ok: false, ...body } });
    if (status === 429) expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(state.asServer).toEqual([]);
  });

  it("says why the future bookings of an account cannot be cancelled", async () => {
    refuse("admin_bookings_cancel_future", "linkyo:state", "notStopped");
    expect(await call(cancelFuture)).toMatchObject({ status: 409, body: { error: "state", reason: "notStopped" } });
    refuse("admin_bookings_cancel_future", "linkyo:notYourself");
    expect(await call(cancelFuture)).toMatchObject({ status: 409, body: { error: "notYourself" } });
    expect(state.told).toEqual([]);
  });

  it("answers 503 for a lock wait and for a database without the migration", async () => {
    refuse("admin_booking_cancel", "canceling statement due to lock timeout", undefined, "55P03");
    expect(await call(cancel)).toMatchObject({ status: 503, body: { error: "busy_retry" } });
    refuse("admin_booking_cancel", "Could not find the function public.admin_booking_cancel", undefined, "PGRST202");
    expect(await call(cancel)).toMatchObject({ status: 503, body: { error: "unavailable" } });
  });

  it("logs the error's name only", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.answers.set("admin_booking_cancel", new Proxy({ data: null, error: null }, { get: () => { throw new TypeError("Jonas Weber, jonas@example.net"); } }));
    expect(await call(cancel)).toMatchObject({ status: 502, body: { error: "failed" } });
    expect(logged.mock.calls).toEqual([["bookings: team action failed", "TypeError"]]);
    logged.mockRestore();
  });
});
