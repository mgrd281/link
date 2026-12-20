import { describe, expect, it } from "vitest";

import { normaliseEmail } from "./normalise";

describe("the e-mail key's normal form (ADR 0110 §10)", () => {
  it("lower-cases, trims and drops a +tag", () => {
    expect(normaliseEmail("  Mila.Mustermann+termine@Example.COM ")).toBe("mila.mustermann@example.com");
    expect(normaliseEmail("a+b+c@example.org")).toBe("a@example.org");
  });

  it("removes the dots of a Gmail address and unifies its domain", () => {
    expect(normaliseEmail("Mila.Muster.Mann+x@googlemail.com")).toBe("milamustermann@gmail.com");
    expect(normaliseEmail("m.i.l.a@gmail.com")).toBe("mila@gmail.com");
    // Dots count elsewhere.
    expect(normaliseEmail("m.i.l.a@example.com")).toBe("m.i.l.a@example.com");
  });

  it("keeps a local part that only starts with + and refuses what is no address", () => {
    expect(normaliseEmail("+mila@example.com")).toBe("+mila@example.com");
    for (const value of ["", "mila", "@example.com", "mila@", "mi la@example.com", "a@b@example.com", `${"a".repeat(250)}@x.de`, "...@gmail.com"]) {
      expect(normaliseEmail(value), value).toBeNull();
    }
  });
});
