import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The way the console asks: against a stand-in for the browser's client. What each function answers is pinned in
 * supabase/tests/console_reads.test.sql, how the answers are read in pages.test.ts and figures.test.ts.
 */
interface Reply { data: unknown; error: { code?: string; message: string } | null }
const db = vi.hoisted(() => ({ calls: [] as [string, unknown][], reply: (_name: string, _args: unknown): unknown => null }));
vi.mock("@/lib/supabase/browser", () => ({
  loadBrowserSupabase: () => Promise.resolve({}),
  browserSupabase: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: "u1" } } }, error: null }) },
    rpc: (name: string, args?: unknown) => {
      db.calls.push([name, args]);
      return Promise.resolve(db.reply(name, args) as Reply);
    },
  }),
}));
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

const fine = (data: unknown): Reply => ({ data, error: null });
const failed = (code: string, message = "") => ({ data: null, error: { code, message } });
const MISSING = failed("PGRST202", "Could not find the function public.admin_analytics without parameters in the schema cache");
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
/** A page just loaded. */
const fresh = async () => {
  vi.resetModules();
  return { ...(await import("./questions")), ...(await import("../live")) };
};
const asked = (name: string) => db.calls.filter(([called]) => called === name).length;
const nobody = () => undefined;

beforeEach(() => {
  db.calls = [];
  db.reply = () => fine({});
  session.status = "signedIn";
  session.listeners.clear();
});

describe("questions and their answers", () => {
  interface Q { account: string; page: number }
  const Q0: Q = { account: "u1", page: 0 };

  it("asks one question once, whoever looks, and tells another account nothing", async () => {
    const { liveQuestions } = await fresh();
    const load = vi.fn((question: Q) => Promise.resolve(`${question.account} ${String(question.page)}`));
    const store = liveQuestions(load);
    expect(store.get(Q0)).toEqual({ value: null, failed: false });
    expect(load).not.toHaveBeenCalled();
    const heard = vi.fn();
    const stops = [store.subscribe(Q0, heard), store.subscribe({ ...Q0 }, nobody)];
    await settled();
    expect(store.get(Q0)).toEqual({ value: "u1 0", failed: false });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(store.get({ ...Q0, account: "u2" })).toEqual({ value: null, failed: false });
    for (const stop of stops) stop();
    // Kept for whoever comes back: seen at once and not read again.
    store.subscribe(Q0, nobody);
    await settled();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reads again only what is looked at, and keeps its figures when that fails", async () => {
    const { liveQuestions, refreshLive } = await fresh();
    let broken = false;
    const load = vi.fn((question: Q) => (broken ? Promise.reject(new Error("offline")) : Promise.resolve(question.page)));
    const store = liveQuestions(load);
    store.subscribe(Q0, nobody)();
    store.subscribe({ ...Q0, page: 1 }, nobody);
    await settled();
    load.mockClear();
    broken = true;
    // After an action, and for "Neu laden": every store of the console together.
    await refreshLive();
    expect(load.mock.calls).toEqual([[{ ...Q0, page: 1 }]]);
    expect(store.get({ ...Q0, page: 1 })).toEqual({ value: 1, failed: true });
    expect(store.get(Q0)).toEqual({ value: null, failed: false });
    broken = false;
    await refreshLive();
    expect(store.get({ ...Q0, page: 1 })).toEqual({ value: 1, failed: false });
  });

  it("asks a question anew that failed when it was last looked at", async () => {
    const { liveQuestions } = await fresh();
    const load = vi.fn<(question: Q) => Promise<string>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("there");
    const store = liveQuestions(load);
    const stop = store.subscribe(Q0, nobody);
    await settled();
    expect(store.get(Q0)).toEqual({ value: null, failed: true });
    stop();
    expect(store.get(Q0)).toEqual({ value: null, failed: false });
    store.subscribe(Q0, nobody);
    await settled();
    expect(store.get(Q0)).toEqual({ value: "there", failed: false });
  });

  it("keeps twenty answers: the oldest one nobody looks at goes first", async () => {
    const { liveQuestions } = await fresh();
    const store = liveQuestions((question: Q) => Promise.resolve(question.page));
    store.subscribe({ ...Q0, page: 0 }, nobody);
    for (let page = 1; page < 25; page += 1) store.subscribe({ ...Q0, page }, nobody)();
    await settled();
    const kept = Array.from({ length: 25 }, (_, page) => page).filter((page) => store.get({ ...Q0, page }).value !== null);
    expect(kept).toEqual([0, ...Array.from({ length: 19 }, (_, index) => index + 6)]);
  });

  it("forgets everything with the session, also what was on its way", async () => {
    const { liveQuestions, liveTeam, refreshLive } = await fresh();
    db.reply = (name) => fine(name === "admin_me" ? { role: "owner", email: "elke@example.com", permissions: [] } : []);
    let answer: (value: string) => void = nobody;
    const store = liveQuestions((question: Q) => (question.page === 0 ? Promise.resolve("seen") : new Promise<string>((resolve) => (answer = resolve))));
    store.subscribe(Q0, nobody);
    void refreshLive();
    await settled();
    expect(liveTeam().status).toBe("ready");
    store.subscribe({ ...Q0, page: 1 }, nobody);
    expect(store.get(Q0).value).toBe("seen");
    session.status = "signedOut";
    for (const listener of session.listeners) listener();
    answer("too late");
    await settled();
    expect([store.get(Q0), store.get({ ...Q0, page: 1 })]).toEqual([{ value: null, failed: false }, { value: null, failed: false }]);
  });
});

