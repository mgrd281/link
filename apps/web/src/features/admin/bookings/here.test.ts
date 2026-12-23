import { describe, expect, it, vi } from "vitest";

import { PERMISSIONS, ROLES, can, type Permission } from "../types";
import { bookingsHere } from "./here";

// The rule alone: the hook around it reads the console's session and team, which need a browser.
vi.mock("../session", () => ({ useAdmin: () => ({ can: () => false }) }));

type Seen = Parameters<typeof bookingsHere>[0];
const TEAM: { permissions: readonly Permission[] } = { permissions: ["customers.view", "bookings.view"] };
const seen = (change: Partial<Seen> = {}): Seen => ({ flag: true, allowed: true, real: true, team: TEAM, ...change });

describe("bookingsHere", () => {
  it("is true for a member whose role and database both know the bookings", () => {
    expect(bookingsHere(seen())).toBe(true);
  });

  it("is false without the flag, whatever else is there", () => {
    expect(bookingsHere(seen({ flag: false }))).toBe(false);
    expect(bookingsHere(seen({ flag: false, real: false, team: null }))).toBe(false);
  });

  it("is false for a role that may not see them, also when an owner only previews it", () => {
    // The owner's database permissions stay; the role in view decides.
    expect(bookingsHere(seen({ allowed: false }))).toBe(false);
    expect(ROLES.filter((role) => bookingsHere(seen({ allowed: can(role, "bookings.view") })))).toEqual(["owner", "admin", "viewer"]);
  });

  it("is false on a database that does not have the permission: nothing is asked and nothing shown", () => {
    expect(bookingsHere(seen({ team: { permissions: PERMISSIONS.filter((permission) => !permission.startsWith("bookings.")) } }))).toBe(false);
  });

  it("is false while the team is loading", () => {
    expect(bookingsHere(seen({ team: null }))).toBe(false);
  });

  it("is true in the demo, which has no database to ask", () => {
    expect(bookingsHere(seen({ real: false, team: null }))).toBe(true);
    expect(bookingsHere(seen({ real: false, team: null, allowed: false }))).toBe(false);
  });
});
