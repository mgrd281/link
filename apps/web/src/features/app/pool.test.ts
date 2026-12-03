import { describe, expect, it } from "vitest";

import { batchProblem, galleryImageKind, ImageError, prepareAll, type PreparedImage } from "./images";
import { inPool, type PoolSettled } from "./pool";

// Many picked pictures are prepared a few at a time (ADR 0096): decoding fifty at once ends the tab on
// a phone. The pool keeps the picked order, never runs more than it may, never rejects, and stops
// starting work once the form that asked for it is gone.

/** A promise the test settles by hand, so tasks can finish in any order. */
function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Lets every settled promise's handlers run (the pool's workers pick up the next item). */
const flush = () => new Promise<void>((done) => setTimeout(done, 0));

describe("inPool", () => {
  it("answers in the items' order when the tasks finish out of order", async () => {
    const delays = [30, 5, 20, 1, 10];
    const results = await inPool(delays, 3, (delay, index) => new Promise<string>((done) => setTimeout(() => done(`item ${String(index)}`), delay)));
    expect(results).toEqual(delays.map((_, index) => ({ status: "fulfilled", value: `item ${String(index)}` })));
  });

  it("never runs more than three at a time", async () => {
    let running = 0;
    let peak = 0;
    const results = await inPool(Array.from({ length: 12 }, (_, index) => index), 3, async (index) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((done) => setTimeout(done, (index * 7) % 5));
      running -= 1;
      return index;
    });
    expect(peak).toBe(3);
    expect(results.map((result) => (result.status === "fulfilled" ? result.value : null))).toEqual(Array.from({ length: 12 }, (_, index) => index));
  });

  it("keeps the others when one fails, and does not reject", async () => {
    const failure = new Error("upload");
    const results = await inPool(["a", "b", "c", "d"], 3, (item) => (item === "b" ? Promise.reject(failure) : Promise.resolve(item.toUpperCase())));
    expect(results).toEqual([
      { status: "fulfilled", value: "A" },
      { status: "rejected", reason: failure },
      { status: "fulfilled", value: "C" },
      { status: "fulfilled", value: "D" },
    ]);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  });

  it("counts a task that throws before it returns a promise as that item's failure", async () => {
    const results = await inPool([1, 2], 2, (item) => {
      if (item === 1) throw new Error("sync");
      return Promise.resolve(item);
    });
    expect(results.map((result) => result.status)).toEqual(["rejected", "fulfilled"]);
  });

  it("tells onSettled about every item once, as it settles", async () => {
    const heard: [PoolSettled<number>["status"], number][] = [];
    const gates = [later<number>(), later<number>(), later<number>(), later<number>()];
    const run = inPool([0, 1, 2, 3], 2, (item) => gates[item]!.promise, { onSettled: (settled, index) => heard.push([settled.status, index]) });
    gates[1]!.resolve(1);
    await flush();
    gates[0]!.reject(new Error("decode"));
    await flush();
    gates[3]!.resolve(3);
    gates[2]!.resolve(2);
    await run;
    expect(heard).toEqual([
      ["fulfilled", 1],
      ["rejected", 0],
      ["fulfilled", 3],
      ["fulfilled", 2],
    ]);
    expect(new Set(heard.map(([, index]) => index)).size).toBe(4);
  });

  it("starts no further task once aborted: the running ones finish, the rest are skipped", async () => {
    const controller = new AbortController();
    const gates = Array.from({ length: 8 }, () => later<number>());
    const started: number[] = [];
    let settled = 0;
    let startedAtAbort = -1;
    const run = inPool(
      gates.map((_, index) => index),
      3,
      (item) => {
        started.push(item);
        return gates[item]!.promise;
      },
      {
        signal: controller.signal,
        onSettled: () => {
          settled += 1;
          if (settled === 2) {
            controller.abort();
            startedAtAbort = started.length;
          }
        },
      },
    );
    expect(started).toEqual([0, 1, 2]);
    gates[0]!.resolve(0);
    await flush();
    // The first settled: its worker took the next item.
    expect(started).toEqual([0, 1, 2, 3]);
    gates[1]!.resolve(1);
    await flush();
    // Aborted after the second: whatever is still running finishes, and nothing new starts.
    gates[2]!.resolve(2);
    gates[3]!.reject(new Error("late"));
    const results = await run;
    expect(started).toHaveLength(startedAtAbort);
    expect(started).toEqual([0, 1, 2, 3]);
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "rejected", "skipped", "skipped", "skipped", "skipped"]);
  });

  it("starts nothing when the signal is already aborted, and answers an empty list at once", async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    const results = await inPool([1, 2, 3], 3, (item) => {
      calls += 1;
      return Promise.resolve(item);
    }, { signal: controller.signal });
    expect(calls).toBe(0);
    expect(results).toEqual([{ status: "skipped" }, { status: "skipped" }, { status: "skipped" }]);
    expect(await inPool([], 3, () => Promise.resolve(1))).toEqual([]);
  });

  it("runs one at a time when asked for none", async () => {
    let running = 0;
    let peak = 0;
    await inPool([1, 2, 3], 0, async () => {
      running += 1;
      peak = Math.max(peak, running);
      await flush();
      running -= 1;
    });
    expect(peak).toBe(1);
  });
});

