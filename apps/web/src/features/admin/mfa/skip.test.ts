import { afterEach, describe, expect, it, vi } from "vitest";

import { askAgain, isSkipped, skipForNow, subscribeSkip } from "./skip";

afterEach(() => {
  askAgain();
});

describe("going on without the second step for now", () => {
  it("counts for the account that chose it, and for no other", () => {
    expect(isSkipped("a")).toBe(false);
    skipForNow("a");
    expect(isSkipped("a")).toBe(true);
    expect(isSkipped("b")).toBe(false);
    // The other account chooses for itself; the first one is asked again.
    skipForNow("b");
    expect(isSkipped("a")).toBe(false);
  });

  it("ends when the database asks for the second step", () => {
    skipForNow("a");
    askAgain();
    expect(isSkipped("a")).toBe(false);
  });

  it("tells the gate, once per change", () => {
    const seen = vi.fn();
    const stop = subscribeSkip(seen);
    skipForNow("a");
    skipForNow("a");
    expect(seen).toHaveBeenCalledTimes(1);
    askAgain();
    askAgain();
    expect(seen).toHaveBeenCalledTimes(2);
    stop();
    skipForNow("a");
    expect(seen).toHaveBeenCalledTimes(2);
  });
});