describe("asking a function", () => {
  it("hands its answer on as it is, with what was asked", async () => {
    const { askConsole, listMode } = await fresh();
    db.reply = () => fine({ total: 3 });
    expect(await askConsole("admin_customers_page", { search_text: "mila", size: 25 })).toEqual({ total: 3 });
    expect(db.calls).toEqual([["admin_customers_page", { search_text: "mila", size: 25 }]]);
    expect(listMode.get()).toBe(false);
  });

  it("that the database does not have turns the way of before on, and shows no failure before it", async () => {
    const { askConsole, listMode, liveQuestions } = await fresh();
    db.reply = () => MISSING;
    const seen: unknown[] = [];
    const store = liveQuestions((_question: { account: string }) => askConsole("admin_analytics", {}));
    listMode.subscribe(() => seen.push(["list", store.get({ account: "u1" }).failed]));
    store.subscribe({ account: "u1" }, () => seen.push("answer"));
    await settled();
    expect(seen).toEqual([["list", false], "answer"]);
    expect(listMode.get()).toBe(true);
    listMode.on();
    expect(seen).toHaveLength(2);
    expect(db.calls).toHaveLength(1);
  });

  it.each([
    ["no network", failed("", "TypeError: Failed to fetch")],
    ["too slow", failed("57014", "canceling statement due to statement timeout")],
    ["a value it does not take", failed("22023", "linkyo:invalid")],
    ["not for this role", failed("42501", "linkyo:forbidden")],
  ])("that fails is a failure, never the way of before (%s)", async (_why, reply) => {
    const { askConsole, listMode } = await fresh();
    db.reply = (name) => (name === "admin_overview" ? reply : fine(null));
    await expect(askConsole("admin_overview", { range_days: 30, months: 6 })).rejects.toThrow("not readable");
    expect(listMode.get()).toBe(false);
  });

  it("goes back to the gate when the session lost its second step", async () => {
    const { askConsole } = await fresh();
    db.reply = (name) => (name === "admin_me" ? fine(null) : failed("42501", "linkyo:mfaRequired"));
    await expect(askConsole("admin_analytics", {})).rejects.toThrow();
    await settled();
    expect(asked("admin_me")).toBe(1);
  });

  it("looks once who the member is by now when the database refuses, and once more only after a good answer", async () => {
    const { askConsole } = await fresh();
    db.reply = (name) => (name === "admin_overview" ? failed("42501", "linkyo:forbidden") : fine(null));
    const refusal = async () => {
      await expect(askConsole("admin_overview", {})).rejects.toThrow();
      await settled();
      return asked("admin_me");
    };
    expect([await refusal(), await refusal()]).toEqual([1, 1]);
    // A good answer of another function changes nothing about this one: no circle of reads and refusals.
    await askConsole("admin_analytics", {});
    expect(await refusal()).toBe(1);
    db.reply = () => fine({});
    await askConsole("admin_overview", {});
    db.reply = (name) => (name === "admin_overview" ? failed("42501", "linkyo:forbidden") : fine(null));
    expect(await refusal()).toBe(2);
  });
});

describe("what is drawn", () => {
  const list = (page: number, patch: Record<string, unknown> = {}) => ({ account: "u1", search: "", page, ...patch });
  const before = { question: list(0), value: "rows" };
  const WAITING = { value: null, failed: false };
  const FAILED = { value: null, failed: true };
  const NOTHING = { ready: false, failed: false, busy: false, value: null };

  it("is the answer, and with a failed read the one from before it", async () => {
    const { drawn } = await fresh();
    expect(drawn(list(1), { value: "more", failed: false }, before)).toEqual({ ready: true, failed: false, busy: false, value: "more" });
    expect(drawn(list(1), { value: "more", failed: true }, before)).toEqual({ ready: true, failed: true, busy: false, value: "more" });
  });

  it("is nothing until the first answer, and after a first failure", async () => {
    const { drawn } = await fresh();
    expect(drawn(null, WAITING, before)).toEqual(NOTHING);
    expect(drawn(list(0), WAITING, null)).toEqual(NOTHING);
    expect(drawn(list(0), FAILED, null)).toEqual({ ...NOTHING, failed: true });
  });

  it("stays while another question is on its way", async () => {
    const { drawn } = await fresh();
    expect(drawn(list(1), WAITING, before)).toEqual({ ready: true, failed: false, busy: true, value: "rows" });
    expect(drawn(list(0, { search: "mila" }), WAITING, before)).toMatchObject({ busy: true, value: "rows" });
  });

  it("stays under a page that failed, never under another filter's or another account's question", async () => {
    const { drawn } = await fresh();
    expect(drawn(list(1), FAILED, before)).toEqual({ ready: true, failed: true, busy: false, value: "rows" });
    expect(drawn(list(0, { search: "mila" }), FAILED, before)).toEqual({ ...NOTHING, failed: true });
    expect(drawn(list(1, { account: "u2" }), WAITING, before)).toEqual(NOTHING);
    expect(drawn(list(1, { account: "u2" }), FAILED, before)).toEqual({ ...NOTHING, failed: true });
  });
});
