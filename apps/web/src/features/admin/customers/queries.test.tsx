import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { CustomerQuery } from "./pages";

/*
 * What a member starts by hand, on real accounts: the CSV file and the look-up of one page. Neither ever takes half a
 * list, or a read that failed, for an answer. What the screens draw while a question is on its way is in
 * questions.test.ts; the hooks against a real browser are in e2e/admin-reads-app.spec.ts.
 */
interface Reply { data: unknown; error: { code?: string; message: string } | null }
const db = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], reply: (_name: string, _args: Record<string, unknown>): unknown => null }));
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/admin", useRouter: () => ({}) }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/browser", () => ({
  loadBrowserSupabase: () => Promise.resolve({}),
  browserSupabase: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: "u1" } } }, error: null }) },
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      db.calls.push([name, args]);
      return Promise.resolve(db.reply(name, args) as Reply);
    },
  }),
}));
vi.mock("@/features/account/store", () => ({ accountStore: { getSnapshot: () => ({ status: "signedIn" }), subscribe: () => () => undefined }, useAccount: () => ({ status: "loading" }) }));
vi.mock("@/features/referrals/team", () => ({ useReferralQueue: () => ({ status: "ready", queue: { verifications: [], held: [], rewards: [] } }) }));

const fine = (data: unknown): Reply => ({ data, error: null });
const failed = (code: string, message = ""): Reply => ({ data: null, error: { code, message } });
const OFFLINE = failed("", "TypeError: Failed to fetch");
const MISSING = failed("PGRST202", "Could not find the function in the schema cache");
const NOW = "2026-12-23T12:00:00+00:00";

/** A row as the database gives it; the later the number, the older the account. */
const row = (index: number) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  name: `Kundin ${String(index)}`,
  username: `k${String(index)}`,
  email: null,
  country: "DE",
  createdAt: new Date(Date.parse(NOW) - index * 60_000).toISOString(),
  lastSeenAt: NOW,
  status: "active",
  verified: false,
  subscription: { plan: "free", status: null, invoiceCount: 0, invoices: [] },
  usage: { kind: "other", template: "nocturne", blocks: 1, onboarded: true, views30: index, clicks30: 0 },
  logins: [],
  notes: [],
});
/** The table of a database: `count` customers, read by id as `admin_customers_page` does with `after`. */
const table = (count: number) => (_name: string, args: Record<string, unknown>) =>
  fine({ now: NOW, viewsMeasured: true, rows: Array.from({ length: count }, (_, index) => row(index + 1)).filter(({ id }) => id > String(args.after)).slice(0, Number(args.size)) });

const loaded = () => import("./queries");
type Queries = Awaited<ReturnType<typeof loaded>>;
/** What a hook gives a screen that is drawn once. */
async function given<T>(use: (queries: Queries) => T): Promise<T> {
  vi.resetModules();
  const queries = await loaded();
  const seen: T[] = [];
  const Probe = () => {
    seen.push(use(queries));
    return null;
  };
  renderToStaticMarkup(<Probe />);
  const [first] = seen;
  if (first === undefined) throw new Error("nothing drawn");
  return first;
}

const QUERY: Omit<CustomerQuery, "page"> = { search: "  Kundin ", plans: ["free"], statuses: [], country: "DE", sort: "newest" };

// The first import compiles the console's modules, which takes longer than a case may on a busy machine.
beforeAll(async () => {
  await loaded();
}, 60_000);
beforeEach(() => {
  db.calls = [];
  db.reply = () => fine(null);
});

