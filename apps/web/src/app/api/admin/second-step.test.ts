import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The team's second step in the routes (H2.1, ADR 0128): when the database refuses a member for want of the second step
 * or of a fresh code, each route answers 403 with that word, never "forbidden", so the console can ask for the code and
 * send the same request again. The database refused before it changed anything, so no money moves and nothing is deleted.
 */

interface State {
  /** What each function of the database refuses with; the rest answer `null`. */
  refuse: Record<string, string>;
  data: Record<string, unknown>;
  /** The row of `site_proposals` the member may read. */
  proposal: { order_id: string } | null;
  /** The functions asked, in order. */
  asked: string[];
  /** Work only a passed decision may start. */
  done: string[];
}

const state = vi.hoisted((): State => ({ refuse: {}, data: {}, proposal: null, asked: [], done: [] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/config", async (original) => ({ ...(await original<object>()), supabaseEnabled: true }));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => undefined }));
vi.mock("@/lib/server/user", () => ({
  requireUser: () =>
    Promise.resolve({
      user: { id: "member", email: "team@example.com" },
      db: {
        rpc: (name: string) => {
          state.asked.push(name);
          const word = state.refuse[name];
          return Promise.resolve(word ? { data: null, error: { code: "42501", message: `linkyo:${word}` } } : { data: state.data[name] ?? null, error: null });
        },
        from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: state.proposal, error: null }) }) }) }),
      },
    }),
}));
/** The service side: the contract row a decision reads first, and nothing else. */
const WITHDRAWAL = { received_at: "2026-12-01T10:00:00Z", contract: "Linkyo Pro", order_id: null, entitlement_id: null, profile_id: null, decision: null, refund_cents: null, handled_at: null };
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: WITHDRAWAL, error: null }) }) }) }),
    rpc: (name: string) => {
      // The prepared route reads what is online before it asks to act: a read, not work.
      if (name !== "prepared_page") state.done.push(name);
      return Promise.resolve({ data: null, error: null });
    },
  }),
}));
vi.mock("@/lib/flags", async (original) => ({ ...(await original<object>()), paymentsEnabled: true }));
vi.mock("@/features/payments/server/get-payments", async (original) => ({
  ...(await original<object>()),
  paymentsOff: () => null,
  getPayments: () => {
    state.done.push("stripe");
    throw new Error("no payments in this test");
  },
}));
vi.mock("@/features/creator/revalidate", () => ({
  revalidateCreatorPages: () => state.done.push("revalidate"),
  usernameOf: () => Promise.resolve("mila"),
  projectSlugsOf: () => Promise.resolve([]),
}));
vi.mock("@/lib/server/storage-purge", () => ({
  removeQueued: () => {
    state.done.push("files");
    return Promise.resolve(true);
  },
  removeAccountFiles: () => {
    state.done.push("files");
    return Promise.resolve();
  },
}));
vi.mock("@/features/moderation/server/deps", () => ({
  decideDeps: (db: { rpc: (name: string) => Promise<{ data: unknown; error: null }> }) => ({
    moderate: () => db.rpc("admin_moderate"),
    address: () => Promise.resolve({ username: "mila", slugs: [] }),
    revalidate: () => state.done.push("revalidate"),
  }),
}));
vi.mock("@/features/bookings/server/guard", () => ({ bookingRoutesOn: () => true }));
vi.mock("@/features/ai/server/config", async (original) => ({ ...(await original<object>()), aiConfigured: () => true }));

const ID = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const REASON = "Wiederholt gefälschte Tickets verkauft.";

type Handler = (request: Request, context: { params: Promise<never> }) => Promise<Response>;
const post = async (route: Promise<{ POST: unknown }>, params: Record<string, string>, body: unknown) => {
  const handler = (await route).POST as Handler;
  const response = await handler(new Request("http://localhost/api/admin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), {
    params: Promise.resolve(params as never),
  });
  return { status: response.status, body: (await response.json()) as unknown, store: response.headers.get("cache-control") };
};

