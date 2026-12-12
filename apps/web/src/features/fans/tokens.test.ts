import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { fanTokens, isFanToken, tokenHash, unsubscribeToken } from "./tokens";

describe("the fan list's link tokens (ADR 0122)", () => {
  it("makes a random confirmation token of 32 bytes (43 base64url characters) and stores only hashes", () => {
    const tokens = fanTokens();
    expect(isFanToken(tokens.confirm)).toBe(true);
    expect(isFanToken(tokens.unsubscribe)).toBe(true);
    expect(tokens.confirmHash).toBe(createHash("sha256").update(tokens.confirm).digest("hex"));
    expect(tokens.unsubscribeHash).toBe(tokenHash(tokens.unsubscribe));
    for (const hash of [tokens.confirmHash, tokens.unsubscribeHash]) expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(fanTokens().confirm).not.toBe(tokens.confirm);
  });

  it("derives the unsubscribe token from the confirmation token one way, never the other", () => {
    const fixed = fanTokens(() => Buffer.alloc(32, 7));
    expect(fixed.confirm).toBe(Buffer.alloc(32, 7).toString("base64url"));
    expect(fixed.unsubscribe).toBe(unsubscribeToken(fixed.confirm));
    expect(fixed.unsubscribe).not.toBe(fixed.confirm);
    // Both links of one sign-up differ, and their hashes too.
    expect(fixed.unsubscribeHash).not.toBe(fixed.confirmHash);
    // The same confirmation token always gives the same unsubscribe link (the confirmed page shows it).
    expect(unsubscribeToken(fixed.confirm)).toBe(fanTokens(() => Buffer.alloc(32, 7)).unsubscribe);
  });

  it("accepts only a token's shape", () => {
    expect(isFanToken("a".repeat(43))).toBe(true);
    expect(isFanToken("A-_9".repeat(10) + "abc")).toBe(true);
    for (const value of ["", "a".repeat(42), "a".repeat(44), `${"a".repeat(42)}=`, `${"a".repeat(42)}/`, `${"a".repeat(42)}+`, null, 7, undefined]) {
      expect(isFanToken(value), String(value)).toBe(false);
    }
  });
});
