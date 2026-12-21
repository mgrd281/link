import { describe, expect, it } from "vitest";

import { nextFontAddress } from "./arabic-font-preload";

describe("nextFontAddress", () => {
  it("turns the bundler's name of a font file into next/font/local's: the stem's dashes as underscores, the hash kept", () => {
    expect(nextFontAddress("/_next/static/media/ibm-plex-sans-arabic-arabic-400-normal.0a8jtlzovcn2x.woff2")).toBe(
      "/_next/static/media/ibm_plex_sans_arabic_arabic_400_normal.0a8jtlzovcn2x.woff2",
    );
  });

  it("keeps a dash or underscore inside the hash and leaves a name without a dot alone", () => {
    expect(nextFontAddress("/_next/static/media/a-b.2vtemngyy8z-u.woff2")).toBe("/_next/static/media/a_b.2vtemngyy8z-u.woff2");
    expect(nextFontAddress("/x/plain")).toBe("/x/plain");
  });
});
