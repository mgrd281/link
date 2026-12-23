import { describe, expect, it } from "vitest";

import { customersFound, customersPage, customersPageFrom, customersSorted, momentOf, signInsPage, signInsPageFrom, type CustomerQuery } from "./pages";
import { sampleCustomers } from "./sample";

/*
 * The list and the log, a page at a time. The numbers and names are what the screens showed of the sample customers when
 * they still counted by themselves (written down before the change), so the demo and the way without the migration show
 * the same. That the database cuts and orders alike: supabase/tests/console_reads.test.sql.
 */
const NOW = Date.UTC(2026, 10, 19, 12);
const customers = sampleCustomers(NOW);
const EVERYBODY: CustomerQuery = { search: "", plans: [], statuses: [], country: "", sort: "newest", page: 0 };
/** Total, the page given, its first three and its last customer. */
const shown = (query: Partial<CustomerQuery>) => {
  const { rows, total, page } = customersPage(customers, { ...EVERYBODY, ...query }, NOW);
  return [total, page, rows.length, rows.slice(0, 3).map((row) => row.id), rows.at(-1)?.id];
};

describe("a page of the customers", () => {
  it.each<[string, Partial<CustomerQuery>, unknown[]]>([
    ["the newest", {}, [240, 0, 25, ["cus_d4418284a2b5c1", "cus_15986913e24507", "cus_7e69e94e3d92cc"], "cus_05ce2c904c9e12"]],
    ["one plan, last seen first, page 3", { plans: ["free"], sort: "lastSeen", page: 2 }, [210, 2, 25, ["cus_233f15e2a8f7f5", "cus_a7a1abab3cde78", "cus_159889f519b4fc"], "cus_ead6cd1556010d"]],
    ["by revenue, page 2", { sort: "revenue", page: 1 }, [240, 1, 25, ["cus_15986913e24507", "cus_7e69e94e3d92cc", "cus_9c55c6eb1072dd"], "cus_b239fd08bb85c2"]],
    ["by views, two states", { plans: ["pro"], statuses: ["active", "past_due"], sort: "views" }, [25, 0, 25, ["cus_33da213bb53c45", "cus_6aa9a0d5b83693", "cus_15986913e24507"], "cus_e5ba3bbdab6c19"]],
    ["a name, however it is typed", { search: " OMAR " }, [6, 0, 6, ["cus_d4418284a2b5c1", "cus_7e69e94e3d92cc", "cus_044533ccafd8ed"], "cus_2cbcf7ec2f05a0"]],
    ["the start of an address, past the end", { search: "203.0.113.", page: 9 }, [100, 3, 25, ["cus_d1eb2259c20d6a", "cus_b61358d7a840d7", "cus_c7a2d2a7bfe8ef"], "cus_6aa9a0d5b83693"]],
    ["nobody", { statuses: ["suspended"], country: "DE", page: 3 }, [0, 0, 0, [], undefined]],
  ])("%s", (_name, query, expected) => {
    expect(shown(query)).toEqual(expected);
  });

  it("puts the newest plan first for the subscriptions", () => {
    expect(shown({ plans: ["pro"], sort: "started", page: 1 })).toEqual([30, 1, 5, ["cus_03f23959276c7b", "cus_ae4fb7eb653f3d", "cus_2f873a03cc3082"], expect.any(String)]);
    expect(shown({ plans: ["pro"], statuses: ["canceled"], sort: "started" }).slice(0, 4)).toEqual([2, 0, 2, ["cus_d4dc2c2103b740", "cus_03f23959276c7b"]]);
  });

  it("gives the countries of everybody, whatever the filters", () => {
    const { countries, total } = customersPage(customers, { ...EVERYBODY, country: "XX" }, NOW);
    expect(total).toBe(0);
    expect(countries).toHaveLength(new Set(customers.map(({ country }) => country)).size);
    expect(countries).toContain("AT");
  });

  it("by views is the newest first where nobody counts them", () => {
    const uncounted = customers.toReversed().map((customer) => ({ ...customer, usage: { ...customer.usage, views30: 0 } }));
    expect(customersSorted(uncounted, "views", NOW).map(({ id }) => id)).toEqual(customersSorted(customers, "newest", NOW).map(({ id }) => id));
  });

  it("keeps an account of this browser under its own state", () => {
    const [here, other] = customers;
    if (!here || !other) throw new Error("no sample");
    expect(customersFound([{ ...here, source: "device" }, other], { ...EVERYBODY, statuses: ["device"] }).map(({ id }) => id)).toEqual([here.id]);
  });
});

