import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Prepared } from "./store";

/*
 * The door to the team's pages: their store is loaded where they are shown and nowhere else, and a file that did not come
 * is said like a list that could not be read, never like "there are none".
 */
const world = vi.hoisted((): { loads: number; broken: boolean; shown: unknown; listening: Set<() => void>; asked: number; stored: Promise<boolean>; saves: string; dropped: number; hook: { subscribe: (listener: () => void) => () => void; now: () => unknown; start: () => unknown } | null } => ({
  loads: 0,
  broken: false,
  shown: { status: "loading" },
  listening: new Set(),
  asked: 0,
  stored: Promise.resolve(true),
  saves: "saved",
  dropped: 0,
  hook: null,
}));
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useSyncExternalStore: (subscribe: (listener: () => void) => () => void, now: () => unknown, start: () => unknown) => {
    world.hook = { subscribe, now, start };
    return now();
  },
}));

/** A fresh browser: nothing of the console was loaded yet. */
const fresh = async () => {
  vi.resetModules();
  vi.doMock("./store", () => {
    world.loads += 1;
    if (world.broken) throw new Error("the file did not come");
    return {
      current: () => world.shown,
      subscribe: (listener: () => void) => {
        world.listening.add(listener);
        return () => world.listening.delete(listener);
      },
      refreshPrepared: () => Promise.resolve((world.asked += 1)),
      savesOf: () => ({ state: world.saves }),
      storeAll: () => world.stored,
      dropAll: () => void (world.dropped += 1),
    };
  });
  return import("./pages");
};
const hook = () => {
  if (!world.hook) throw new Error("not drawn");
  return world.hook;
};
const team: Prepared = { status: "team", pages: {} };

beforeEach(() => {
  Object.assign(world, { loads: 0, broken: false, shown: { status: "loading" }, asked: 0, stored: Promise.resolve(true), saves: "saved", dropped: 0, hook: null });
  world.listening.clear();
});

describe("the door to the team's pages", () => {
  it("loads and asks nothing for a screen without them", async () => {
    const { teamStore, usePrepared } = await fresh();
    expect(usePrepared(false)).toEqual({ status: "loading" });
    hook().subscribe(() => undefined)();
    await Promise.resolve();
    expect(world.loads).toBe(0);
    expect(teamStore()).toBeNull();
  });

  it("loads the store once for all who show them, and leaves it with the last of them", async () => {
    const { teamStore, usePrepared } = await fresh();
    expect(usePrepared(true)).toEqual({ status: "loading" });
    const told = [vi.fn(), vi.fn()] as const;
    const leave = told.map((listener) => hook().subscribe(listener));
    await vi.waitFor(() => {
      expect(teamStore()).not.toBeNull();
    });
    expect([world.loads, world.listening.size]).toEqual([1, 1]);
    // The answer reaches every screen, and is what the store says now.
    world.shown = team;
    for (const listener of world.listening) listener();
    for (const listener of told) expect(listener).toHaveBeenCalledTimes(2);
    expect(hook().now()).toBe(team);
    leave[0]?.();
    expect(world.listening.size).toBe(1);
    leave[1]?.();
    expect(world.listening.size).toBe(0);
    // Back on a screen with them: at once, without a second load.
    hook().subscribe(told[0]);
    expect([world.loads, world.listening.size]).toEqual([1, 1]);
  });

  it("whoever left before it came listens to nothing", async () => {
    const { teamStore, usePrepared } = await fresh();
    usePrepared(true);
    hook().subscribe(() => undefined)();
    await vi.waitFor(() => {
      expect(teamStore()).not.toBeNull();
    });
    expect(world.listening.size).toBe(0);
  });

  it("says that they could not be read when the file did not come, and the same button tries again", async () => {
    world.broken = true;
    const { refreshPrepared, usePrepared } = await fresh();
    usePrepared(true);
    hook().subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(hook().now()).toEqual({ status: "failed" });
    });
    await expect(refreshPrepared()).resolves.toBeUndefined();
    expect(hook().now()).toEqual({ status: "failed" });
    expect([world.loads > 1, world.asked]).toEqual([true, 0]);
  });

  it("until the store is here, a browser that met no prepared pages the last time shows none", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => "1" } });
    const { usePrepared } = await fresh();
    expect(usePrepared(true)).toEqual({ status: "missing" });
    vi.unstubAllGlobals();
  });

  it("marks a page whose last change waits for somebody's doing, and no page that is just being stored", async () => {
    const { usePrepared, useUnsaved } = await fresh();
    usePrepared(true);
    hook().subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(world.listening.size).toBe(1);
    });
    const marks = ["saved", "saving", "failed", "conflict", "forbidden"].map((state) => {
      world.saves = state;
      return [state, useUnsaved("mira-k7", true)];
    });
    expect(marks).toEqual([["saved", false], ["saving", false], ["failed", true], ["conflict", true], ["forbidden", true]]);
    // A draft of this browser is never unsaved.
    expect(useUnsaved("mira-k7", false)).toBe(false);
  });

  it("a sign-out asks nothing where no page was shown, and waits a moment for what is on its way", async () => {
    const { giveUp, storedInTime, usePrepared } = await fresh();
    expect(await storedInTime()).toBe(true);
    giveUp();
    expect([world.loads, world.dropped]).toEqual([0, 0]);
    usePrepared(true);
    hook().subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(world.listening.size).toBe(1);
    });
    expect(await storedInTime()).toBe(true);
    world.stored = Promise.resolve(false);
    expect(await storedInTime()).toBe(false);
    vi.useFakeTimers();
    world.stored = new Promise(() => undefined);
    const late = storedInTime();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await late).toBe(false);
    vi.useRealTimers();
    giveUp();
    expect(world.dropped).toBe(1);
  });

  it("the server draws nothing but that it is loading", async () => {
    const { usePrepared } = await fresh();
    usePrepared(true);
    expect(hook().start()).toEqual({ status: "loading" });
  });
});
