import { afterEach, describe, expect, it, vi } from "vitest";

import { again } from "./again";

describe("again: the button of an error page", () => {
  const reload = vi.fn();
  afterEach(() => {
    vi.unstubAllGlobals();
    reload.mockReset();
  });

  it("reloads after a file that did not load, and draws the screen again after anything else", () => {
    vi.stubGlobal("window", { location: { reload } });
    const retry = vi.fn();
    again(Object.assign(new Error("Failed to load chunk /_next/static/chunks/0a.js"), { name: "ChunkLoadError" }), retry);
    expect([reload.mock.calls.length, retry.mock.calls.length]).toEqual([1, 0]);
    again(new TypeError("broken"), retry);
    expect([reload.mock.calls.length, retry.mock.calls.length]).toEqual([1, 1]);
  });
});
