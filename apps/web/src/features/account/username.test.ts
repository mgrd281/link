import { describe, expect, it } from "vitest";

import { starterSite } from "./site-builders";
import { addressFromTyped, localUsernameStatus, nameFromUsername, suggestUsername } from "./username";

describe("usernames", () => {
  it("turns an address into a first name, and a name back into an address", () => {
    expect(nameFromUsername("mila-aurel")).toBe("Mila Aurel");
    expect(nameFromUsername("dj-k3")).toBe("Dj K3");
    expect(suggestUsername("Mila Aurel")).toBe("mila-aurel");
  });

  it("starts a page with a readable name, and keeps a neutral address as it is", () => {
    expect(starterSite("mila-aurel", "m@example.com", "de").page.profile.displayName).toBe("Mila Aurel");
    expect(starterSite("page-k3x9q2", "m@example.com", "de").page.profile.displayName).toBe("page-k3x9q2");
  });

  it("makes an address of what someone types for one: a name, a pasted page address, a handle", () => {
    for (const [typed, address] of [
      ["Nora Müller", "nora-muller"],
      ["  Mila-Aurel ", "mila-aurel"],
      ["coach.dana", "coach-dana"],
      ["Søren Kjær", "soren-kjaer"],
      ["Łukasz Weiß", "lukasz-weiss"],
      ["https://linkyo.app/nora", "nora"],
      ["www.linkyo.app/Nora/?src=qr#top", "nora"],
      ["linkyo.app/nora müller", "nora-muller"],
      ["@nora", "nora"],
      ["AC/DC Tribute", "ac-dc-tribute"],
      ["A name that is far longer than thirty letters", "a-name-that-is-far-longer-than"],
      // Still too short or reserved: the caller says so.
      ["Bo", "bo"],
      ["Admin!", "admin"],
    ] as const)
      expect(addressFromTyped(typed), typed).toBe(address);
  });

  it("makes none of other letters, of an e-mail address (it stays private) or of another site's address", () => {
    for (const typed of ["", "   ", "متجر سارة", "!?", "nora@example.com", "Nora <nora@example.com>", "https://instagram.com/nora", "beacons.ai/nora"]) expect(addressFromTyped(typed), typed).toBe("");
  });

  it("checks the address format without the schemas, with the same rules", () => {
    expect(localUsernameStatus("mila-aurel")).toBe("ok");
    expect(localUsernameStatus("-mila")).toBe("invalidUsername");
    expect(localUsernameStatus("ab")).toBe("invalidUsername");
    expect(localUsernameStatus("admin")).toBe("reservedUsername");
  });
});
