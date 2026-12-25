import { createElement } from "react";
import { preload } from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { nextFontAddress, preloadArabicFace, preloadLinkyoFace } from "./arabic-font-preload";

describe("nextFontAddress", () => {
  it("turns the bundler's name of a font file into next/font/local's: the stem's dashes as underscores, the hash kept", () => {
    expect(nextFontAddress("/_next/static/media/ibm-plex-sans-arabic-arabic-400-normal.0a8jtlzovcn2x.woff2")).toBe(
      "/_next/static/media/ibm_plex_sans_arabic_arabic_400_normal.0a8jtlzovcn2x.woff2",
    );
  });

  it("marks a face with next/font's metric fallback `-s` after its stem (the creator faces, review of B4 and B6)", () => {
    expect(nextFontAddress("/_next/static/media/lato-latin-400-normal.06xm0acgp3nvl.woff2", { metricFallback: true })).toBe(
      "/_next/static/media/lato_latin_400_normal-s.06xm0acgp3nvl.woff2",
    );
  });

  it("keeps a dash or underscore inside the hash and leaves a name without a dot alone", () => {
    expect(nextFontAddress("/_next/static/media/a-b.2vtemngyy8z-u.woff2")).toBe("/_next/static/media/a_b.2vtemngyy8z-u.woff2");
    expect(nextFontAddress("/x/plain")).toBe("/x/plain");
  });
});

describe("the hints of an Arabic page", () => {
  /** The hinted weights of Plex with their priority, and Geist's: the head of a page that asks for `first` and then for them. */
  const hints = (first: () => void = () => undefined) => {
    const Head = () => {
      preloadLinkyoFace();
      first();
      preloadArabicFace();
      return null;
    };
    const html = renderToStaticMarkup(createElement("html", null, createElement("head"), createElement("body", null, createElement(Head))));
    return [...html.matchAll(/<link rel="preload"[^>]*>/g)].map(([link]) => `${/(Geist|_(\d00)_normal)/.exec(link)?.[2] ?? "Geist"} ${/fetchpriority="(\w+)"/i.exec(link)?.[1] ?? "-"}`);
  };

  // React writes a typeface's hint before the style sheets, and a slow line brings the files in that order: 178 KB of Plex
  // held back the sheets, and with them the first paint, by 0.5 to 0.8 s.
  it("asks for Plex after the style sheets, for Linkyo's own face beside them", () => {
    expect(hints()).toEqual(["Geist -", "400 low", "500 low", "600 low", "700 low"]);
  });

  it("leaves a weight the page has asked for itself (its name's) where the page put it", () => {
    const name = nextFontAddress(new URL("../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-700-normal.woff2", import.meta.url).href);
    expect(hints(() => preload(name, { as: "font", type: "font/woff2", crossOrigin: "anonymous" }))).toEqual(["Geist -", "700 -", "400 low", "500 low", "600 low"]);
  });
});