describe("prepareAll", () => {
  const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });
  const prepared = (name: string): PreparedImage => ({ src: `https://media.example/${name}.jpg`, tone: "dark", width: 1080, height: 720 });

  /** A prepare whose pictures the test finishes by hand, in any order. */
  function handPrepare(count: number) {
    const gates = Array.from({ length: count }, () => later<PreparedImage>());
    const calls: { name: string; kind: string; owner: string | null | undefined }[] = [];
    const prepare = (picked: File, kind: string, owner?: string | null) => {
      calls.push({ name: picked.name, kind, owner });
      return gates[calls.length - 1]!.promise;
    };
    return { gates, calls, prepare };
  }

  it("hands each picture over in picked order, once every earlier one has settled", async () => {
    const files = ["a", "b", "c", "d", "e"].map(file);
    const { gates, calls, prepare } = handPrepare(files.length);
    const handed: [string, number][] = [];
    const progress: number[] = [];
    const run = prepareAll(files, galleryImageKind(true), "owner-1", {
      prepare,
      onImage: (image, index) => handed.push([image.src, index]),
      onProgress: (settled, total) => progress.push(settled * 10 + total),
    });
    expect(calls.map((call) => call.name)).toEqual(["a", "b", "c"]);
    expect(calls[0]).toEqual({ name: "a", kind: "photo", owner: "owner-1" });
    // c and b are ready, a is not: nothing is handed over yet.
    gates[2]!.resolve(prepared("c"));
    gates[1]!.resolve(prepared("b"));
    await flush();
    expect(handed).toEqual([]);
    // a settles: a, b and c follow in picked order.
    gates[0]!.resolve(prepared("a"));
    await flush();
    expect(handed.map(([, index]) => index)).toEqual([0, 1, 2]);
    // e before d: e waits for d.
    gates[4]!.resolve(prepared("e"));
    await flush();
    expect(handed).toHaveLength(3);
    gates[3]!.resolve(prepared("d"));
    const result = await run;
    expect(handed).toEqual(["a", "b", "c", "d", "e"].map((name, index) => [prepared(name).src, index]));
    expect(progress).toEqual([15, 25, 35, 45, 55]);
    expect(result).toEqual({ images: ["a", "b", "c", "d", "e"].map(prepared), failed: 0, aborted: false, reason: null });
  });

  it("counts failures, keeps the rest and names the first failure's reason, without rejecting", async () => {
    const files = ["a", "b", "c", "d"].map(file);
    const { gates, prepare } = handPrepare(files.length);
    const handed: number[] = [];
    const run = prepareAll(files, galleryImageKind(false), null, { prepare, onImage: (_, index) => handed.push(index) });
    // d fails first in time, but b comes first in picked order: b's reason is the one named.
    gates[0]!.resolve(prepared("a"));
    await flush();
    gates[2]!.reject(new ImageError("upload"));
    gates[1]!.reject(new ImageError("type"));
    await flush();
    gates[3]!.resolve(prepared("d"));
    const result = await run;
    expect(handed).toEqual([0, 3]);
    expect(result).toEqual({ images: [prepared("a"), prepared("d")], failed: 2, aborted: false, reason: "type" });
  });

  it("names an unexpected failure as a picture that could not be read", async () => {
    const result = await prepareAll([file("a"), file("b")], "photo", undefined, {
      prepare: (picked) => (picked.name === "a" ? Promise.reject(new Error("canvas")) : Promise.resolve(prepared("b"))),
    });
    expect(result).toEqual({ images: [prepared("b")], failed: 1, aborted: false, reason: "decode" });
  });

  it("stops when aborted: no further picture starts and nothing more is handed over", async () => {
    const files = ["a", "b", "c", "d", "e", "f"].map(file);
    const { gates, calls, prepare } = handPrepare(files.length);
    const controller = new AbortController();
    const handed: number[] = [];
    const run = prepareAll(files, "thumb", null, { prepare, signal: controller.signal, onImage: (_, index) => handed.push(index) });
    gates[0]!.resolve(prepared("a"));
    await flush();
    expect(handed).toEqual([0]);
    expect(calls).toHaveLength(4);
    controller.abort();
    gates[1]!.resolve(prepared("b"));
    gates[2]!.resolve(prepared("c"));
    gates[3]!.resolve(prepared("d"));
    const result = await run;
    // The three in flight finished and are listed; none was handed to the closed form.
    expect(calls).toHaveLength(4);
    expect(handed).toEqual([0]);
    expect(result).toEqual({ images: ["a", "b", "c", "d"].map(prepared), failed: 0, aborted: true, reason: null });
  });

  it("prepares at most three at a time by default", async () => {
    let running = 0;
    let peak = 0;
    const result = await prepareAll(Array.from({ length: 10 }, (_, index) => file(`p${String(index)}`)), "photo", null, {
      prepare: async (picked) => {
        running += 1;
        peak = Math.max(peak, running);
        await flush();
        running -= 1;
        return prepared(picked.name);
      },
    });
    expect(peak).toBe(3);
    expect(result.images.map((image) => image.src)).toEqual(Array.from({ length: 10 }, (_, index) => prepared(`p${String(index)}`).src));
  });
});

describe("galleryImageKind", () => {
  it("keeps 1080 px photos for real accounts and 480 px in the demo", () => {
    expect(galleryImageKind(true)).toBe("photo");
    expect(galleryImageKind(false)).toBe("thumb");
  });
});

describe("batchProblem", () => {
  const image: PreparedImage = { src: "https://media.example/p0.jpg", tone: "dark", width: 1080, height: 720 };

  it("says nothing when every picture made it", () => {
    expect(batchProblem({ images: [image, image], failed: 0, reason: null })).toBeNull();
  });

  it("counts the failed pictures while others made it (they are kept)", () => {
    expect(batchProblem({ images: [image], failed: 2, reason: "type" })).toEqual({ failed: 2 });
  });

  it("names why the first one failed when none made it, as for a single picture", () => {
    expect(batchProblem({ images: [], failed: 3, reason: "size" })).toEqual({ reason: "size" });
    expect(batchProblem({ images: [], failed: 1, reason: null })).toEqual({ reason: "decode" });
  });
});
