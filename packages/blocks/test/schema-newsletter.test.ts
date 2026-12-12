import { describe, expect, it } from "vitest";

import { blockSchema } from "../src/schema";

const news = { id: "news", type: "newsletter" as const, title: "Neuigkeiten" };

/** ADR 0122: the sign-up block carries a title, a short promise and its button's own words. */
describe("a sign-up block", () => {
  it("is valid with a title alone: every block saved before stays valid", () => {
    const parsed = blockSchema.parse(news);
    expect(parsed.type === "newsletter" ? [parsed.description, parsed.button] : "not a sign-up").toEqual([undefined, undefined]);
  });

  it("keeps a promise of up to 200 characters and button words of up to 30", () => {
    const parsed = blockSchema.parse({ ...news, description: "Neue Songs zuerst, einmal im Monat.", button: "Dabei sein" });
    expect(parsed.type === "newsletter" ? [parsed.description, parsed.button] : []).toEqual(["Neue Songs zuerst, einmal im Monat.", "Dabei sein"]);
    expect(blockSchema.safeParse({ ...news, description: "x".repeat(200), button: "y".repeat(30) }).success).toBe(true);
    expect(blockSchema.safeParse({ ...news, description: "x".repeat(201) }).success).toBe(false);
    expect(blockSchema.safeParse({ ...news, button: "y".repeat(31) }).success).toBe(false);
    expect(blockSchema.safeParse({ ...news, button: 42 }).success).toBe(false);
  });
});
