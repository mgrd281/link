import { afterEach, describe, expect, it, vi } from "vitest";

import { PERMISSIONS, ROLES, type Permission, type Role } from "./types";

/*
 * What a person gains and loses with another role: the words of the question before a role changes. It names only what
 * the roles' table names, so without the bookings flag nothing of bookings (ADR 0110 §16).
 */
async function load(bookings: boolean) {
  vi.resetModules();
  vi.doMock("@/lib/flags", () => ({ bookingsEnabled: bookings }));
  return import("./role-change");
}
afterEach(() => {
  vi.doUnmock("@/lib/flags");
});

const sorted = (permissions: readonly Permission[]) => [...permissions].sort();

describe("roleChange", () => {
  it("from editing to reading: sees customers, revenue and sign-ins, and no longer makes pages", async () => {
    const { roleChange } = await load(false);
    expect(roleChange("editor", "viewer")).toEqual({ gains: ["customers.view", "billing.view", "security.view"], loses: ["pages.create", "pages.edit"] });
  });

  it("names bookings only where Linkyo has them", async () => {
    const { roleChange, SHOWN_PERMISSIONS } = await load(true);
    expect(roleChange("editor", "viewer").gains).toEqual(["customers.view", "billing.view", "security.view", "bookings.view"]);
    expect(SHOWN_PERMISSIONS).toEqual(PERMISSIONS);
    const without = (await load(false)).SHOWN_PERMISSIONS;
    expect(without).toEqual(PERMISSIONS.filter((permission) => !permission.startsWith("bookings.")));
  });

  it("an owner may do more than an admin and nothing less", async () => {
    const { roleChange } = await load(false);
    const { gains, loses } = roleChange("admin", "owner");
    expect(sorted(gains)).toEqual(["customers.delete", "team.manage"]);
    expect(loses).toEqual([]);
  });

  it("the way back takes what the way there gave, and the same role changes nothing", async () => {
    const { roleChange } = await load(true);
    const pairs = ROLES.flatMap((from) => ROLES.map((to): [Role, Role] => [from, to]));
    for (const [from, to] of pairs) {
      expect(roleChange(to, from), `${from} and ${to}`).toEqual({ gains: roleChange(from, to).loses, loses: roleChange(from, to).gains });
      if (from === to) expect(roleChange(from, to)).toEqual({ gains: [], loses: [] });
    }
  });
});
