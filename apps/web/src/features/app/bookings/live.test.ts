import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BookingsClient, BookingsState, Offer } from "./types";

/*
 * The dashboard's bookings store belongs to the signed-in account (review of B6, finding 1): signing out and in again
 * is a soft navigation, so the module outlives it, and the next account must never see the last one's rows.
 */

const accounts = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let id: string | null = "creator-a";
  return {
    listeners,
    set(next: string | null) {
      id = next;
      for (const listener of listeners) listener();
    },
    store: {
      demo: true,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSnapshot: () => (id ? { status: "signedIn" as const, account: { id } } : { status: "signedOut" as const }),
    },
    get id() {
      return id;
    },
  };
});

const reads = vi.hoisted(() => ({ gate: null as Promise<void> | null, fail: new Set<string>() }));

const stateOf = (account: string): BookingsState => ({ counts: { requested: account === "creator-a" ? 2 : 0 }, next: account === "creator-a" ? [{ visitor: "Mia Schulz" }] : [] }) as unknown as BookingsState;

vi.mock("@/features/account/store", () => ({ accountStore: accounts.store }));
vi.mock("./client", () => ({
  loadBookingsClient: vi.fn(() => {
    const account = accounts.id;
    if (!account) return Promise.reject(new Error("signed out"));
    const client = {
      mode: "demo",
      state: async () => {
        if (reads.gate) await reads.gate;
        if (reads.fail.has(account)) throw new Error("offline");
        return stateOf(account);
      },
      offer: () => Promise.resolve({ places: [], services: [{ id: `${account}-service` }] } as unknown as Offer),
      calendar: () => Promise.resolve({ hours: [], overrides: [], busy: [] }),
    };
    return Promise.resolve(client as unknown as BookingsClient);
  }),
}));

const { refreshBookings, watchBookings } = await import("./live");

const visitors = (value: { state: BookingsState | null }) => (value.state?.next ?? []).map((row) => (row as unknown as { visitor: string }).visitor);

beforeEach(() => {
  reads.gate = null;
  reads.fail.clear();
});

describe("the bookings store follows the signed-in account (Home, the editor, the previews)", () => {
  it("hands the next account none of the last one's rows, not even for one change, and reads for the new one", async () => {
    accounts.set("creator-a");
    const seenByA: string[][] = [];
    const stopA = watchBookings("creator-a", "de", (value) => seenByA.push(visitors(value)));
    await refreshBookings();
    expect(seenByA.at(-1)).toEqual(["Mia Schulz"]);

    // A signs out (Einstellungen → Abmelden) and B signs in, in the same tab.
    accounts.set(null);
    expect(seenByA.at(-1)).toEqual([]);
    stopA();
    accounts.set("creator-b");
    const seenByB: { visitors: string[]; requested: number | undefined; account: string | null }[] = [];
    const stopB = watchBookings("creator-b", "de", (value) => seenByB.push({ visitors: visitors(value), requested: value.state?.counts.requested, account: value.account }));
    await refreshBookings();
    expect(seenByB.length).toBeGreaterThan(0);
    for (const value of seenByB) expect(value.visitors).toEqual([]);
    expect(seenByB.at(-1)).toEqual({ visitors: [], requested: 0, account: "creator-b" });
    stopB();
  });

  it("throws away a read that was still running for the last account", async () => {
    accounts.set("creator-a");
    let release: (() => void) | undefined;
    reads.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const seen: (string | null)[] = [];
    const stop = watchBookings("creator-b", "de", (value) => seen.push(value.account));
    const running = refreshBookings();
    // The switch lands while A's state is still on its way.
    accounts.set("creator-b");
    reads.gate = null;
    release?.();
    await running;
    await refreshBookings();
    expect(seen.filter((account) => account !== null)).toEqual(seen.filter((account) => account === "creator-b"));
    expect(seen.at(-1)).toBe("creator-b");
    stop();
  });

  it("keeps nothing of another account when the new account's first read fails", async () => {
    accounts.set("creator-a");
    const seenByA: (string | null)[] = [];
    const stopA = watchBookings("creator-a", "de", (value) => seenByA.push(value.account));
    await refreshBookings();
    expect(seenByA.at(-1)).toBe("creator-a");
    stopA();
    reads.fail.add("creator-b");
    accounts.set("creator-b");
    let last: { state: BookingsState | null; failed: boolean; account: string | null } | null = null;
    const stopB = watchBookings("creator-b", "de", (value) => {
      last = value;
    });
    await refreshBookings();
    expect(last).toMatchObject({ state: null, failed: true, account: "creator-b" });
    stopB();
  });
});
