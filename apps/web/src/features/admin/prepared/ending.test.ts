import { describe, expect, it } from "vitest";

import { newEnding, withEnding } from "./ending";

/** The rule of the database (`prepared_pages_slug`) and of the sheet. */
const LINK = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

describe("a link nobody guesses", () => {
  it("is the name, a dash and six letters or digits", () => {
    expect(withEnding("mira")).toMatch(/^mira-[a-z0-9]{6}$/);
    expect(withEnding("mira", "k7x2p9")).toBe("mira-k7x2p9");
  });

  it("is another one every time", () => {
    expect(new Set(Array.from({ length: 200 }, newEnding)).size).toBe(200);
  });

  it("stays within the 64 characters a link may have, without two dashes in a row at the cut", () => {
    for (const slug of ["a".repeat(64), "b".repeat(57), `${"c".repeat(56)}-${"d".repeat(7)}`, `${"e".repeat(50)}-------fff`]) {
      const link = withEnding(slug);
      expect(link.length).toBeLessThanOrEqual(64);
      expect(link).toMatch(LINK);
      expect(link).not.toContain("--");
    }
  });

  it("of nothing is nothing: the empty sheet offers no link", () => {
    expect(withEnding("")).toBe("");
  });
});
