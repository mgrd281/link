import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

/*
 * What a screen of the console keeps in the address, and what never goes there: the plain functions behind the hooks.
 * The hooks themselves (the browser's Back, a reload, the navigation's link) are proven by e2e/admin-place-app.spec.ts.
 */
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
vi.mock("@/lib/supabase/browser", () => ({
  browserSupabase: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) }, rpc: () => Promise.resolve({ data: null, error: null }) }),
}));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/admin/customers" }));

const { refreshLive } = await import("./live");
const { changedQuery, countryCode, keepAddress, lastAddress, nextQuery, oneOf, pageNumber, rememberSearch, returnPath, searchQuery, searchText, someOf } = await import("./url-state");
import type { Field, Values } from "./url-state";

const plan = someOf(["free", "pro"]);
const sort = oneOf(["newest", "lastSeen", "revenue"], "newest");
const FIELDS = { plan, sort, country: countryCode, page: pageNumber };

describe("the fields", () => {
  const cases: [string, Field<unknown>, (string | null)[], unknown][] = [
    ["one of a few", sort, [null, "", "oldest", "newest,revenue", "NEWEST", "toString"], "newest"],
    ["some of a few", plan, [null, "", "gold", "PRO", ",", "free pro", "length"], []],
    ["a country", countryCode, [null, "", "de", "DEU", "D1", "<b>", "Ä\u00d6"], ""],
    ["a page", pageNumber, [null, "", "0", "1", "-2", "2.5", "1e3", "02", " 2", "10000", "zwei"], 0],
  ];
  it.each(cases)("%s: rubbish reads as nothing chosen, and that is not written", (_name, field, rubbish, nothing) => {
    for (const raw of rubbish) {
      expect(field.read(raw), String(raw)).toEqual(nothing);
      expect(field.write(field.read(raw)), String(raw)).toBeNull();
    }
  });

  it.each([
    ["one of a few", sort, "revenue", "revenue"],
    ["some of a few", plan, ["pro"], "pro"],
    ["several of a few", plan, ["free", "pro"], "free,pro"],
    ["a country", countryCode, "DE", "DE"],
    ["the second page", pageNumber, 1, "2"],
    ["the last page there is", pageNumber, 9998, "9999"],
  ] as [string, Field<unknown>, unknown, string][])("%s goes there and back", (_name, field, value, raw) => {
    expect(field.write(value)).toBe(raw);
    expect(field.read(raw)).toEqual(value);
  });

  it("several choices keep the order of the list, whatever order they came in, and each stands once", () => {
    expect(plan.read("pro,free,gold,pro")).toEqual(["free", "pro"]);
    expect(plan.write(["pro", "free"])).toBe("free,pro");
  });

  it("a page nobody can be on is not written", () => {
    for (const page of [-1, 0, 1.5, Number.NaN, 9999]) expect(pageNumber.write(page), String(page)).toBeNull();
  });

  it("a field keeps its words as its type", () => {
    expectTypeOf<Values<typeof FIELDS>>().toEqualTypeOf<{ plan: readonly ("free" | "pro")[]; sort: "newest" | "lastSeen" | "revenue"; country: string; page: number }>();
  });
});

describe("the address after a change", () => {
  it("holds what is chosen and leaves out what is not", () => {
    expect(nextQuery("", FIELDS, { plan: ["free", "pro"], country: "DE", page: 1 })).toBe("plan=free,pro&country=DE&page=2");
    expect(nextQuery("?plan=free,pro&country=DE&page=2", FIELDS, { plan: [], page: 0 })).toBe("country=DE");
    expect(nextQuery("?sort=revenue", FIELDS, { sort: "newest" })).toBe("");
  });

  it("keeps what it does not know, and the fields nobody touched", () => {
    expect(nextQuery("?ref=mail&sort=revenue&q=1&page=3", FIELDS, { country: "AT", page: 0 })).toBe("ref=mail&sort=revenue&q=1&country=AT");
  });

  it("two changes in one moment both stay: each starts from the address as it stands", () => {
    const next = (values: Values<typeof FIELDS>) => ({ page: values.page + 1 });
    const once = changedQuery("?sort=revenue", FIELDS, next);
    expect(once).toBe("sort=revenue&page=2");
    expect(changedQuery(`?${once}`, FIELDS, next)).toBe("sort=revenue&page=3");
    const add = (name: "free" | "pro") => (values: Values<typeof FIELDS>) => ({ plan: [...values.plan, name] });
    expect(changedQuery(`?${changedQuery("", FIELDS, add("free"))}`, FIELDS, add("pro"))).toBe("plan=free,pro");
    // What does not depend on the state may still be said plainly.
    expect(changedQuery("?page=3", FIELDS, { country: "DE", page: 0 })).toBe("country=DE");
  });

  it("goes along to the sign-in and back, but only as this module writes it", () => {
    expect(returnPath("/admin/customers", "?plan=pro&status=past_due,trialing&page=2")).toBe("/admin/customers?plan=pro&status=past_due,trialing&page=2");
    for (const odd of ["", "?", "?x=https://evil.example", "?x=%0a", "?a=<b>"]) expect(returnPath("/admin/reports", odd), odd).toBe("/admin/reports");
  });

  it("says that somebody searched, never for whom, and starts at the first page again", () => {
    expect(searchQuery("?plan=pro&page=4", "mila.k@example.com")).toBe("plan=pro&q=1");
    expect(searchQuery("?plan=pro&q=1", "203.0.113.7")).toBe("plan=pro&q=1");
    expect(searchQuery("?plan=pro&q=1&page=2", "")).toBe("plan=pro");
  });
});

describe("what the tab remembers", () => {
  beforeEach(async () => {
    session.status = "signedIn";
    // The team's store watches the account from its first read on.
    await refreshLive();
  });

  it("a text and an address belong to their screen", () => {
    rememberSearch("/admin/customers", "mila");
    keepAddress("/admin/customers", "?plan=pro&q=1");
    expect([searchText("/admin/customers"), searchText("/admin/activity")]).toEqual(["mila", ""]);
    expect([lastAddress("/admin/customers"), lastAddress("/admin/security")]).toEqual(["/admin/customers?plan=pro&q=1", "/admin/security"]);
    keepAddress("/admin/customers", "");
    expect(lastAddress("/admin/customers")).toBe("/admin/customers");
  });

  it("nothing after a sign-out", () => {
    rememberSearch("/admin/customers", "mila");
    keepAddress("/admin/customers", "?plan=pro&q=1");
    session.status = "signedOut";
    for (const listener of session.listeners) listener();
    expect(searchText("/admin/customers")).toBe("");
    expect(lastAddress("/admin/customers")).toBe("/admin/customers");
  });
});
