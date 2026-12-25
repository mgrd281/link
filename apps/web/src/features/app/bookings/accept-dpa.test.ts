import { beforeEach, describe, expect, it, vi } from "vitest";

import { acceptDpa, nameAcceptance } from "./accept-dpa";

/*
 * The acceptance keeps the name and the address of the legal notice (ADR 0110 §3), so the notice typed on the same page
 * is saved before it. What the database then writes is proven in supabase/tests/bookings_ready.test.sql (block 2), both
 * together in e2e/bookings-setup-real-app.spec.ts.
 */

const calls = vi.hoisted((): { log: string[]; saves: boolean } => ({ log: [], saves: true }));
vi.mock("@/features/account/store", () => ({
  accountStore: {
    flush: async () => {
      await Promise.resolve();
      calls.log.push("saved");
      if (!calls.saves) throw new Error("saveFailed");
      return { updatedAt: null };
    },
  },
}));
const client = {
  acceptDpa: (version: string) => {
    calls.log.push(`accepted ${version}`);
    return Promise.resolve();
  },
};

beforeEach(() => {
  calls.log = [];
  calls.saves = true;
});

describe("accepting the contract", () => {
  it("comes after what is typed on the page is saved", async () => {
    await acceptDpa(client, "2026-12-20");
    expect(calls.log).toEqual(["saved", "accepted 2026-12-20"]);
  });

  it("does not happen when that could not be saved", async () => {
    calls.saves = false;
    await expect(acceptDpa(client, "2026-12-20")).rejects.toThrow("saveFailed");
    expect(calls.log).toEqual(["saved"]);
  });
});

describe("a legal notice completed after the contract", () => {
  it("is added to the acceptance of the newest version", async () => {
    await nameAcceptance(client, { accepted: "2026-12-20", newest: "2026-12-20" });
    expect(calls.log).toEqual(["saved", "accepted 2026-12-20"]);
  });

  it("accepts nothing that nobody accepted: no version, or a newer one that is out", async () => {
    for (const dpa of [undefined, { accepted: null, newest: "2026-12-20" }, { accepted: "2026-12-20", newest: "2027-02-01" }]) await nameAcceptance(client, dpa);
    expect(calls.log).toEqual(["saved", "saved", "saved"]);
  });
});
