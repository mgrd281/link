import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The console's two stores against a stand-in for the browser's client: which database functions they call with and
 * without the second step (H2.1), and that an older answer never covers a newer one.
 */

interface Answer { data: unknown; error: { code?: string; message: string } | null }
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
const db = vi.hoisted(() => ({ user: "u1", unread: null as object | null, calls: [] as string[], answer: (_name: string): unknown => null }));
vi.mock("@/lib/supabase/browser", () => ({
  loadBrowserSupabase: () => Promise.resolve({}),
  browserSupabase: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: db.user && !db.unread ? { user: { id: db.user } } : null }, error: db.unread }) },
    rpc: (name: string) => {
      db.calls.push(name);
      return Promise.resolve(db.answer(name) as Answer);
    },
  }),
}));

const TEAM = [
  { id: "u1", email: "elke@example.com", name: "Elke", role: "owner", addedAt: "2026-11-01T00:00:00Z", mfa: "registered", mfaSince: "2026-12-24T10:00:00Z" },
  { id: "u2", email: "omar@example.com", name: "Omar", role: "editor", addedAt: "2026-11-02T00:00:00Z", mfa: "none", mfaSince: null },
];
const OLD_TEAM = TEAM.map(({ mfa: _mfa, mfaSince: _since, ...row }) => row);
const PERMISSIONS = ["activity.view", "customers.view", "orders.view", "team.manage"];
const me = (patch: Record<string, unknown> = {}) => ({ role: "owner", email: "elke@example.com", permissions: PERMISSIONS, ...patch });
const mfa = (patch: Record<string, unknown> = {}) => ({ required: false, ok: true, here: false, state: "none", factor: null, mailFresh: false, ...patch });
const fine = (data: unknown): Answer => ({ data, error: null });
const answers = (table: Record<string, Answer>) => (name: string) => table[name] ?? fine([]);

/** The stores of a page just loaded. */
async function fresh() {
  vi.resetModules();
  return { ...(await import("./live")), ...(await import("./live-customers")) };
}

