import { describe, expect, it } from "vitest";

import { isLinkCode, LINK_CODE_MAX } from "../src/rules";
import { blockSchema, pageSchema } from "../src/schema";

const link = { id: "club", type: "link" as const, title: "10% off your first order", url: "https://buchan.store/pages/loyalty-program" };
const avatar = { src: "/a.jpg", alt: "" };
const profile = { username: "elijahbuchan", displayName: "Elijah Buchan", bio: "", avatar, locale: "en" as const };

const code = (value: unknown) => {
  const parsed = blockSchema.safeParse({ ...link, code: value });
  return parsed.success && parsed.data.type === "link" ? { ok: true as const, code: parsed.data.code } : { ok: false as const };
};

/** ADR 0094 (audit item 22): a link can carry a code that visitors copy beside it. */
describe("a link's code", () => {
  it("is optional: every link saved before stays valid and has none", () => {
    const parsed = blockSchema.parse(link);
    expect(parsed.type === "link" ? parsed.code : "not a link").toBeUndefined();
  });

  it("keeps letters, digits, dashes and underscores", () => {
    expect(code("WELCOME10")).toEqual({ ok: true, code: "WELCOME10" });
    expect(code("summer-sale_2026")).toEqual({ ok: true, code: "summer-sale_2026" });
    expect(code("A")).toEqual({ ok: true, code: "A" });
  });

  it("is stored trimmed", () => {
    expect(code("  WELCOME10 ")).toEqual({ ok: true, code: "WELCOME10" });
    expect(code("\tLOU15\n")).toEqual({ ok: true, code: "LOU15" });
  });

  it("holds at most 32 characters", () => {
    expect(LINK_CODE_MAX).toBe(32);
    expect(code("C".repeat(32))).toEqual({ ok: true, code: "C".repeat(32) });
    expect(code("C".repeat(33)).ok).toBe(false);
    // Trimmed first, so the spaces around a full code do not count.
    expect(code(` ${"C".repeat(32)} `)).toEqual({ ok: true, code: "C".repeat(32) });
  });

  it("refuses spaces inside, signs, other scripts and an empty code", () => {
    for (const value of ["WELCOME 10", "10%OFF", "WELCOME10!", "café", "خصم10", "CODE/10", "", "   "]) expect(code(value).ok, value).toBe(false);
  });

  it("refuses anything that is not text", () => {
    for (const value of [10, null, true, ["WELCOME10"]]) expect(code(value).ok).toBe(false);
  });

  it("is checked on every page write, like the rest of the link", () => {
    expect(pageSchema.safeParse({ profile, blocks: [{ ...link, code: "WELCOME10" }] }).success).toBe(true);
    expect(pageSchema.safeParse({ profile, blocks: [{ ...link, code: "WELCOME 10" }] }).success).toBe(false);
  });

  it("has a browser-side check that agrees with the schema", () => {
    for (const value of ["WELCOME10", "summer-sale_2026", "C".repeat(32)]) expect(isLinkCode(value)).toBe(true);
    for (const value of ["", "C".repeat(33), "WELCOME 10", "10%OFF", "خصم10"]) expect(isLinkCode(value)).toBe(false);
  });
});
