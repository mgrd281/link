import { describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";

import { ACTIVITY_ICONS } from "../activity-icons";
import { can, type ActivityEvent, type Role } from "../types";
import { ACTIVITY_GROUPS, groupsFor, isAbout, matches, picks, type ActivityGroup } from "./groups";

/** The kinds of the activity log, one list for the database and the browser (programme D6.7). */
const flags = vi.hoisted(() => ({ bookings: true }));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get bookingsEnabled() {
    return flags.bookings;
  },
}));

const event = (action: ActivityEvent["action"], patch: Partial<ActivityEvent> = {}): ActivityEvent => ({ id: "1", at: "2026-12-23T10:00:00Z", actor: "elke@example.com", action, target: "mila", ...patch });
const groupsOf = (action: ActivityEvent["action"]) => (Object.keys(ACTIVITY_GROUPS) as ActivityGroup[]).filter((group) => group !== "all" && matches(event(action), ACTIVITY_GROUPS[group]));

describe("the groups", () => {
  it("give every action the console knows a place besides 'all'", () => {
    const homeless = (Object.keys(ACTIVITY_ICONS) as ActivityEvent["action"][]).filter((action) => groupsOf(action).length === 0);
    expect(homeless).toEqual([]);
  });

  it("put an action where a member looks for it", () => {
    expect(groupsOf("customer.refund")).toEqual(["customers", "money"]);
    expect(groupsOf("customer.note")).toEqual(["customers"]);
    expect(groupsOf("order.refund")).toEqual(["money"]);
    expect(groupsOf("page.edit")).toEqual(["pages"]);
    expect(groupsOf("booking.cancel")).toEqual(["bookings"]);
    expect(groupsOf("member.mfa_reset")).toEqual(["team"]);
    expect(groupsOf("team.setup")).toEqual(["team"]);
    expect(groupsOf("team.mfa_on")).toEqual(["system"]);
    expect(groupsOf("ai.disabled")).toEqual(["system"]);
  });

  it("are patterns the database reads the same way: whole names, or a % at the end", () => {
    expect(Object.values(ACTIVITY_GROUPS).flat().filter((pattern) => !/^[a-z]+\.(?:%|[a-z_]+)$/.test(pattern))).toEqual([]);
    // The database takes the first 40.
    expect(Object.values(ACTIVITY_GROUPS).every((patterns) => patterns.length <= 40)).toBe(true);
    expect(matches(event("customer.note"), [])).toBe(true);
    expect(matches(event("customer.note"), ["customer"])).toBe(false);
  });

  it("offer the bookings only with the bookings and to a role that sees them", () => {
    const shown = (role: Role) => groupsFor((permission) => can(role, permission));
    expect(shown("viewer")).toEqual(["all", "customers", "money", "pages", "moderation", "bookings", "team", "system"]);
    expect(shown("editor")).toEqual(["all", "customers", "money", "pages", "moderation", "team", "system"]);
    flags.bookings = false;
    expect(shown("owner")).not.toContain("bookings");
    flags.bookings = true;
  });
});

describe("entries about one customer", () => {
  const mila = { id: "cus_1", username: "mila" };

  it("go by the account where the entry names it, by the username where it does not (the demo)", () => {
    expect(isAbout(event("customer.plan"), mila)).toBe(true);
    expect(isAbout(event("customer.plan", { targetId: null }), mila)).toBe(true);
    expect(isAbout(event("customer.plan", { target: "jonas" }), mila)).toBe(false);
    // Another account that had the name before.
    expect(isAbout(event("customer.plan", { targetId: "cus_2" }), mila)).toBe(false);
    // The same account under its old name.
    expect(isAbout(event("customer.plan", { targetId: "cus_1", target: "mila-old" }), mila)).toBe(true);
  });
});

describe("the search in the browser", () => {
  const finds = (search: string, actors: string[] = [], patch: Partial<ActivityEvent> = {}) => picks(event("order.refund", { target: "100%-Rabatt", ...patch }), { search, actors });

  it("reads signs as signs, in what was changed and in who did it", () => {
    expect([finds("  rabatt "), finds("%"), finds("ELKE@"), finds("")]).toEqual([true, true, true, true]);
    expect([finds("_"), finds("mila"), finds("100_")]).toEqual([false, false, false]);
  });

  it("finds a member by the addresses the name stands for, but only while something is looked for", () => {
    expect(finds("omar", ["elke@example.com"])).toBe(true);
    expect(finds("omar", ["omar@example.com"])).toBe(false);
    expect(finds("", ["omar@example.com"])).toBe(true);
  });

  it("asks every condition at once", () => {
    const query = { kinds: ACTIVITY_GROUPS.money, search: "mila", about: { id: "cus_1", username: "mila" } };
    expect(picks(event("customer.plan"), query)).toBe(true);
    expect(picks(event("customer.note"), query)).toBe(false);
    expect(picks(event("customer.plan", { targetId: "cus_2" }), query)).toBe(false);
  });
});
