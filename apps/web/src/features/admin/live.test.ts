import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The console's stores against a stand-in for the browser's client: which database functions they call with and without
 * the second step (H2.1) and with and without the console's own reads (H2.4), and that an older answer never covers a
 * newer one. The list of every customer is the way of a database without those reads: `fresh()` stands on one.
 */

/** There is no screen here: React's store hook hands its subscription over, so a test can look as a screen does. */
const screen = vi.hoisted(() => ({ drawn: (): void => undefined, leave: (): void => undefined }));
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useSyncExternalStore: (subscribe: (listener: () => void) => () => void, read: () => unknown) => {
    screen.leave = subscribe(() => {
      screen.drawn();
    });
    return read();
  },
}));

interface Answer { data: unknown; error: { code?: string; message: string } | null }
const session = vi.hoisted(() => ({ status: "signedIn", listeners: new Set<() => void>() }));
vi.mock("@/features/account/store", () => ({
  accountStore: {
    getSnapshot: () => (session.status === "signedIn" ? { status: "signedIn", account: { id: db.user } } : { status: session.status }),
    subscribe: (listener: () => void) => {
      session.listeners.add(listener);
      return () => session.listeners.delete(listener);
    },
  },
}));
// `unread`: the session could not be renewed, which the client answers; `broken`: reading it throws, which it does not;
// `silent`: it never answers, because its token is renewed over a line that went dead.
const db = vi.hoisted(() => ({ user: "u1", unread: null as object | null, broken: false, silent: false, calls: [] as string[], answer: (_name: string): unknown => null }));
vi.mock("@/lib/supabase/browser", () => ({
  loadBrowserSupabase: () => Promise.resolve({}),
  browserSupabase: () => ({
    auth: {
      getSession: () =>
        db.silent
          ? new Promise(() => undefined)
          : db.broken
            ? Promise.reject(new TypeError("Failed to fetch"))
            : Promise.resolve({ data: { session: db.user && !db.unread ? { user: { id: db.user } } : null }, error: db.unread }),
    },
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
/** No network: the database client answers it as an error, it does not reject. */
const offline: Answer = { data: null, error: { code: "", message: "TypeError: Failed to fetch" } };
const refused: Answer = { data: null, error: { code: "42501", message: "linkyo:forbidden" } };
const MILA = { id: "c1", username: "mila", usage: { views30: 0, clicks30: 0 } };

/** The stores of a page just loaded; `list` false: the database answers the console's own questions. */
async function fresh(list = true) {
  vi.resetModules();
  const stores = { ...(await import("./live")), ...(await import("./live-customers")), ...(await import("./customers/questions")) };
  if (list) stores.listMode.on();
  return stores;
}

beforeEach(() => {
  db.user = "u1";
  db.unread = null;
  db.broken = false;
  db.silent = false;
  db.calls = [];
  session.status = "signedIn";
  session.listeners.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** Not the log: its panels ask for their own page of it (activity/use-activity.ts). */
const ALL = ["admin_blocked_ips", "admin_customers", "admin_me", "admin_me", "admin_page_stats", "admin_team"];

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
    expect(team).toMatchObject({ status: "ready", account: "u1", me: { email: "elke@example.com", role: "owner" }, members: [], mfa: { ok: false, step: "registered", factor: "f1" } });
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
  it("is never \"not on the team\" when the first look at who this is fails", async () => {
    db.answer = answers({ admin_me: offline });
    const live = await fresh();
    await live.refreshLive();
    expect(live.liveTeam()).toEqual({ status: "failed" });
    // Nothing changed the second time: the card stays as it is and says nothing new.
    expect(await live.refreshLive()).toBe(false);
    db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
    expect(await live.refreshLive()).toBe(true);
    expect(live.liveTeam()).toMatchObject({ status: "ready", membersFailed: false });
  });

  it("keeps what the same member saw, and says so", async () => {
    db.answer = answers({ admin_me: fine(me({ mfa: mfa({ here: true, state: "registered", factor: "f1" }) })), admin_team: fine(TEAM) });
    const live = await fresh();
    await live.refreshLive();
    const before = live.liveTeam();
    db.answer = answers({ admin_me: offline });
    expect(await live.refreshLive()).toBe(false);
    // Never "no access to the team area" because the network was away for a moment. The Team screen says that what it
    // shows is from before: a role just changed is not on it.
    const after = live.liveTeam();
    expect(after).toEqual({ ...before, membersFailed: true, old: true });
    // A second failure is no news: nothing is drawn again.
    await live.refreshLive();
    expect(live.liveTeam()).toBe(after);
    db.answer = answers({ admin_me: fine(me()), admin_team: fine(TEAM) });
    expect(await live.refreshLive()).toBe(true);
    expect(live.liveTeam()).toMatchObject({ status: "ready", membersFailed: false });
    expect(live.liveTeam()).not.toHaveProperty("old");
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
    expect(live.liveTeam()).toEqual({ ...before, membersFailed: true, old: true });
    expect(db.calls).not.toContain("admin_team");
  });

  it("keeps nothing for another account", async () => {
    db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
    const live = await fresh();
    await live.refreshLive();
    db.user = "u9";
    db.answer = answers({ admin_me: offline });
    await live.refreshLive();
    expect(live.liveTeam()).toEqual({ status: "failed" });
  });

  describe("on its way to the team's list", () => {
    it("keeps the console open: who this is was answered", async () => {
      db.answer = answers({ admin_me: fine(me()), admin_team: offline });
      const live = await fresh();
      await live.refreshLive();
      expect(live.liveTeam()).toMatchObject({ status: "ready", membersFailed: true, members: [], me: { name: "elke@example.com", role: "owner" } });
    });

    it("keeps the members shown before, and says that they may be old", async () => {
      db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
      const live = await fresh();
      await live.refreshLive();
      db.answer = answers({ admin_me: fine(me()), admin_team: offline });
      await live.refreshLive();
      const team = live.liveTeam();
      if (team.status !== "ready") throw new Error(team.status);
      expect([team.membersFailed, team.me.name, team.members.map((member) => member.name)]).toEqual([true, "Elke", ["Elke", "Omar"]]);
      db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
      await live.refreshLive();
      expect(live.liveTeam()).toMatchObject({ status: "ready", membersFailed: false });
    });

    it("never shows them the members another account saw", async () => {
      db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
      const live = await fresh();
      await live.refreshLive();
      db.user = "u2";
      db.answer = answers({ admin_me: fine(me({ email: "omar@example.com" })), admin_team: offline });
      await live.refreshLive();
      expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u2", members: [], membersFailed: true });
    });
  });
});

describe("customers that could not be read", () => {
  const FULL = { admin_me: fine(me()), admin_team: fine(OLD_TEAM), admin_customers: fine([MILA]) };
  const blocked = { ip: "203.0.113.7", at: "2026-12-01T00:00:00Z" };

  it.each(["admin_me", "admin_customers", "admin_blocked_ips"])("are a failure, not none at all (%s)", async (broken) => {
    db.answer = answers({ ...FULL, [broken]: offline });
    const live = await fresh();
    await live.refreshLive();
    // `now` is 0 while nothing is there: nobody may take the time from here.
    expect(live.liveCustomers()).toMatchObject({ ready: false, failed: true, customers: [], now: 0, account: null, access: { withheld: false } });
  });

  it.each([null, "", {}])("are a failure when the answer is no list (%o)", async (odd) => {
    db.answer = answers({ ...FULL, admin_customers: fine(odd) });
    const live = await fresh();
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ ready: false, failed: true });
  });

  it.each(["admin_me", "admin_customers", "admin_blocked_ips"])("leave the figures from before on the screen, with their time (%s)", async (broken) => {
    db.answer = answers({ ...FULL, admin_blocked_ips: fine([blocked]) });
    const live = await fresh();
    await live.refreshLive();
    const before = live.liveCustomers();
    expect(before).toMatchObject({ ready: true, failed: false, account: "u1", customers: [{ username: "mila" }] });
    db.answer = answers({ ...FULL, [broken]: offline });
    await live.refreshLive();
    expect(live.liveCustomers()).toEqual({ ...before, failed: true });
    db.answer = answers(FULL);
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ ready: true, failed: false, blockedIps: [] });
  });

  it("keep nothing of another account", async () => {
    db.answer = answers(FULL);
    const live = await fresh();
    await live.refreshLive();
    db.user = "u9";
    db.answer = answers({ ...FULL, admin_customers: offline });
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ ready: false, failed: true, customers: [], account: null });
  });

  it("are not the empty answer from before the second step", async () => {
    db.answer = answers({ admin_me: fine(me({ permissions: [], mfa: mfa({ required: true, ok: false, state: "registered", factor: "f1" }) })) });
    const live = await fresh();
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ ready: true, account: null });
    db.answer = answers({ ...FULL, admin_me: fine(me({ mfa: mfa({ required: true, here: true, state: "registered", factor: "f1" }) })), admin_customers: offline });
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ ready: false, failed: true });
  });

  it("are all there for a role that may not see the blocked addresses", async () => {
    db.answer = answers({ ...FULL, admin_blocked_ips: refused });
    const live = await fresh();
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ ready: true, failed: false, customers: [{ username: "mila" }], blockedIps: [] });
  });
});

