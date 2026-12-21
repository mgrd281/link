import { readFileSync } from "node:fs";
import path from "node:path";

import { creatorTokens } from "@linkyo/tokens";
import { PAIRING_IDS } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { CREATOR_FACE_FILES, creatorFaceAddresses } from "./creator-font-preload";

/** fonts.ts as text: the source files its `@font-face` rules are made of. */
const FONTS = readFileSync(path.join(import.meta.dirname, "fonts.ts"), "utf8");

const fileOf = (href: string) => href.slice(href.lastIndexOf("/") + 1);

describe("the creator faces the booking flow preloads", () => {
  it("cover every Latin face a pairing sets; Geist needs none (fonts.ts preloads it on every page)", () => {
    for (const id of PAIRING_IDS) {
      if (id === "arabic") continue;
      const { display, body } = creatorTokens.pairings[id];
      for (const face of [display.face, body.face]) if (face !== "geist") expect(CREATOR_FACE_FILES[face], `${id}: ${face}`).toBeDefined();
    }
  });

  it("are the very source files of fonts.ts, so the hint and the @font-face rule fetch one file", () => {
    for (const [face, files] of Object.entries(CREATOR_FACE_FILES)) {
      for (const href of files) {
        const [, inside = ""] = href.split("/node_modules/");
        expect(FONTS, `${face}: ${inside}`).toContain(`"../node_modules/${inside}"`);
      }
    }
  });

  it("give the elegant pairing Playfair and both Lato weights, each once, under next/font's names", () => {
    expect(creatorFaceAddresses({ pairing: creatorTokens.pairings.elegant }).map(fileOf)).toEqual([
      "playfair_display_latin_wght_normal-s.woff2",
      "lato_latin_400_normal-s.woff2",
      "lato_latin_700_normal-s.woff2",
    ]);
    // Inter sets both titles and text: one file. Geist and Geist Mono: only the mono one.
    expect(creatorFaceAddresses({ pairing: creatorTokens.pairings.classic }).map(fileOf)).toEqual(["inter_latin_wght_normal-s.woff2"]);
    expect(creatorFaceAddresses({ pairing: creatorTokens.pairings.tech }).map(fileOf)).toEqual(["GeistMono_Variable-s.woff2"]);
    expect(creatorFaceAddresses({ pairing: creatorTokens.pairings.grotesk })).toEqual([]);
    // An Arabic page's pairing is the Arabic one: its faces are preloaded by the [locale] layout, not here.
    expect(creatorFaceAddresses({ pairing: creatorTokens.pairings.arabic })).toEqual([]);
  });
});
