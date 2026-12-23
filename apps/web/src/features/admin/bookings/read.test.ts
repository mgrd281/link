import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * What the console asks the database about bookings, and what it makes of the answers (contract B8 §4.3), against a
 * stand-in for the browser's client.
 */

interface DbError { code?: string; message: string; details?: string }
interface Answer { data: unknown; error: DbError | null }
const session = vi.hoisted(() => ({ status: "signedIn", listeners: new Set<() => void>() }));
vi.mock("@/features/account/store", () => ({
  accountStore: {
    getSnapshot: () => ({ status: session.status }),
    subscribe: (listener: () => void) => {
      session.listeners.add(listener);
      return () => session.listeners.delete(listener);
    },
  },
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
const db = vi.hoisted(() => ({ calls: [] as [string, unknown][], answer: (_name: string): unknown => null }));
vi.mock("@/lib/supabase/browser", () => ({
  browserSupabase: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: "u1" } } }, error: null }) },
    rpc: (name: string, args?: unknown) => {
      db.calls.push([name, args]);
      const answer = Promise.resolve(db.answer(name) as Answer);
      return Object.assign(answer, { abortSignal: () => answer });
    },
  }),
}));
const gate = vi.hoisted(() => ({ backToGate: vi.fn(() => Promise.resolve()) }));
vi.mock("../mfa/step-up", () => gate);