describe("an answer without a name", () => {
  it.each([undefined, null, ""])("names somebody of the team by the address, a customer by the page (%o)", async (name) => {
    db.answer = answers({
      admin_me: fine(me()),
      admin_team: fine(OLD_TEAM.map((row) => ({ ...row, name }))),
      admin_customers: fine([{ ...MILA, name }, { ...MILA, id: "c2", username: "omar", name: "Omar" }]),
    });
    const live = await fresh();
    await live.refreshLive();
    const team = live.liveTeam();
    if (team.status !== "ready") throw new Error(team.status);
    expect([team.me.name, ...team.members.map((member) => member.name)]).toEqual(["elke@example.com", "elke@example.com", "omar@example.com"]);
    expect(live.liveCustomers().customers.map((customer) => customer.name)).toEqual(["mila", "Omar"]);
  });
});

describe("page views that could not be read", () => {
  const FULL = { admin_me: fine(me()), admin_team: fine(OLD_TEAM), admin_customers: fine([MILA]) };
  const STATS = { from: "2026-11-24", to: "2026-12-23", since: "2026-12-01", days: [{ day: "2026-12-20", views: 9, visitors: 5, clicks: 2 }], pages: [{ id: "c1", views: 9, clicks: 2 }] };

  it("leave the customers there and say so", async () => {
    db.answer = answers({ ...FULL, admin_page_stats: offline });
    const live = await fresh();
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ ready: true, failed: false, customers: [{ username: "mila" }], viewsMeasured: false, viewsFailed: true, pageViews: null });
  });

  it("are not kept from before: they would stand there without a word", async () => {
    db.answer = answers({ ...FULL, admin_page_stats: fine(STATS) });
    const live = await fresh();
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ viewsMeasured: true, viewsFailed: false, customers: [{ usage: { views30: 9 } }] });
    db.answer = answers({ ...FULL, admin_page_stats: offline });
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ ready: true, viewsMeasured: false, viewsFailed: true, pageViews: null, customers: [{ usage: { views30: 0 } }] });
  });

  it.each([
    ["the function is missing", { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_page_stats" } }],
    ["nothing was counted", fine(null)],
  ])("are \"not measured\" when %s", async (_why, answer) => {
    db.answer = answers({ ...FULL, admin_page_stats: answer });
    const live = await fresh();
    await live.refreshLive();
    expect(live.liveCustomers()).toMatchObject({ ready: true, failed: false, viewsMeasured: false, viewsFailed: false });
  });
});

