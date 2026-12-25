import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The log read page by page (admin_activity_page, 20261228100000_activity_pages.sql), against a stand-in for the
 * browser's client; and the way without the migration: the last 300 entries, filtered here.
 */
interface Answer { data: unknown; error: { code?: string; message: string } | null }
const db = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], answer: (_name: string, _args: Record<string, unknown>): unknown => null, gate: 0, refreshed: 0, signOut: [] as (() => void)[] }));
vi.mock("@/lib/supabase/browser", () => ({
  browserSupabase: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      db.calls.push([name, args]);
      return Promise.resolve(db.answer(name, args) as Answer);
    },
  }),
}));
vi.mock("../live", async (original) => ({
  ...(await original<object>()),
  refreshLive: () => {
    db.refreshed += 1;
    return Promise.resolve(true);
  },
  // What a sign-out forgets.
  withTeam: <T extends { forget: () => void }>(store: T) => {
    db.signOut.push(store.forget);
    return store;
  },
}));
vi.mock("../mfa/step-up", () => ({
  backToGate: () => {
    db.gate += 1;
    return Promise.resolve();
  },
}));

const fine = (data: unknown): Answer => ({ data, error: null });
const MISSING: Answer = { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_activity_page in the schema cache" } };
const entry = (id: number, patch: Record<string, unknown> = {}) => ({
  id: String(id),
  at: new Date(Date.UTC(2026, 11, 1) + id * 60_000).toISOString(),
  actor: "elke@example.com",
  action: "customer.note",
  target: `user-${String(id)}`,
  targetId: null,
  details: { secret: "x" },
  ...patch,
});

/** The module of a page just loaded: what it remembers of the database starts anew. */
async function fresh() {
  vi.resetModules();
  return (await import("./read")).readActivity;
}

beforeEach(() => {
  db.calls = [];
  db.gate = 0;
  db.refreshed = 0;
  db.signOut = [];
});

describe("a database with the function", () => {
  it("is asked for one page, and for the next one by a number", async () => {
    db.answer = (_name, args) => fine(args.before_id === undefined ? { rows: [entry(4), entry(3)], next: "3" } : { rows: [entry(2)], next: null });
    const readActivity = await fresh();
    const first = await readActivity({ rows: 2 });
    expect(first.events.map((event) => event.id)).toEqual(["4", "3"]);
    expect(first).toMatchObject({ next: "3", partial: null });
    const second = await readActivity({ rows: 2, before: first.next });
    expect(second.events.map((event) => event.id)).toEqual(["2"]);
    expect(second.next).toBeNull();
    // Nothing is sent that holds nothing.
    expect(db.calls).toEqual([
      ["admin_activity_page", { max_rows: 2 }],
      ["admin_activity_page", { max_rows: 2, before_id: 3 }],
    ]);
  });

  it("gets every condition, the search without the spaces around it", async () => {
    db.answer = () => fine({ rows: [], next: null });
    const readActivity = await fresh();
    await readActivity({ kinds: ["order.%"], search: " mila ", actors: ["omar@example.com"], about: { id: "cus_1", username: "mila" } });
    await readActivity({ kinds: [], search: "  ", actors: [] });
    // Addresses without a search would say nothing: they are not sent.
    await readActivity({ search: "", actors: ["omar@example.com"] });
    expect(db.calls.map(([, args]) => args)).toEqual([
      { max_rows: 50, kinds: ["order.%"], search_text: "mila", actors: ["omar@example.com"], about_id: "cus_1" },
      { max_rows: 50 },
      { max_rows: 50 },
    ]);
  });

  it("hands on what an entry shows and nothing else", async () => {
    db.answer = () => fine({ rows: [entry(1, { targetId: "cus_1" })], next: null });
    const readActivity = await fresh();
    expect((await readActivity({})).events).toEqual([{ id: "1", at: "2026-12-01T00:01:00.000Z", actor: "elke@example.com", action: "customer.note", target: "user-1", targetId: "cus_1" }]);
  });
});

describe("a read that fails", () => {
  it.each<[string, () => unknown]>([
    ["a refusal", () => ({ data: null, error: { code: "42501", message: "linkyo:forbidden" } })],
    ["no connection", () => ({ data: null, error: { code: "", message: "TypeError: Failed to fetch" } })],
    ["a call that throws", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["an empty answer", () => fine(null)],
    ["a list instead of a page", () => fine([])],
    ["a page without its rows", () => fine({ next: null })],
    ["an entry that is none", () => fine({ rows: [{ id: "1" }], next: null })],
    ["an entry without a time", () => fine({ rows: [entry(1, { at: "yesterday" })], next: null })],
    ["a place that is none", () => fine({ rows: [entry(1)], next: 1 })],
  ])("says so, never an empty log: %s", async (_name, answer) => {
    db.answer = answer;
    const readActivity = await fresh();
    await expect(readActivity({})).rejects.toThrow();
    expect(db.calls).toHaveLength(1);
  });

  it("goes back to the gate when the second step is missing", async () => {
    db.answer = () => ({ data: null, error: { code: "42501", message: "linkyo:mfaRequired" } });
    const readActivity = await fresh();
    await expect(readActivity({})).rejects.toThrow();
    expect([db.gate, db.refreshed]).toEqual([1, 0]);
  });

  it("asks once who this is by now when a member is refused, and again only after an answer", async () => {
    const REFUSED: Answer = { data: null, error: { code: "42501", message: "linkyo:forbidden" } };
    db.answer = () => REFUSED;
    const readActivity = await fresh();
    // The log is read again with the team: without the "once" the two would go on asking each other.
    for (const _again of [1, 2, 3]) await expect(readActivity({})).rejects.toThrow();
    expect([db.gate, db.refreshed]).toEqual([0, 1]);
    db.answer = () => fine({ rows: [], next: null });
    await readActivity({});
    db.answer = () => REFUSED;
    await expect(readActivity({})).rejects.toThrow();
    expect(db.refreshed).toBe(2);
    // A server that is down says nothing about the member.
    db.answer = () => ({ data: null, error: { message: "fetch failed" } });
    await expect(readActivity({})).rejects.toThrow();
    expect(db.refreshed).toBe(2);
  });

  it("asks again for whoever signs in next in this tab: the refusal was the one before's", async () => {
    db.answer = () => ({ data: null, error: { code: "42501", message: "linkyo:forbidden" } });
    const readActivity = await fresh();
    await expect(readActivity({})).rejects.toThrow();
    await expect(readActivity({})).rejects.toThrow();
    expect(db.refreshed).toBe(1);
    for (const forget of db.signOut) forget();
    await expect(readActivity({})).rejects.toThrow();
    expect(db.refreshed).toBe(2);
  });
});

describe("a database without the function", () => {
  const old = (rows: unknown) => (name: string) => (name === "admin_activity_page" ? MISSING : fine(rows));
  const many = Array.from({ length: 300 }, (_, n) => entry(300 - n, n === 0 ? { action: "order.refund", target: "Mila" } : {}));

  it("gives the last 300 entries and says how many they are", async () => {
    db.answer = old(many);
    const readActivity = await fresh();
    const page = await readActivity({});
    expect(page.events).toHaveLength(300);
    expect(page).toMatchObject({ next: null, partial: 300 });
    expect(db.calls).toEqual([
      ["admin_activity_page", { max_rows: 50 }],
      ["admin_activity", { max_rows: 300 }],
    ]);
  });

  it("is not asked for it again before the page is loaded anew", async () => {
    db.answer = old(many);
    const readActivity = await fresh();
    await readActivity({});
    await readActivity({ kinds: ["order.%"] });
    expect(db.calls.map(([name]) => name)).toEqual(["admin_activity_page", "admin_activity", "admin_activity"]);
  });

  it("is searched and filtered here by the same rules, and still says that it is not all", async () => {
    db.answer = old(many);
    const readActivity = await fresh();
    expect(await readActivity({ kinds: ["order.%"], search: "mila" })).toMatchObject({ events: [{ id: "300" }], next: null, partial: 300 });
    expect((await readActivity({ about: { id: "cus_1", username: "user-7" } })).events.map((event) => event.id)).toEqual(["7"]);
    expect(await readActivity({ search: "nobody" })).toEqual({ events: [], next: null, partial: 300 });
  });

  it("with fewer entries has the whole log", async () => {
    db.answer = old([entry(2), entry(1)]);
    const readActivity = await fresh();
    expect(await readActivity({})).toMatchObject({ next: null, partial: null });
  });

  it("can fail too", async () => {
    db.answer = old(null);
    const readActivity = await fresh();
    await expect(readActivity({})).rejects.toThrow();
  });

  it("never starts again from the top in the middle of the log", async () => {
    // Rolled back between two pages: the last 300 entries under what is shown would repeat it.
    db.answer = old(many);
    const readActivity = await fresh();
    await expect(readActivity({ before: "120" })).rejects.toThrow();
    expect(db.calls).toHaveLength(1);
  });
});

describe("a line that went dead", () => {
  it.each([
    ["admin_activity_page", () => new Promise(() => undefined)],
    ["admin_activity", (name: string) => (name === "admin_activity" ? new Promise(() => undefined) : MISSING)],
  ] as const)("%s that never answers is a failure after 30 seconds, never an empty log", async (name, answer) => {
    db.answer = answer;
    const readActivity = await fresh();
    vi.useFakeTimers();
    try {
      let over = "";
      void readActivity({}).then(
        () => (over = "read"),
        () => (over = "failed"),
      );
      await vi.advanceTimersByTimeAsync(29_000);
      expect([over, db.calls.at(-1)?.[0]]).toEqual(["", name]);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(over).toBe("failed");
      // Asked again: whatever the first one still brings changes nothing.
      db.answer = () => fine(name === "admin_activity" ? [entry(1)] : { rows: [entry(1)], next: null });
      expect((await readActivity({})).events.map((event) => event.id)).toEqual(["1"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
