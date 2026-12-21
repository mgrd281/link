import { describe, expect, it } from "vitest";

import { PAGE_PLAN_JSON_SCHEMA } from "../src/ai-plan";
import { blockSchema } from "../src/schema";

const text = { id: "note", type: "text", visible: true, highlight: false, text: "Alle Preise sind Endpreise." } as const;

/** A text block may be small print: a caption, a note under prices, a map's credit. */
describe("a text block's size", () => {
  it("is optional: every text block saved before stays valid and has none", () => {
    const parsed = blockSchema.safeParse(text);
    expect(parsed.success).toBe(true);
    expect(parsed.data && "size" in parsed.data).toBe(false);
  });

  it("is small or nothing", () => {
    expect(blockSchema.safeParse({ ...text, size: "small" }).data).toEqual({ ...text, size: "small" });
    for (const size of ["large", "body", "", 12]) expect(blockSchema.safeParse({ ...text, size }).success, String(size)).toBe(false);
  });

  it("is not part of the plan the AI answers", () => {
    expect(JSON.stringify(PAGE_PLAN_JSON_SCHEMA)).not.toMatch(/"size"/u);
  });
});
