import { afterEach, describe, expect, it, vi } from "vitest";

import { hasSessionCookie } from "./session-cookie";

describe("the session cookie of real accounts", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("knows the library's names: whole, in parts, first or later in the list", () => {
    for (const cookie of ["sb-abcd-auth-token=base64-x", "sb-abcd-auth-token.0=base64-x; sb-abcd-auth-token.1=y", "theme=dark; sb-127-auth-token=x", "theme=dark;sb-my-project-auth-token.12=x"]) {
      expect(hasSessionCookie(cookie), cookie).toBe(true);
    }
  });

  it("takes nothing else for one", () => {
    for (const cookie of ["", "theme=dark", "sb-abcd-auth-token-code-verifier=x", "xsb-abcd-auth-token=x", "note=sb-abcd-auth-token", "sb-abcd-auth-token", "sb--auth-tokens=x"]) {
      expect(hasSessionCookie(cookie), cookie).toBe(false);
    }
  });

  it("reads the page's own cookies, and a page that may not has none", () => {
    vi.stubGlobal("document", { cookie: "sb-abcd-auth-token=x" });
    expect(hasSessionCookie()).toBe(true);
    vi.stubGlobal("document", {
      get cookie(): string {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    expect(hasSessionCookie()).toBe(false);
  });
});