describe("a page of the sign-in log", () => {
  const blocked = [{ ip: "203.0.113.66" }, { ip: "192.0.2.173" }];
  const view = ({ rows }: ReturnType<typeof signInsPage>, from = 0) => rows.slice(from, from + 3).map((row) => [row.login.id, row.customer.id, row.flags]);

  it("counts the panes and the tiles, and marks what is odd", () => {
    const all = signInsPage(customers, blocked, { pane: "all", page: 0 }, NOW);
    expect(all).toMatchObject({ total: 852, page: 0, counts: { all: 852, failed: 94, risky: 79 }, figures: { signIns: 21, failed: 22, burst: true, newDevices: 5 } });
    expect(view(all)).toEqual([
      ["lg_004ca523a1", "cus_b4b08800cf0456", ["failed-burst"]],
      ["lg_c5948b1ccd", "cus_b4b08800cf0456", ["failed-burst"]],
      ["lg_9e571cbeba", "cus_b4b08800cf0456", []],
    ]);
    const risky = signInsPage(customers, blocked, { pane: "risky", page: 1 }, NOW);
    expect(risky).toMatchObject({ total: 79, page: 1, counts: all.counts, figures: all.figures });
    expect(view(risky)).toEqual([
      ["lg_14232ba761", "cus_876d88c3695e86", ["blocked-ip"]],
      ["lg_6061eade8c", "cus_b692eab6797e73", ["new-device"]],
      ["lg_b9773ddbdf", "cus_2c4b9f012c4989", ["new-device"]],
    ]);
  });

  it("gives the last page for one past the end, and nothing of nobody", () => {
    expect(signInsPage(customers, blocked, { pane: "failed", page: 99 }, NOW)).toMatchObject({ total: 94, page: 3, rows: { length: 19 } });
    expect(signInsPage([], [], { pane: "all", page: 2 }, NOW)).toEqual({ rows: [], total: 0, page: 0, counts: { all: 0, failed: 0, risky: 0 }, figures: { signIns: 0, failed: 0, burst: false, newDevices: 0 } });
  });
});

describe("an answer of the database", () => {
  const ROW = {
    id: "c1", name: "Mila", email: null, username: "mila", locale: "de", country: "", createdAt: "2026-12-01T00:00:00Z", lastSeenAt: "2026-12-02T00:00:00Z", status: "active", verified: false,
    subscription: { plan: "pro", status: null, source: null, invoiceCount: 2, invoices: [] }, usage: { kind: "other", template: "", blocks: 0, onboarded: false, views30: 0, clicks30: 0 }, logins: [], notes: [],
  };
  const PAGE = { now: "2026-12-23T18:27:41.972015+00:00", viewsMeasured: false, total: 26, page: 1, countries: ["DE"], rows: [ROW] };
  const LOGIN = { id: "l1", at: "2026-12-23T18:00:00Z", ip: "203.0.113.7", country: null, city: null, device: { type: "mobile", os: "iOS", browser: "Safari" }, deviceId: "d", signature: null, result: "failed" };
  const LOG = { now: PAGE.now, page: 0, total: 1, counts: { all: 3, failed: 1, risky: 0 }, figures: { signIns: 2, failed: 1, burst: false, newDevices: 0 }, rows: [{ login: LOGIN, customer: { id: "c1", name: "Mila" }, flags: ["failed-burst"] }] };

  it("is read as it stands, with its own time", () => {
    expect(customersPageFrom(PAGE)).toEqual({ rows: [{ ...ROW, source: "live" }], total: 26, page: 1, countries: ["DE"] });
    expect(signInsPageFrom(LOG)).toEqual({ rows: LOG.rows, total: 1, page: 0, counts: LOG.counts, figures: LOG.figures });
    expect(momentOf(PAGE)).toBe(Date.parse("2026-12-23T18:27:41.972Z"));
  });

  it("that lacks something is none: a read that failed, never an empty list", () => {
    for (const key of ["total", "page", "countries", "rows"]) expect(() => customersPageFrom({ ...PAGE, [key]: undefined }), key).toThrow();
    for (const key of ["id", "name", "username", "subscription", "usage", "logins", "notes"]) expect(() => customersPageFrom({ ...PAGE, rows: [{ ...ROW, [key]: undefined }] }), key).toThrow();
    for (const key of ["total", "page", "counts", "figures", "rows"]) expect(() => signInsPageFrom({ ...LOG, [key]: undefined }), key).toThrow();
    for (const odd of [null, "", [], undefined]) {
      expect(() => customersPageFrom(odd)).toThrow();
      expect(() => signInsPageFrom(odd)).toThrow();
      expect(() => momentOf(odd)).toThrow();
    }
    expect(() => momentOf({ now: "soon" })).toThrow();
  });
});