const customer = { id: ID };
/** Each route of the console that acts as the member, the function that decides there, and a request it would take. */
const ROUTES = {
  "customers/[id]/delete": { decides: "admin_delete_customer", send: () => post(import("./customers/[id]/delete/route"), customer, {}) },
  "customers/[id]/status, suspending": { decides: "admin_moderate", send: () => post(import("./customers/[id]/status/route"), customer, { next: "suspended", reason: REASON, ground: "terms" }) },
  "customers/[id]/status, letting back in": { decides: "admin_set_status", send: () => post(import("./customers/[id]/status/route"), customer, { next: "active" }) },
  "customers/[id]/billing/refund": { decides: "admin_pro_refund_target", send: () => post(import("./customers/[id]/billing/refund/route"), customer, { invoice: "in_1" }) },
  "customers/[id]/billing/cancel": { decides: "admin_pro_subscription_target", send: () => post(import("./customers/[id]/billing/cancel/route"), customer, {}) },
  "customers/[id]/billing/resume": { decides: "admin_pro_subscription_target", send: () => post(import("./customers/[id]/billing/resume/route"), customer, {}) },
  "orders/[id]/refund": { decides: "admin_refund_order", send: () => post(import("./orders/[id]/refund/route"), customer, {}) },
  "orders/[id]/deliver": { decides: "admin_deliver_proposal", send: () => post(import("./orders/[id]/deliver/route"), customer, { proposalId: ID }) },
  "orders/[id]/ai": { decides: "admin_order", send: () => post(import("./orders/[id]/ai/route"), customer, {}) },
  "contracts/withdrawal/[id]": { decides: "admin_resolve_withdrawal", send: () => post(import("./contracts/[kind]/[id]/route"), { kind: "withdrawal", id: ID }, { action: "rejectWithdrawal", note: "x" }) },
  "contracts/cancellation/[id]": { decides: "admin_resolve_cancellation", send: () => post(import("./contracts/[kind]/[id]/route"), { kind: "cancellation", id: ID }, { action: "endNow", note: "x" }) },
  "contracts/[kind]/[id], handled": { decides: "admin_mark_contract_handled", send: () => post(import("./contracts/[kind]/[id]/route"), { kind: "withdrawal", id: ID }, { action: "handled" }) },
  moderation: { decides: "admin_moderate", send: () => post(import("./moderation/route"), {}, { decision: "unpublish", customer: ID, reason: REASON, ground: "terms" }) },
  "moderation/lift": { decides: "admin_lift_moderation", send: () => post(import("./moderation/lift/route"), {}, { decision: ID, reason: REASON }) },
  "prepared, publishing": { decides: "admin_prepared_page", send: () => post(import("./prepared/route"), {}, { action: "publish", slug: "juna-neu", version: 1 }) },
  "prepared, taking offline": { decides: "admin_prepared_unpublish", send: () => post(import("./prepared/route"), {}, { action: "unpublish", slug: "juna-neu" }) },
  "prepared, deleting": { decides: "admin_prepared_delete", send: () => post(import("./prepared/route"), {}, { action: "delete", slug: "juna-neu" }) },
  "bookings, resending": { decides: "admin_booking_resend", send: () => post(import("./bookings/route"), {}, { action: "resend", reference: "LY-7K3M9Q", notification: ID }) },
  "bookings, cancelling one": { decides: "admin_booking_cancel", send: () => post(import("./bookings/route"), {}, { action: "cancel", reference: "LY-7K3M9Q", reason: "abuse" }) },
  "bookings, cancelling the future ones": { decides: "admin_bookings_cancel_future", send: () => post(import("./bookings/route"), {}, { action: "cancelFuture", customer: ID }) },
} as const;
/** Moderation is not among the sixteen functions that ask for a fresh code (the contract's D6), nor is a resend. */
const NO_STEP_UP = new Set(["admin_moderate", "admin_set_status", "admin_lift_moderation", "admin_order", "admin_deliver_proposal", "admin_mark_contract_handled", "admin_booking_resend", "admin_prepared_page", "admin_prepared_unpublish"]);