beforeEach(() => {
  db.user = "u1";
  db.unread = null;
  db.calls = [];
  session.status = "signedIn";
  session.listeners.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const ALL = ["admin_activity", "admin_blocked_ips", "admin_customers", "admin_me", "admin_me", "admin_page_stats", "admin_team"];

describe("the console's reads and the second step", () => {
  it("reads as before on a database without it", async () => {
    db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
    const live = await fresh();
    expect(await live.refreshLive()).toBe(true);
    expect([...db.calls].sort()).toEqual(ALL);
    const team = live.liveTeam();
    if (team.status !== "ready") throw new Error(team.status);
    expect(team.mfa).toBeNull();
    // Absent keys stay absent: the Team screen then has no line about the second step.
    expect(team.members.every((member) => !("mfa" in member) && !("mfaSince" in member))).toBe(true);
    expect(live.liveCustomers().ready).toBe(true);
  });

  it("makes the same calls while the session may use the team area", async () => {
    db.answer = answers({ admin_me: fine(me({ mfa: mfa() })), admin_team: fine(TEAM) });
    const live = await fresh();
    await live.refreshLive();
    expect([...db.calls].sort()).toEqual(ALL);
    const team = live.liveTeam();
    if (team.status !== "ready") throw new Error(team.status);
    expect(team.mfa).toEqual({ required: false, ok: true, here: false, step: "none", factor: null, mailFresh: false });
    expect(team.members.map((member) => [member.mfa, member.mfaSince])).toEqual([
      ["registered", "2026-12-24T10:00:00Z"],
      ["none", null],
    ]);
  });

  it("asks for nothing but who this is while the second step is missing", async () => {
    db.answer = answers({ admin_me: fine(me({ permissions: [], mfa: mfa({ required: true, ok: false, state: "registered", factor: "f1" }) })) });
    const live = await fresh();
    await live.refreshLive();
    expect([...db.calls].sort()).toEqual(["admin_me", "admin_me"]);
    const team = live.liveTeam();
    // Still a member: the account menu keeps the way into the team area, and the gate knows the role.
    expect(team).toMatchObject({ status: "ready", account: "u1", me: { email: "elke@example.com", role: "owner" }, members: [], activity: [], mfa: { ok: false, step: "registered", factor: "f1" } });
    // Not an old database: empty permissions there would read as one (customers/access.ts).
    expect(live.liveCustomers()).toMatchObject({ ready: true, customers: [], access: { legacy: false, withheld: false } });
  });

  it("knows nobody off the team", async () => {
    db.answer = answers({ admin_me: fine(null) });
    const live = await fresh();
    await live.refreshLive();
    expect(live.liveTeam()).toEqual({ status: "none" });
  });
});

describe("a read that fails", () => {
  const offline: Answer = { data: null, error: { code: "", message: "TypeError: Failed to fetch" } };

  it("keeps what the same member saw, and says so", async () => {
    db.answer = answers({ admin_me: fine(me({ mfa: mfa({ here: true, state: "registered", factor: "f1" }) })), admin_team: fine(TEAM) });
    const live = await fresh();
    await live.refreshLive();
    const before = live.liveTeam();
    db.answer = answers({ admin_me: offline });
    expect(await live.refreshLive()).toBe(false);
    // Never "no access to the team area" because the network was away for a moment.
    expect(live.liveTeam()).toBe(before);
  });

  it("keeps it too when the session is over and cannot be renewed", async () => {
    db.answer = answers({ admin_me: fine(me({ mfa: mfa({ here: true, state: "registered", factor: "f1" }) })), admin_team: fine(TEAM) });
    const live = await fresh();
    await live.refreshLive();
    const before = live.liveTeam();
    db.calls = [];
    db.unread = { name: "AuthRetryableFetchError", status: 0 };
    // Without a session the database would answer nobody, which reads as "not on the team".
    db.answer = answers({ admin_me: fine(null) });
    expect(await live.refreshLive()).toBe(false);
    expect(live.liveTeam()).toBe(before);
    expect(db.calls).not.toContain("admin_team");
  });

  it("keeps nothing for another account", async () => {
    db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
    const live = await fresh();
    await live.refreshLive();
    db.user = "u9";
    db.answer = answers({ admin_me: offline });
    await live.refreshLive();
    expect(live.liveTeam()).toEqual({ status: "none" });
  });
});

describe("looking one customer up by hand", () => {
  const offline: Answer = { data: null, error: { code: "", message: "TypeError: Failed to fetch" } };
  const MILA = { id: "c1", username: "mila" };
  const names = (list: readonly { username: string }[] | null) => list?.map(({ username }) => username) ?? null;
  const reads = () => db.calls.filter((name) => name === "admin_customers").length;

  it("waits for the list that is on its way", async () => {
    let answer: (value: Answer) => void = () => undefined;
    const table = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
    db.answer = (name) => (name === "admin_customers" ? new Promise<Answer>((resolve) => (answer = resolve)) : table(name));
    const live = await fresh();
    const seen: unknown[] = [];
    const asked = live.askCustomers().then((list) => seen.push(names(list)));
    await vi.waitFor(() => expect(reads()).toBe(1));
    expect(seen).toEqual([]);
    answer(fine([MILA]));
    await asked;
    expect(seen).toEqual([["mila"]]);
    // It is there now: nothing is read again.
    expect(names(await live.askCustomers())).toEqual(["mila"]);
    expect(reads()).toBe(1);
  });

  it.each(["admin_me", "admin_customers"])("never takes a failed %s for an empty list, and reads again when asked again", async (broken) => {
    const table = { admin_me: fine(me()), admin_team: fine(OLD_TEAM), admin_customers: fine([MILA]) };
    db.answer = answers({ ...table, [broken]: offline });
    const live = await fresh();
    expect(await live.askCustomers()).toBeNull();
    expect(live.liveCustomers()).toMatchObject({ ready: true, failed: true, customers: [] });
    db.answer = answers(table);
    expect(names(await live.askCustomers())).toEqual(["mila"]);
    expect(live.liveCustomers().failed).toBe(false);
  });

  it("gives up on an answer that never comes", async () => {
    vi.useFakeTimers();
    try {
      const table = answers({ admin_me: fine(me()) });
      db.answer = (name) => (name === "admin_customers" ? new Promise<Answer>(() => undefined) : table(name));
      const live = await fresh();
      const asked = live.askCustomers();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await asked).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("two reads at once", () => {
  it("shows the newer one, also when the older one answers last", async () => {
    const waiting: ((answer: Answer) => void)[] = [];
    db.answer = (name) => (name === "admin_me" ? new Promise<Answer>((resolve) => waiting.push(resolve)) : fine(name === "admin_team" ? TEAM : []));
    const live = await fresh();
    const settle = (from: number, answer: Answer) => {
      for (const resolve of waiting.slice(from, from + 2)) resolve(answer);
    };
    const until = (count: number) => vi.waitFor(() => { expect(waiting).toHaveLength(count); });
    const old = live.refreshLive();
    await until(2);
    const recent = live.refreshLive();
    await until(4);
    settle(2, fine(me({ mfa: mfa({ required: true, here: true, state: "registered", factor: "f1" }) })));
    await recent;
    settle(0, fine(me({ permissions: [], mfa: mfa({ required: true, ok: false, state: "registered", factor: "f1" }) })));
    await old;
    // The code was accepted: an answer from before it must not bring the code card back.
    expect(live.liveTeam()).toMatchObject({ status: "ready", mfa: { here: true } });
  });
});

describe("signing out", () => {
  const change = (status: string) => {
    session.status = status;
    for (const listener of session.listeners) listener();
  };

  it("anywhere in the tab forgets what the session read, its second step first of all", async () => {
    db.answer = answers({ admin_me: fine(me({ mfa: mfa({ here: true, state: "registered", factor: "f1" }) })), admin_team: fine(TEAM) });
    const live = await fresh();
    await live.refreshLive();
    change("signedIn");
    expect(live.liveTeam().status).toBe("ready");
    change("signedOut");
    expect(live.liveTeam()).toEqual({ status: "loading" });
    expect(live.liveCustomers().ready).toBe(false);
  });

  it("does not show an answer that was on its way", async () => {
    let answer: (value: Answer) => void = () => undefined;
    db.answer = (name) => (name === "admin_me" ? new Promise<Answer>((resolve) => (answer = resolve)) : fine([]));
    const live = await fresh();
    const read = live.refreshLive();
    await vi.waitFor(() => {
      expect(db.calls).toHaveLength(2);
    });
    change("signedOut");
    answer(fine(me()));
    await Promise.race([read, new Promise((resolve) => setTimeout(resolve, 20))]);
    expect(live.liveTeam()).toEqual({ status: "loading" });
  });
});