describe("the customers for the CSV file", () => {
  const read = () => given((queries) => queries.useCustomersExport()).then((everybody) => everybody(QUERY));

  it("are read a hundred at a time by id, each once, in the order of the list", async () => {
    db.reply = table(230);
    const file = await read();
    expect(file?.rows).toHaveLength(230);
    expect(new Set(file?.rows.map(({ id }) => id)).size).toBe(230);
    expect(file?.rows.slice(0, 2).map(({ name, source }) => [name, source])).toEqual([["Kundin 1", "live"], ["Kundin 2", "live"]]);
    expect(file).toMatchObject({ now: Date.parse(NOW), viewsMeasured: true });
    expect(db.calls.map(([name, { after }]) => [name, after])).toEqual([
      ["admin_customers_page", "00000000-0000-0000-0000-000000000000"],
      ["admin_customers_page", row(100).id],
      ["admin_customers_page", row(200).id],
    ]);
    expect(db.calls[0]?.[1]).toEqual({ search_text: "Kundin", plans: ["free"], statuses: [], place: "DE", sort: "newest", size: 100, after: "00000000-0000-0000-0000-000000000000" });
  });

  it("are searched for with the first eighty characters, none of them cut in half", async () => {
    db.reply = table(0);
    const read = (search: string) => given((queries) => queries.useCustomersExport()).then((everybody) => everybody({ ...QUERY, search }));
    await read(` a${"\u{1f680}".repeat(60)}${"b".repeat(60)} `);
    expect(db.calls[0]?.[1].search_text).toBe(`a${"\u{1f680}".repeat(60)}${"b".repeat(19)}`);
    await read("\u{1f680}".repeat(90));
    expect(db.calls[1]?.[1].search_text).toBe("\u{1f680}".repeat(80));
  });

  it("are nobody when an answer never comes", async () => {
    const everybody = await given((queries) => queries.useCustomersExport());
    // Once with an answer: what the rules are fetched with is no timer of the case's.
    db.reply = table(0);
    await everybody(QUERY);
    vi.useFakeTimers();
    try {
      db.reply = () => new Promise(() => undefined);
      const file = everybody(QUERY);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await file).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("need one more look when the last hundred is a full one, and are none where nobody fits", async () => {
    db.reply = table(100);
    expect((await read())?.rows).toHaveLength(100);
    expect(db.calls).toHaveLength(2);
    db.reply = table(0);
    expect((await read())?.rows).toEqual([]);
  });

  it.each<[string, (after: string) => Reply]>([
    ["the network was away in the middle", () => OFFLINE],
    ["the database gave up", () => failed("57014", "canceling statement due to statement timeout")],
    ["an answer cannot be read", () => fine({ now: NOW, viewsMeasured: true, rows: [{ id: "x" }] })],
    ["the answers do not move on", () => fine({ now: NOW, viewsMeasured: true, rows: Array.from({ length: 100 }, (_, index) => row(index + 1)) })],
  ])("are nobody when %s: half a list is no file", async (_why, second) => {
    const first = table(230);
    db.reply = (name, args) => (String(args.after) === row(0).id.replace("4000-8000", "0000-0000") ? first(name, args) : second(String(args.after)));
    expect(await read()).toBeNull();
    expect(db.calls).toHaveLength(2);
  });
});

describe("looking up one page", () => {
  const lookup = () => given((queries) => queries.useCustomerLookup());
  const MILA = { id: row(1).id, name: "Mila", username: "mila", status: "active" };

  it("asks for this one and nobody else", async () => {
    db.reply = (_name, { page_name }) => fine(page_name === "mila" ? MILA : null);
    const look = await lookup();
    expect(await look("mila")).toEqual(MILA);
    expect(await look("gibt-es-nicht")).toBe("none");
    expect(db.calls).toEqual([
      ["admin_customer_lookup", { page_name: "mila" }],
      ["admin_customer_lookup", { page_name: "gibt-es-nicht" }],
    ]);
  });

  it.each([OFFLINE, failed("57014"), fine({ id: 7 })])("never says that nobody has it after a failed read (%o)", async (answer) => {
    db.reply = () => answer;
    expect(await (await lookup())("mila")).toBeNull();
    expect(db.calls.map(([name]) => name)).not.toContain("admin_customers");
  });

  it("gives up on an answer that never comes", async () => {
    vi.useFakeTimers();
    try {
      const look = await lookup();
      db.reply = () => new Promise(() => undefined);
      const asked = look("mila");
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await asked).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("finds them in the list where the database has no look-up", async () => {
    db.reply = (name) => (name === "admin_customer_lookup" ? MISSING : fine(name === "admin_me" ? { role: "owner", email: "e@example.com", permissions: ["orders.view"] } : name === "admin_customers" ? [row(1), row(2)] : []));
    const look = await lookup();
    expect(await look("k2")).toMatchObject({ id: row(2).id, username: "k2" });
    expect(await look("k3")).toBe("none");
  });
});
