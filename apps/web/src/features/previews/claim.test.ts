import type { Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { emailHash, findPrepared, forClaim } from "./claim";

const invited = "Nezaralsweid4@gmail.com ";

describe("prepared pages", () => {
  it("hashes emails the same way however they are typed", () => {
    expect(emailHash(invited)).toBe(emailHash("nezaralsweid4@gmail.com"));
  });

  it("gives the invited email its page, without the preview's example states", () => {
    const result = findPrepared({ email: invited, username: "anything", locale: "ar" });
    expect(result.kind).toBe("match");
    if (result.kind !== "match") return;
    expect(result.username).toBe("nizarals9");
    expect(result.page.profile.locale).toBe("ar");
    expect(result.page.profile.username).toBe("nizarals9");
    expect(result.page.profile.verified).toBe(false);
    for (const block of result.page.blocks) {
      if (block.type === "live") {
        expect(block.isLive).toBe(false);
        expect(block.startsAt).toBeUndefined();
      }
    }
  });

  it("hands a prepared media kit over with every value, switched off (ADR 0095)", () => {
    const page: Page = {
      profile: {
        username: "mila",
        displayName: "Mila",
        bio: "",
        avatar: { src: "none:", alt: "" },
        verified: true,
        locale: "en",
        mediaKit: { on: true, reachAsOf: "2026-11-29", reach: [{ id: "ig", platform: "instagram", handle: "@mila", metric: "followers", value: 68_000 }], footerLink: false },
      },
      blocks: [],
    };
    const claimed = forClaim(page);
    expect(claimed.profile.mediaKit).toEqual({ reachAsOf: "2026-11-29", reach: [{ id: "ig", platform: "instagram", handle: "@mila", metric: "followers", value: 68_000 }], footerLink: false });
    expect(claimed.profile.mediaKit).not.toHaveProperty("on");
    // The prepared page itself is left as it was; a page without a kit gets none.
    expect(page.profile.mediaKit?.on).toBe(true);
    const { mediaKit: _kit, ...bare } = page.profile;
    expect(forClaim({ ...page, profile: bare }).profile).not.toHaveProperty("mediaKit");
  });

  it("refuses an invite link with another email and keeps the address for its creator", () => {
    expect(findPrepared({ email: "someone@example.com", username: "x", invite: "nizar", locale: "de" }).kind).toBe("mismatch");
    expect(findPrepared({ email: "someone@example.com", username: "NizarAls9", locale: "de" }).kind).toBe("reserved");
    expect(findPrepared({ email: "someone@example.com", username: "someone", locale: "de" }).kind).toBe("none");
  });
});