const SUMMARY = {
  at: "2026-12-24T12:00:00Z",
  days: 30,
  bookings: { created: 1, cancelled: 0, ended: 0, noShow: 0 },
  creatorsOn: 1,
  calendars: { connected: 0, stale: 0, broken: 0, brokenLately: 0 },
  mails: { failed: 0, undeliverable: 0, unknown: 0, due: 0, retrying: 0 },
  problems: [],
  heartbeats: [],
};
const ACCOUNT = { configured: false, enabled: false, hidden: false, stopped: false, timeZone: null, services: [], calendars: [], upcoming: 0, requests: 0, created30: 0 };
const fine = (data: unknown): Answer => ({ data, error: null });
const refused = (message: string, code = "P0001"): Answer => ({ data: null, error: { code, message } });
const MISSING: Answer = { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_booking(ref) in the schema cache" } };
/** The console's own reads beside these: a member of the team, and nobody else on it. */
const beside = (summary: Answer) => (name: string) =>
  name === "admin_bookings_summary" ? summary : fine(name === "admin_me" ? { role: "owner", email: "elke@example.com", permissions: [] } : []);
const asked = (name: string) => db.calls.filter(([call]) => call === name).length;

/** A page just loaded. */
async function fresh() {
  vi.resetModules();
  return { ...(await import("./read")), ...(await import("../live")) };
}
type Page = Awaited<ReturnType<typeof fresh>>;
/** The place is open: what its hook does with the store. */
const open = (page: Page) => page.summaryStore.subscribe(() => undefined);
const settled = async (page: Page) => {
  await vi.waitFor(() => expect(page.summaryStore.get().status).not.toBe("loading"));
  return page.summaryStore.get();
};

beforeEach(() => {
  db.calls = [];
  db.answer = () => fine(null);
  session.status = "signedIn";
  session.listeners.clear();
  gate.backToGate.mockClear();
});

describe("one booking and one account", () => {
  it("asks for what it was told, and nothing else", async () => {
    const { fetchAccount, fetchBooking } = await fresh();
    db.answer = () => fine(ACCOUNT);
    expect(await fetchAccount("c1")).toEqual(ACCOUNT);
    db.answer = () => refused("linkyo:notFound");
    await fetchBooking("LY-4K7QX2");
    expect(db.calls).toEqual([["admin_bookings_account", { customer: "c1" }], ["admin_booking", { ref: "LY-4K7QX2" }]]);
  });

  it("tells a database without the functions from a failure", async () => {
    const { fetchAccount, fetchBooking } = await fresh();
    db.answer = () => MISSING;
    expect(await fetchBooking("LY-4K7QX2")).toBe("missing");
    expect(await fetchAccount("c1")).toBe("missing");
  });

  it("tells a booking that is not there from a failure", async () => {
    const { fetchBooking } = await fresh();
    db.answer = () => refused("linkyo:notFound");
    expect(await fetchBooking("LY-4K7QX2")).toBe("unknown");
  });

  it("fails without the database's words, and for an answer that is none", async () => {
    const { fetchAccount, fetchBooking } = await fresh();
    for (const answer of [refused("secret words", "XX000"), refused("linkyo:forbidden", "42501"), fine({ reference: "LY-4K7QX2" }), fine(null)]) {
      db.answer = () => answer;
      const thrown = await fetchBooking("LY-4K7QX2").catch((error: unknown) => error);
      expect(thrown).toBeInstanceOf(Error);
      expect(String(thrown)).not.toMatch(/secret|linkyo:|LY-/);
      await expect(fetchAccount("c1")).rejects.toThrow();
    }
    // An account that is gone has no bookings to show, and "not set up" would be a guess.
    db.answer = () => refused("linkyo:notFound");
    await expect(fetchAccount("c1")).rejects.toThrow();
  });

  it("goes back to the gate when the second step is missing, once, and fails", async () => {
    const { fetchBooking } = await fresh();
    db.answer = () => refused("linkyo:mfaRequired", "42501");
    await expect(fetchBooking("LY-4K7QX2")).rejects.toThrow();
    expect(gate.backToGate).toHaveBeenCalledTimes(1);
  });
});

describe("the figures", () => {
  it("are not asked for before the place is open, not even when the console reads again", async () => {
    const page = await fresh();
    await page.refreshSummary();
    await page.refreshLive();
    expect(asked("admin_bookings_summary")).toBe(0);
    db.answer = () => fine(SUMMARY);
    open(page);
    expect(await settled(page)).toEqual({ status: "ready", data: SUMMARY });
    expect(asked("admin_bookings_summary")).toBe(1);
  });

  it("are read again with the team, and on every visit", async () => {
    const page = await fresh();
    db.answer = beside(fine(SUMMARY));
    const leave = open(page);
    await settled(page);
    await page.refreshLive();
    expect(asked("admin_bookings_summary")).toBe(2);
    leave();
    const back = open(page);
    expect(page.summaryStore.get().status).toBe("ready");
    expect(asked("admin_bookings_summary")).toBe(3);
    // A second reader of the same visit asks for nothing.
    open(page);
    expect(asked("admin_bookings_summary")).toBe(3);
    back();
  });

  it("say that the database does not have them, or that they could not be read", async () => {
    for (const [answer, status] of [
      [MISSING, "missing"],
      [refused("boom", "XX000"), "failed"],
      [fine({ ...SUMMARY, mails: null }), "failed"],
    ] as const) {
      const page = await fresh();
      db.answer = () => answer;
      open(page);
      expect((await settled(page)).status).toBe(status);
    }
  });

  it("stay on the screen while they are read again", async () => {
    const page = await fresh();
    db.answer = () => fine(SUMMARY);
    const seen: string[] = [];
    page.summaryStore.subscribe(() => seen.push(page.summaryStore.get().status));
    await settled(page);
    db.answer = () => fine({ ...SUMMARY, creatorsOn: 2 });
    await page.refreshSummary();
    expect(seen).toEqual(["ready", "ready"]);
    expect(page.summaryStore.get()).toEqual({ status: "ready", data: { ...SUMMARY, creatorsOn: 2 } });
  });

  it("go back to the gate once, without waiting for it: the gate's own reading waits for them", async () => {
    const page = await fresh();
    db.answer = () => refused("linkyo:mfaRequired", "42501");
    gate.backToGate.mockImplementationOnce(() => new Promise(() => undefined));
    open(page);
    expect((await settled(page)).status).toBe("failed");
    expect(gate.backToGate).toHaveBeenCalledTimes(1);
  });

  it("are forgotten with the session, and the next one starts without them", async () => {
    const page = await fresh();
    db.answer = beside(fine(SUMMARY));
    await page.refreshLive();
    open(page);
    await settled(page);
    session.status = "signedOut";
    for (const tell of [...session.listeners]) tell();
    expect(page.summaryStore.get()).toEqual({ status: "loading" });
    session.status = "signedIn";
    await page.refreshLive();
    expect(asked("admin_bookings_summary")).toBe(1);
  });
});
