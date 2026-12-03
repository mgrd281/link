import { describe, expect, it } from "vitest";

import { previewPage } from "@/features/previews/registry";

import { creatorCardImage, kitCardImage, OG_SIZE, ogImageAlt } from "./og-meta";

describe("the link preview card's text alternative (audit item 42)", () => {
  it("names the person and their line in each language, never just 'Linkyo'", () => {
    const alts = (["en", "de", "ar"] as const).map((locale) => {
      const found = previewPage("elijahbuchan", locale);
      if (!found) throw new Error(`no ${locale} page`);
      return ogImageAlt(found.page.profile);
    });
    expect(alts).toEqual(["Elijah Buchan, Founder of BUCHAN · Ghent", "Elijah Buchan, Gründer von BUCHAN · Gent", "Elijah Buchan، مؤسس BUCHAN · غنت"]);
  });

  it("falls back to the bio, then to the name alone, and keeps a long line short", () => {
    expect(ogImageAlt({ displayName: "Mila Aurel", bio: "  Songs   from Hamburg ", locale: "de" })).toBe("Mila Aurel, Songs from Hamburg");
    expect(ogImageAlt({ displayName: " Mila Aurel ", tagline: "", bio: "ignored", locale: "de" })).toBe("Mila Aurel");
    expect(ogImageAlt({ displayName: "Mila Aurel", locale: "en" })).toBe("Mila Aurel");
    const long = ogImageAlt({ displayName: "Mila", tagline: "word ".repeat(60), locale: "en" });
    expect(long.length).toBeLessThanOrEqual("Mila, ".length + 140);
    expect(long.endsWith("…")).toBe(true);
  });

  it("describes the card the route draws: its address, size and type", () => {
    expect(creatorCardImage("/en/p/elijahbuchan/opengraph-image", { displayName: "Elijah Buchan", tagline: "Founder of BUCHAN · Ghent", locale: "en" })).toEqual({
      url: "/en/p/elijahbuchan/opengraph-image",
      ...OG_SIZE,
      type: "image/jpeg",
      alt: "Elijah Buchan, Founder of BUCHAN · Ghent",
    });
  });

  it("names a media kit's card with the kit's own words (ADR 0095)", () => {
    expect(kitCardImage("/u/mila/media-kit/opengraph-image", "Mila Aurel's media kit")).toEqual({
      url: "/u/mila/media-kit/opengraph-image",
      ...OG_SIZE,
      type: "image/jpeg",
      alt: "Mila Aurel's media kit",
    });
  });
});
