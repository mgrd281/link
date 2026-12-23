import { describe, expect, it } from "vitest";

import { normaliseReference } from "./reference";

describe("a typed reference", () => {
  it.each([
    ["LY-4K7QX2", "LY-4K7QX2"],
    [" ly 4k7qx2 ", "LY-4K7QX2"],
    ["ly4k7qx2", "LY-4K7QX2"],
    ["LY-OIL234", "LY-011234"],
  ])("%j is %s", (typed, spelled) => {
    expect(normaliseReference(typed)).toBe(spelled);
    expect(normaliseReference(spelled)).toBe(spelled);
  });

  it.each(["", "4K7QX2", "LY-4K7QX", "LY-4K7QX22", "LY-4K7QXU", "LY-../..", "jonas@example.net", null, 7])("%j is none", (typed) => {
    expect(normaliseReference(typed)).toBeNull();
  });
});
