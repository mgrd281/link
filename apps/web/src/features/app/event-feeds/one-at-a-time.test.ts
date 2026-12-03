import { describe, expect, it } from "vitest";

import { oneAtATime } from "./one-at-a-time";

/** The panel's and the search's guard against a second request while one is running (ADR 0104, Quota). */

function deferred(): { promise: Promise<void>; resolve: () => void; reject: (error: Error) => void } {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("oneAtATime", () => {
  it("ignores a call while the last task runs, and runs the next one once it has settled", async () => {
    const single = oneAtATime();
    const gate = deferred();
    let runs = 0;
    const first = single(async () => {
      runs += 1;
      await gate.promise;
    });
    // A second tap, or Enter on the busy button: ignored, and settled at once.
    await single(() => {
      runs += 1;
      return Promise.resolve();
    });
    expect(runs).toBe(1);
    gate.resolve();
    await first;
    await single(() => {
      runs += 1;
      return Promise.resolve();
    });
    expect(runs).toBe(2);
  });

  it("lets the next call run after a task that failed, and passes the failure on", async () => {
    const single = oneAtATime();
    const gate = deferred();
    const failing = single(() => gate.promise);
    gate.reject(new Error("offline"));
    await expect(failing).rejects.toThrow("offline");
    let ran = false;
    await single(() => {
      ran = true;
      return Promise.resolve();
    });
    expect(ran).toBe(true);
  });

  it("keeps each guard to itself: two guards run side by side", async () => {
    const panel = oneAtATime();
    const search = oneAtATime();
    const gate = deferred();
    let runs = 0;
    const one = panel(async () => {
      runs += 1;
      await gate.promise;
    });
    const two = search(async () => {
      runs += 1;
      await gate.promise;
    });
    expect(runs).toBe(2);
    gate.resolve();
    await Promise.all([one, two]);
  });
});
