import { describe, expect, it } from "vitest";

import { backPath, isBlockId, isFanLocale, isPageHandle, isSignUpState, SIGN_UP_STATES } from "./states";

describe("the fan list's shapes (ADR 0122)", () => {
  it("leads back only to a creator page or an example on this site", () => {
    for (const path of ["/mila", "/mila-2", "/de/p/journalist", "/ar/p/nizar", "/en/p/a"]) expect(backPath(path), path).toBe(path);
    for (const path of [
      "",
      "/",
      "mila",
      "//evil.example",
      "/\\evil.example",
      "https://evil.example/mila",
      "javascript:alert(1)",
      "/mila/../admin",
      "/fr/p/mila",
      "/de/p/",
      "/Mila",
      "/mila?x=1",
      "/mila#top",
      "/-mila",
      null,
      42,
    ]) {
      expect(backPath(path), String(path)).toBeNull();
    }
  });

  it("knows the page addresses, block ids, languages and answers it may meet", () => {
    expect(isPageHandle("mila")).toBe(true);
    expect(isPageHandle("mila-2")).toBe(true);
    for (const handle of ["", "Mila", "-mila", "mila-", "mi la", "a".repeat(65)]) expect(isPageHandle(handle), handle).toBe(false);
    expect(isBlockId("news_1-A")).toBe(true);
    for (const id of ["", "a b", "a/b", "x".repeat(65)]) expect(isBlockId(id), id).toBe(false);
    expect(["de", "en", "ar"].every(isFanLocale)).toBe(true);
    expect(isFanLocale("fr")).toBe(false);
    expect(SIGN_UP_STATES.every(isSignUpState)).toBe(true);
    expect(isSignUpState("mail")).toBe(false);
  });
});
