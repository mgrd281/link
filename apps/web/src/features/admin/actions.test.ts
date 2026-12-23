import { beforeEach, describe, expect, it, vi } from "vitest";

import { useConsoleActions } from "./actions";
import type { Customer } from "./customers/model";
import { STEP_UP_CANCELLED, stepUpAsk } from "./mfa/step-up";

/*
 * The console's actions with real accounts and the second step (H2.1): each one asks for a code when the database wants
 * one and does the same thing once more, says nothing when the member closes the dialog, and never leaves a refusal
 * for want of the second step on the screen.
 */
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), refreshLive: vi.fn(() => Promise.resolve(true)), logOut: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => ({ rpc: mocks.rpc }), loadBrowserSupabase: () => Promise.resolve({}) }));
vi.mock("@/lib/supabase/access-token", () => ({ accessToken: () => Promise.resolve("token") }));
vi.mock("@/features/account/store", () => ({ accountStore: { logOut: mocks.logOut } }));
vi.mock("./live", () => ({ refreshLive: mocks.refreshLive }));
vi.mock("./session", () => ({
  useAdmin: () => ({
    me: { id: "u1", email: "elke@example.com", name: "Elke", role: "owner" },
    db: {
      members: [
        { id: "u1", email: "elke@example.com" },
        { id: "u2", email: "omar@example.com" },
      ],
    },
  }),
}));

const customer = { id: "6f1c2f3e-1111-4222-8333-944445555666", username: "nova", subscription: { plan: "pro", status: "active", invoices: [] } } as unknown as Customer;
const fine = { data: null, error: null };
const refused = (word: string) => ({ data: null, error: { message: `linkyo:${word}`, code: "42501" } });
const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: () => Promise.resolve(body) });
/** The dialog: answers every question with this. */
function dialog(passed: boolean) {
  const stop = stepUpAsk.subscribe(() => {
    if (stepUpAsk.get()) queueMicrotask(() => { stepUpAsk.answer(passed); });
  });
  return stop;
}

type Actions = ReturnType<typeof useConsoleActions>;
/** Every action that calls one team function in the database, with the arguments it sends. */
const CALLS: [string, (actions: Actions) => Promise<unknown>, Record<string, unknown>][] = [
  ["admin_set_subscription", (a) => a.subscription(customer, "plan", { plan: "free", subscriptionStatus: null }), { customer: customer.id, action: "plan", plan: "free" }],
  ["admin_set_verified", (a) => a.verified(customer, true), { customer: customer.id, value: true }],
  ["admin_add_note", (a) => a.note(customer, "Hallo"), { customer: customer.id, body: "Hallo" }],
  ["admin_block_ip", (a) => a.blockIp("203.0.113.9", "nova"), { address: "203.0.113.9", why: "nova" }],
  ["admin_unblock_ip", (a) => a.unblockIp("203.0.113.9"), { address: "203.0.113.9" }],
  ["admin_set_role", (a) => a.setRole("omar@example.com", "admin"), { member: "u2", member_role: "admin" }],
  ["admin_remove_member", (a) => a.removeMember("omar@example.com"), { member: "u2" }],
  ["admin_reset_member_mfa", (a) => a.resetMember("omar@example.com"), { member: "u2" }],
  ["admin_add_member", (a) => a.addMember({ email: "neu@example.com", name: "Neu", role: "editor" }), { member_email: "neu@example.com", member_role: "editor" }],
  ["admin_customers_exported", (a) => a.exported(12), { row_count: 12 }],
  ["admin_sign_out_device", (a) => a.signOut(customer, ["d1"], []), { customer: customer.id, device: "d1" }],
];

beforeEach(() => {
  vi.stubGlobal("fetch", mocks.fetch);
  for (const mock of [mocks.rpc, mocks.fetch, mocks.logOut, mocks.refreshLive]) mock.mockReset();
  mocks.rpc.mockResolvedValue(fine);
  mocks.refreshLive.mockResolvedValue(true);
});

