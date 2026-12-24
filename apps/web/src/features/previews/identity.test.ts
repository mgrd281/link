import type { Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { withIdentity } from "./identity";

const page = (locale: "de" | "en" | "ar"): Page => ({
  profile: { username: "old-name", displayName: "Mira", bio: "", avatar: { src: "none:", alt: "" }, verified: true, locale },
  blocks: [{ id: "a", type: "link", title: "Werkstatt", url: "https://example.com/w", visible: true, highlight: false }],
});

describe("withIdentity", () => {
  it("writes the address and the badge into every language, over what the document says", () => {
    const out = withIdentity({ de: page("de"), en: page("en"), ar: page("ar") }, { username: "mira", verified: false });
    for (const locale of ["de", "en", "ar"] as const) {
      expect(out[locale]?.profile).toMatchObject({ username: "mira", verified: false, displayName: "Mira", locale });
      expect(out[locale]?.blocks).toEqual(page(locale).blocks);
    }
  });

  it("changes nothing else, leaves the input alone and adds no language", () => {
    const input = { de: page("de") };
    const out = withIdentity(input, { username: "mira", verified: true });
    expect(Object.keys(out)).toEqual(["de"]);
    expect(input.de.profile.username).toBe("old-name");
  });
});
