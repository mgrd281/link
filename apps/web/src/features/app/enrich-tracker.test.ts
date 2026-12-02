import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ENRICH_WAIT_MS, enrichTracker } from "./enrich-tracker";

/** Whether the promise has settled, after letting pending callbacks run. */
const settled = async (promise: Promise<void>): Promise<boolean> => {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  await vi.advanceTimersByTimeAsync(0);
  return done;
};

describe("enrichTracker", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("waits five seconds at most by default", () => {
    expect(ENRICH_WAIT_MS).toBe(5000);
  });

  it("resolves at once when no fetch is open", async () => {
    expect(await settled(enrichTracker().whenIdle())).toBe(true);
  });

  it("resolves when the open count reaches 0, before the limit", async () => {
    const tracker = enrichTracker();
    tracker.start();
    tracker.start();
    const idle = tracker.whenIdle();
    expect(await settled(idle)).toBe(false);
    tracker.done();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await settled(idle)).toBe(false);
    tracker.done();
    expect(await settled(idle)).toBe(true);
    // Its timer is gone with it.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resolves after 5 s when a fetch is still open", async () => {
    const tracker = enrichTracker();
    tracker.start();
    const idle = tracker.whenIdle();
    await vi.advanceTimersByTimeAsync(ENRICH_WAIT_MS - 1);
    expect(await settled(idle)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await settled(idle)).toBe(true);
    // A fetch that ends later changes nothing.
    tracker.done();
    expect(await settled(tracker.whenIdle())).toBe(true);
  });

  it("takes another limit", async () => {
    const tracker = enrichTracker(200);
    tracker.start();
    const idle = tracker.whenIdle();
    await vi.advanceTimersByTimeAsync(199);
    expect(await settled(idle)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await settled(idle)).toBe(true);
  });

  it("lets every waiter go, each after its own limit or all at once when idle", async () => {
    const tracker = enrichTracker();
    tracker.start();
    const first = tracker.whenIdle();
    await vi.advanceTimersByTimeAsync(3000);
    const second = tracker.whenIdle();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await settled(first)).toBe(true);
    expect(await settled(second)).toBe(false);
    const third = tracker.whenIdle();
    tracker.done();
    expect(await settled(second)).toBe(true);
    expect(await settled(third)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never counts below zero: an extra done() does not hide a fetch that starts later", async () => {
    const tracker = enrichTracker();
    tracker.done();
    tracker.start();
    expect(await settled(tracker.whenIdle())).toBe(false);
    tracker.done();
    expect(await settled(tracker.whenIdle())).toBe(true);
  });
});