describe("no network at all, and an answer that throws", () => {
  const FULL = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM), admin_customers: fine([MILA]) });
  const cut = { offline: () => (db.answer = () => offline), throwing: () => (db.broken = true) };

  it.each(["offline", "throwing"] as const)("is a failure on the first look, in both stores, and said to whoever asked (%s)", async (how) => {
    cut[how]();
    const live = await fresh();
    await expect(live.refreshLive()).resolves.toBe(false);
    expect(live.liveTeam()).toEqual({ status: "failed" });
    expect(live.liveCustomers()).toMatchObject({ ready: false, failed: true });
  });

  it.each(["offline", "throwing"] as const)("leaves what was shown, in both stores (%s)", async (how) => {
    db.answer = FULL;
    const live = await fresh();
    await live.refreshLive();
    const team = live.liveTeam();
    cut[how]();
    await expect(live.refreshLive()).resolves.toBe(false);
    expect(live.liveTeam()).toEqual({ ...team, membersFailed: true, old: true });
    expect(live.liveCustomers()).toMatchObject({ ready: true, failed: true, customers: [{ username: "mila" }] });
  });
});

describe("looking one customer up by hand", () => {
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
    expect(live.liveCustomers()).toMatchObject({ ready: false, failed: true, customers: [] });
    db.answer = answers(table);
    expect(names(await live.askCustomers())).toEqual(["mila"]);
    expect(live.liveCustomers().failed).toBe(false);
  });

  it.each(["the session", "admin_me", "admin_customers"])("gives up on an answer that never comes: %s", async (silent) => {
    vi.useFakeTimers();
    try {
      const table = answers({ admin_me: fine(me()) });
      db.silent = silent === "the session";
      db.answer = (name) => (name === silent ? new Promise<Answer>(() => undefined) : table(name));
      const live = await fresh();
      const asked = live.askCustomers();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await asked).toBeNull();
      // Nor does the list itself go on loading for whoever has it open.
      expect(live.liveCustomers()).toMatchObject({ ready: false, failed: true });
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

describe("the gate asks for one account's team (readTeamFor)", () => {
  /** Each `admin_me` waits for its answer; everything else is answered at once. */
  const held = () => {
    const waiting: ((answer: Answer) => void)[] = [];
    db.answer = (name) => (name === "admin_me" ? new Promise<Answer>((resolve) => waiting.push(resolve)) : fine(name === "admin_team" ? OLD_TEAM : []));
    return waiting;
  };
  /** What a screen would have shown, one after the other. */
  const watch = (live: Awaited<ReturnType<typeof fresh>>) => {
    const seen: string[] = [];
    screen.drawn = () => void seen.push(live.liveTeam().status);
    // The first screen to look starts the read.
    const look: () => unknown = live.useLiveTeam;
    look();
    return { seen, stop: screen.leave };
  };
  const asked = (name: string) => db.calls.filter((call) => call === name).length;

  it("takes the read that is on its way: one question, not two", async () => {
    const waiting = held();
    const live = await fresh(false);
    const { seen, stop } = watch(live);
    const read = live.readTeamFor("u1");
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    waiting[0]?.(fine(me()));
    await read;
    expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1" });
    expect(seen).toEqual(["ready"]);
    expect([asked("admin_me"), asked("admin_team")]).toEqual([1, 1]);
    stop();
  });

  it("asks once more when nothing is on its way: a screen opened later reads anew", async () => {
    db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
    const live = await fresh(false);
    await live.refreshLive();
    await live.readTeamFor("u1");
    expect([asked("admin_me"), asked("admin_team")]).toEqual([2, 2]);
  });

  it("does not make the screens that open with the console ask twice, but every change and \"Neu laden\" ask again", async () => {
    db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
    const live = await fresh(false);
    const { useRevision } = await import("./revision");
    // A screen's own read (activity, orders, reports, referrals) hangs on this number; the hook here only looks at it.
    const number: () => number = useRevision;
    await live.refreshLive();
    const before = number();
    // The member came back from the dashboard: the team is known, the screens stand at once and have asked by now.
    await live.readTeamFor("u1");
    expect(number()).toBe(before);
    await live.refreshLive();
    expect(number()).toBe(before + 1);
  });

  it("does not take a read for another account, and never shows what that one brings", async () => {
    const waiting = held();
    const live = await fresh(false);
    const { seen, stop } = watch(live);
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    // The person before was not on the team; a member signs in in another tab while that answer is on its way.
    db.user = "u2";
    const read = live.readTeamFor("u2");
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    waiting[0]?.(fine(null));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(live.liveTeam()).toEqual({ status: "loading" });
    waiting[1]?.(fine(me({ email: "omar@example.com", role: "editor" })));
    await read;
    expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u2", me: { name: "Omar" } });
    expect(seen).toEqual(["ready"]);
    stop();
  });

  it("reads again for a member after an answer that the person before is not on the team", async () => {
    db.answer = answers({ admin_me: fine(null) });
    const live = await fresh(false);
    await live.readTeamFor("u9");
    expect(live.liveTeam()).toEqual({ status: "none" });
    db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
    await live.readTeamFor("u1");
    expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1" });
  });

  it("asks once more after a read that failed on its way", async () => {
    const waiting = held();
    const live = await fresh(false);
    const { stop } = watch(live);
    const read = live.readTeamFor("u1");
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    waiting[0]?.(offline);
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    waiting[1]?.(fine(me()));
    await read;
    expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1", membersFailed: false });
    stop();
  });

  it("asks once more when the list of the team did not come with the first answer", async () => {
    const lists = [offline, fine(OLD_TEAM)];
    db.answer = (name) => (name === "admin_me" ? fine(me()) : name === "admin_team" ? lists.shift() : fine([]));
    const live = await fresh(false);
    const { stop } = watch(live);
    await live.readTeamFor("u1");
    expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1", membersFailed: false, members: [{ name: "Elke" }, { name: "Omar" }] });
    expect([asked("admin_me"), asked("admin_team")]).toEqual([2, 2]);
    stop();
  });

  it("asks once more when the read on its way brought only what was there before", async () => {
    db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
    const live = await fresh(false);
    await live.refreshLive();
    const waiting = held();
    const under = live.refreshLive();
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    const read = live.readTeamFor("u1");
    waiting[0]?.(offline);
    await under;
    expect(live.liveTeam()).toMatchObject({ status: "ready", old: true });
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    waiting[1]?.(fine(me({ role: "admin" })));
    await read;
    expect(live.liveTeam()).toMatchObject({ me: { role: "admin" }, membersFailed: false });
    expect(live.liveTeam()).not.toHaveProperty("old");
  });

  it("asks once more when the read on its way turns out to be another account's", async () => {
    // Nobody knows yet whose session that read finds: it looks only when it is under way.
    const live = await fresh(false);
    const waiting = held();
    db.user = "u2";
    const { stop } = watch(live);
    const read = live.readTeamFor("u1");
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    db.user = "u1";
    waiting[0]?.(fine(me({ email: "omar@example.com", role: "editor" })));
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    waiting[1]?.(fine(me()));
    await read;
    expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1", me: { name: "Elke" } });
    stop();
  });

  it.each([
    ["nobody is signed in any more", "signedOut", "u1"],
    ["somebody else signed in", "signedIn", "u2"],
  ])("asks nothing more for an account that is gone: %s", async (_what, status, user) => {
    const waiting = held();
    const live = await fresh(false);
    const { stop } = watch(live);
    const read = live.readTeamFor("u1");
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    session.status = status;
    db.user = user;
    for (const listener of session.listeners) listener();
    waiting[0]?.(status === "signedOut" ? offline : fine(null));
    await Promise.race([read, new Promise((resolve) => setTimeout(resolve, 20))]);
    expect(asked("admin_me")).toBe(1);
    // Signed out: nothing is known, so whoever signs in next starts from the splash, not from a failure.
    if (status === "signedOut") expect(live.liveTeam()).toEqual({ status: "loading" });
    stop();
  });

  describe("and never waits for good", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const never = () => new Promise<Answer>(() => undefined);
    /** The gate's question at the first opening, and whether it has come back. */
    const open = async (live: Awaited<ReturnType<typeof fresh>>) => {
      const { stop } = watch(live);
      const gate = { back: false, stop };
      void live.readTeamFor("u1").then(() => (gate.back = true));
      await vi.advanceTimersByTimeAsync(29_000);
      expect(gate.back).toBe(false);
      expect(live.liveTeam()).toEqual({ status: "loading" });
      await vi.advanceTimersByTimeAsync(1_000);
      return gate;
    };

    it.each(["admin_me", "the session"])("%s that never answers is a failure after 30 seconds, not another 30 on the splash", async (what) => {
      if (what === "admin_me") db.answer = (name) => (name === "admin_me" ? never() : fine([]));
      else db.silent = true;
      const live = await fresh(false);
      const gate = await open(live);
      expect(gate.back).toBe(true);
      expect(live.liveTeam()).toEqual({ status: "failed" });
      expect(asked("admin_me")).toBe(what === "admin_me" ? 1 : 0);
      // "Neu laden" asks again, and lets go of its button whatever comes.
      const again = live.refreshLive();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await again).toBe(false);
      db.silent = false;
      db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
      expect(await live.refreshLive()).toBe(true);
      expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1" });
      gate.stop();
    });

    it("the list of the team that never answers leaves the console open: who this is was answered", async () => {
      db.answer = (name) => (name === "admin_team" ? never() : fine(me()));
      const live = await fresh(false);
      const gate = await open(live);
      expect(gate.back).toBe(true);
      expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1", members: [], membersFailed: true });
      expect([asked("admin_me"), asked("admin_team")]).toEqual([1, 1]);
      gate.stop();
    });

    it.each([
      ["who the next person is", "admin_me"],
      ["everybody", "admin_customers"],
      ["the blocked addresses", "admin_blocked_ips"],
    ])("on a database that is asked for every customer, too: %s never comes (%s)", async (_what, silent) => {
      db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM), admin_customers: fine([MILA]) });
      const live = await fresh();
      expect(await live.refreshLive()).toBe(true);
      // The next account in this tab: the gate waits for the team and for everybody (`refreshLive`).
      db.user = "u2";
      db.answer = (name) => (name === silent ? never() : answers({ admin_me: fine(me({ email: "omar@example.com" })), admin_team: fine(OLD_TEAM), admin_customers: fine([MILA]) })(name));
      const gate = { back: false };
      void live.readTeamFor("u2").then(() => (gate.back = true));
      await vi.advanceTimersByTimeAsync(29_000);
      expect(gate.back).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(gate.back).toBe(true);
      expect(live.liveCustomers()).toMatchObject({ ready: false, failed: true });
    });

    it.each(["the line", "the session"])("\"Neu laden\" lets go of its button when %s went dead, and the figures from before stay", async (what) => {
      db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM), admin_customers: fine([MILA]) });
      const live = await fresh();
      await live.refreshLive();
      if (what === "the line") db.answer = never;
      else db.silent = true;
      let came: boolean | null = null;
      void live.refreshLive().then((ok) => (came = ok));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(came).toBe(false);
      expect(live.liveCustomers()).toMatchObject({ ready: true, failed: true, customers: [{ username: "mila" }] });
    });

    it("page views that never come leave the customers there and say so", async () => {
      db.answer = (name) => (name === "admin_page_stats" ? never() : answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM), admin_customers: fine([MILA]) })(name));
      const live = await fresh();
      void live.refreshLive();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(live.liveCustomers()).toMatchObject({ ready: true, failed: false, viewsFailed: true, viewsMeasured: false, customers: [{ username: "mila" }] });
    });

    it("the silence the person before left behind is not the next one's: a read that fails is asked for once more", async () => {
      const waiting = held();
      const live = await fresh(false);
      db.user = "u2";
      const before = watch(live);
      await vi.advanceTimersByTimeAsync(29_000);
      expect(waiting).toHaveLength(1);
      session.status = "signedOut";
      for (const listener of session.listeners) listener();
      before.stop();
      // The next person, on a line that works; a second later the first one's question has waited its whole time.
      session.status = "signedIn";
      db.user = "u1";
      const { stop } = watch(live);
      const read = live.readTeamFor("u1");
      await vi.advanceTimersByTimeAsync(1_500);
      expect(waiting).toHaveLength(2);
      waiting[1]?.(offline);
      await vi.advanceTimersByTimeAsync(0);
      expect(waiting).toHaveLength(3);
      waiting[2]?.(fine(me()));
      await read;
      expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1" });
      stop();
    });

    it("only an answer that never came stops the second question: a failure that throws does not", async () => {
      db.broken = true;
      const live = await fresh(false);
      const { stop } = watch(live);
      const read = live.readTeamFor("u1");
      db.broken = false;
      db.answer = answers({ admin_me: fine(me()), admin_team: fine(OLD_TEAM) });
      await read;
      expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1" });
      stop();
    });

    it("an answer that comes after all changes nothing any more", async () => {
      const waiting = held();
      const live = await fresh(false);
      const gate = await open(live);
      waiting[0]?.(fine(me()));
      await vi.advanceTimersByTimeAsync(0);
      expect(live.liveTeam()).toEqual({ status: "failed" });
      gate.stop();
    });
  });

  it("an older answer never comes back once the newer one was shown", async () => {
    const waiting = held();
    const live = await fresh(false);
    const old = live.refreshLive();
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    const recent = live.refreshLive();
    await vi.waitFor(() => expect(waiting).toHaveLength(2));
    waiting[1]?.(fine(me()));
    await recent;
    waiting[0]?.(fine(null));
    // Nothing newer is on its way any more: whoever waited for the old one is done, and the newer answer stays.
    await old;
    expect(live.liveTeam()).toMatchObject({ status: "ready", account: "u1" });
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

describe("a database that answers the console's own questions", () => {
  const FULL = { admin_me: fine(me()), admin_team: fine(OLD_TEAM), admin_customers: fine([MILA]) };

  it("is never asked for everybody: not at the start, not by hand, not after an action", async () => {
    db.answer = answers(FULL);
    const live = await fresh(false);
    expect(await live.refreshLive()).toBe(true);
    expect([...db.calls].sort()).toEqual(["admin_me", "admin_team"]);
    expect(live.liveCustomers()).toMatchObject({ ready: false, failed: false });
  });

  it("is asked again after an action for what somebody looks at", async () => {
    db.answer = answers(FULL);
    const live = await fresh(false);
    let answer = 1;
    const numbers = live.liveQuestions((_question: { page: number }) => Promise.resolve(answer));
    const stop = numbers.subscribe({ page: 1 }, () => undefined);
    await vi.waitFor(() => expect(numbers.get({ page: 1 }).value).toBe(1));
    answer = 2;
    await live.refreshLive();
    expect(numbers.get({ page: 1 })).toEqual({ value: 2, failed: false });
    stop();
  });

  it("is forgotten with the session, what somebody looks at too", async () => {
    db.answer = answers(FULL);
    const live = await fresh(false);
    await live.refreshLive();
    const people = live.liveQuestions((_question: { page: number }) => Promise.resolve("Mila"));
    const stop = people.subscribe({ page: 1 }, () => undefined);
    await vi.waitFor(() => expect(people.get({ page: 1 }).value).toBe("Mila"));
    session.status = "signedOut";
    for (const listener of session.listeners) listener();
    expect(people.get({ page: 1 })).toEqual({ value: null, failed: false });
    stop();
  });

  it("that turns out to be an old one is asked for everybody from then on", async () => {
    db.answer = answers({ ...FULL, admin_overview: { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_overview" } } });
    const live = await fresh(false);
    await expect(live.askConsole("admin_overview", {})).rejects.toThrow("missing");
    db.calls = [];
    await live.refreshLive();
    expect([...db.calls].sort()).toEqual(ALL);
    expect(live.liveCustomers()).toMatchObject({ ready: true, customers: [{ username: "mila" }] });
  });
});