describe.each(CALLS)("%s", (name, act, args) => {
  it("answers true and nothing else changes on a right first try", async () => {
    expect(await act(useConsoleActions())).toBe(true);
    expect(mocks.rpc.mock.calls).toEqual([[name, args]]);
  });

  it("runs once more, the same, after a fresh code", async () => {
    const stop = dialog(true);
    mocks.rpc.mockResolvedValueOnce(refused("stepUpRequired"));
    expect(await act(useConsoleActions())).toBe(true);
    stop();
    expect(mocks.rpc.mock.calls).toEqual([
      [name, args],
      [name, args],
    ]);
  });

  it("changes nothing when the member closes the dialog", async () => {
    const stop = dialog(false);
    mocks.rpc.mockResolvedValueOnce(refused("stepUpRequired"));
    expect(await act(useConsoleActions())).toBe(STEP_UP_CANCELLED);
    stop();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("goes back to the gate when the second step is missing at all", async () => {
    mocks.rpc.mockResolvedValue(refused("mfaRequired"));
    expect(await act(useConsoleActions())).toBe(STEP_UP_CANCELLED);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.refreshLive).toHaveBeenCalledTimes(1);
  });

  it("answers false on any other error", async () => {
    mocks.rpc.mockResolvedValue(refused("forbidden"));
    expect(await act(useConsoleActions())).toBe(false);
    // It may have been made all the same (the answer was lost), or be refused for what changed meanwhile: read again. An
    // export changes nothing.
    expect(mocks.refreshLive).toHaveBeenCalledTimes(name === "admin_customers_exported" ? 0 : 1);
  });
});

describe("resetting a second step", () => {
  it("signs a member out who reset their own: every session of theirs has ended", async () => {
    expect(await useConsoleActions().resetMember("elke@example.com")).toBe(true);
    expect(mocks.logOut).toHaveBeenCalledTimes(1);
  });
  it("leaves the owner signed in who reset somebody else's, and reads the team again", async () => {
    await useConsoleActions().resetMember("omar@example.com");
    expect(mocks.logOut).not.toHaveBeenCalled();
    expect(mocks.refreshLive).toHaveBeenCalledTimes(1);
  });
  it("signs nobody out when it did not work", async () => {
    mocks.rpc.mockResolvedValue(refused("forbidden"));
    expect(await useConsoleActions().resetMember("elke@example.com")).toBe(false);
    expect(mocks.logOut).not.toHaveBeenCalled();
  });
});

describe("the actions that go through our server", () => {
  const ROUTES: [string, (actions: Actions) => Promise<unknown>, unknown, unknown][] = [
    ["delete", (a) => a.remove(customer), { ok: true }, true],
    ["status", (a) => a.status(customer, "active"), { ok: true }, { ok: true, recorded: true, mailed: false }],
    ["billing/refund", (a) => a.refund(customer, "in_1"), { ok: true, mailed: true }, { ok: true, mailed: true }],
    ["billing/cancel", (a) => a.stripeSubscription(customer, "cancel"), { ok: true, mailed: true }, { ok: true, mailed: true }],
  ];

  it.each(ROUTES)("%s sends the same request once more after a fresh code", async (path, act, body, done) => {
    const stop = dialog(true);
    mocks.fetch.mockResolvedValueOnce(answer({ ok: false, error: "stepUpRequired" }, 403)).mockResolvedValue(answer(body));
    expect(await act(useConsoleActions())).toMatchObject(done as object);
    stop();
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.fetch.mock.calls[0]?.[0]).toBe(`/api/admin/customers/${customer.id}/${path}`);
    expect(mocks.fetch.mock.calls[1]).toEqual(mocks.fetch.mock.calls[0]);
  });

  it.each(ROUTES)("%s says nothing more when the member closes the dialog", async (_path, act) => {
    const stop = dialog(false);
    mocks.fetch.mockResolvedValue(answer({ ok: false, error: "stepUpRequired" }, 403));
    expect(await act(useConsoleActions())).toBe(STEP_UP_CANCELLED);
    stop();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it.each(ROUTES)("%s goes back to the gate when the second step is missing", async (_path, act) => {
    mocks.fetch.mockResolvedValue(answer({ ok: false, error: "mfaRequired" }, 403));
    expect(await act(useConsoleActions())).toBe(STEP_UP_CANCELLED);
    expect(mocks.refreshLive).toHaveBeenCalledTimes(1);
  });

  it("answers false when a deletion failed or the network is away", async () => {
    mocks.fetch.mockResolvedValueOnce(answer({ ok: false, error: "forbidden" }, 403));
    expect(await useConsoleActions().remove(customer)).toBe(false);
    mocks.fetch.mockRejectedValueOnce(new Error("offline"));
    expect(await useConsoleActions().remove(customer)).toBe(false);
  });
});
