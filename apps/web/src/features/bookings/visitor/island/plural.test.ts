import { describe, expect, it } from "vitest";

import { pluralOf } from "./plural";

describe("pluralOf", () => {
  it("picks the language's category and writes Latin digits", () => {
    const de = { one: "{day}, # freie Zeit", other: "{day}, # freie Zeiten" };
    expect(pluralOf(de, "de", 1)).toBe("{day}, 1 freie Zeit");
    expect(pluralOf(de, "de", 6)).toBe("{day}, 6 freie Zeiten");
    const ar = { zero: "لا أوقات", one: "وقت واحد", two: "وقتان", few: "# أوقات", many: "# وقتًا", other: "# وقت" };
    expect(pluralOf(ar, "ar", 2)).toBe("وقتان");
    expect(pluralOf(ar, "ar", 3)).toBe("3 أوقات");
    expect(pluralOf(ar, "ar", 11)).toBe("11 وقتًا");
  });
});
