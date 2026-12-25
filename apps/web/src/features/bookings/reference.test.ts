import { describe, expect, it } from "vitest";

import { mayNameReference, normaliseReference } from "./reference";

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

describe("mayNameReference", () => {
  it("finds a number however it is typed, and none where nothing can be one", () => {
    for (const text of ["LY-7K3M9Q", "ly7k3m9q", "Buchung Ly 7K3 M9Q bitte", "L Y? nein: LY–7-K-3-M-9-Q", "رقم LY-٧K٣M٩Q"]) expect(mayNameReference(text), text).toBe(true);
    for (const text of ["", "LY-7K3M9", "Beratung am Dienstag", "die Massage am 5. Januar", "LY"]) expect(mayNameReference(text), text).toBe(false);
  });
});