// This route brings every page of the code along: on a busy machine reading them takes longer than one test may.
beforeAll(async () => {
  await import("./prepared/route");
}, 60_000);

beforeEach(() => {
  state.refuse = {};
  state.data = {};
  state.proposal = { order_id: ID };
  state.asked = [];
  state.done = [];
});

describe("a member without the second step", () => {
  it.each(Object.entries(ROUTES))("POST %s: 403 mfaRequired, and nothing happens", async (_name, { decides, send }) => {
    state.refuse = { [decides]: "mfaRequired" };
    expect(await send()).toEqual({ status: 403, body: { ok: false, error: "mfaRequired" }, store: "no-store" });
    expect(state.asked.at(-1)).toBe(decides);
    expect(state.done).toEqual([]);
  });

  it.each(Object.entries(ROUTES))("POST %s: a missing right stays 403 forbidden", async (_name, { decides, send }) => {
    state.refuse = { [decides]: "forbidden" };
    expect(await send()).toEqual({ status: 403, body: { ok: false, error: "forbidden" }, store: "no-store" });
    expect(state.done).toEqual([]);
  });
});

describe("an action that asks for a fresh code", () => {
  it.each(Object.entries(ROUTES).filter(([, { decides }]) => !NO_STEP_UP.has(decides)))("POST %s: 403 stepUpRequired, and nothing happens", async (_name, { decides, send }) => {
    state.refuse = { [decides]: "stepUpRequired" };
    expect(await send()).toEqual({ status: 403, body: { ok: false, error: "stepUpRequired" }, store: "no-store" });
    expect(state.done).toEqual([]);
  });
});

/** Row-level security shows a member without the second step no proposal: "not found" would be the wrong word. */
describe("handing over a proposal the member cannot read", () => {
  const { send } = ROUTES["orders/[id]/deliver"];
  const mfa = (ok: boolean) => ({ required: true, ok, here: ok, state: "registered", factor: ID, mailFresh: false });

  it("says mfaRequired when the second step is missing", async () => {
    state.proposal = null;
    state.data = { admin_me: { role: "editor", mfa: mfa(false) } };
    expect(await send()).toEqual({ status: 403, body: { ok: false, error: "mfaRequired" }, store: "no-store" });
    expect(state.asked).toEqual(["admin_me"]);
  });

  it("stays 404 for a member who passed it, on a database without it, for an outsider, and when the answer cannot be had", async () => {
    state.proposal = null;
    for (const me of [{ role: "editor", mfa: mfa(true) }, { role: "editor" }, null]) {
      state.data = { admin_me: me };
      expect((await send()).status).toBe(404);
    }
    state.refuse = { admin_me: "boom" };
    expect(await send()).toEqual({ status: 404, body: { ok: false, error: "notFound" }, store: "no-store" });
  });

  it("stays 404 for another order's proposal, without asking who is calling", async () => {
    state.proposal = { order_id: "11111111-2222-4333-8444-555555555555" };
    expect((await send()).status).toBe(404);
    expect(state.asked).toEqual([]);
  });
});

/** `admin_order` refuses with the word before `has_permission` could only say "no". */
describe("a team draft with AI", () => {
  const { send } = ROUTES["orders/[id]/ai"];

  it("asks for the order first, then for the right to edit pages", async () => {
    state.data = { admin_order: { package: "start" }, has_permission: false };
    expect(await send()).toEqual({ status: 403, body: { ok: false, error: "forbidden" }, store: "no-store" });
    expect(state.asked).toEqual(["admin_order", "has_permission"]);
  });
});
