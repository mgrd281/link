import { readFileSync } from "node:fs";
import path from "node:path";

import { creatorTokens } from "@linkyo/tokens";
import { PAIRING_IDS } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { CREATOR_FACE_FILES, creatorFaceAddresses } from "./creator-font-preload";

/** fonts.ts as text: the source files its `@font-face` rules are made of. */
const FONTS = readFileSync(path.join(import.meta.dirname, "fonts.ts"), "utf8");

const fileOf = (href: string) => href.slice(href.lastIndexOf("/") + 1);

describe("the creator faces a creator page and the booking flow preload", () => {
  it("cover every Latin face a pairing sets, Geist too (fonts.ts preloads none, D4)", () => {
    for (const id of PAIRING_IDS) {
      if (id === "arabic") continue;
      const { display, body } = creatorTokens.pairings[id];
      for (const face of [display.face, body.face]) expect(CREATOR_FACE_FILES[face], `${id}: ${face}`).toBeDefined();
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
    // Inter sets both titles and text: one file.
    expect(creatorFaceAddresses({ pairing: creatorTokens.pairings.classic }).map(fileOf)).toEqual(["inter_latin_wght_normal-s.woff2"]);
    // Geist is a pairing's face like any other: nothing else hints it on a creator page (D4).
    expect(creatorFaceAddresses({ pairing: creatorTokens.pairings.tech }).map(fileOf)).toEqual(["Geist_Variable-s.woff2", "GeistMono_Variable-s.woff2"]);
    expect(creatorFaceAddresses({ pairing: creatorTokens.pairings.grotesk }).map(fileOf)).toEqual(["Geist_Variable-s.woff2"]);
    // An Arabic page's pairing is the Arabic one: its faces are preloaded by the [locale] layout, not here.
    expect(creatorFaceAddresses({ pairing: creatorTokens.pairings.arabic })).toEqual([]);
  });

  it("with only the display face: what a creator page's first view is set in, the name", () => {
    const display = (id: keyof typeof creatorTokens.pairings) => creatorFaceAddresses({ pairing: creatorTokens.pairings[id] }, { only: "display" }).map(fileOf);
    expect(display("elegant")).toEqual(["playfair_display_latin_wght_normal-s.woff2"]);
    expect(display("tech")).toEqual(["Geist_Variable-s.woff2"]);
    expect(display("stage")).toEqual(["anton_latin_400_normal-s.woff2"]);
    expect(display("arabic")).toEqual([]);
  });

  it("each of a creator's three pages hints its theme's display face and nothing else (their shared layout knows no theme)", () => {
    const pages = path.join(import.meta.dirname, "app/u/[username]");
    for (const file of ["page.tsx", "[project]/page.tsx", "media-kit/page.tsx"]) {
      const source = readFileSync(path.join(pages, file), "utf8");
      const calls = [...source.matchAll(/preload\w+\(/g)].map((match) => source.slice(match.index, source.indexOf(";", match.index)));
      // The first stands in the answer "not found", which is Linkyo's own page (below).
      expect(calls, file).toEqual(["preloadLinkyoFace()", 'preloadCreatorFaces(theme, { only: "display" })']);
      // Before a paused page returns: its name is set in the display face too.
      const paused = source.indexOf("if (found.paused)");
      if (paused > 0) expect(source.indexOf(calls[1] ?? "?"), file).toBeLessThan(paused);
    }
    expect(readFileSync(path.join(pages, "layout.tsx"), "utf8")).not.toContain("preload");
  });
});

describe("Linkyo's own face (D4: fonts.ts hints none, because next/font puts such a hint into every page of the app)", () => {
  it("no face in fonts.ts is preloaded", () => {
    expect(FONTS.match(/localFont\(\{/g)?.length).toBe(FONTS.match(/^ {2}preload: false,$/gm)?.length);
  });

  it("is hinted by the layouts whose pages are set in it, in every language, and by nothing on a creator's page", () => {
    const app = (file: string) => readFileSync(path.join(import.meta.dirname, "app", file), "utf8");
    for (const file of ["[locale]/layout.tsx", "b/[key]/layout.tsx", "global-not-found.tsx"]) expect(app(file), file).toMatch(/^ {2}preloadLinkyoFace\(\);$/m);
    for (const file of ["u/[username]/layout.tsx", "global-error.tsx"]) expect(app(file), file).not.toContain("preloadLinkyoFace");
  });

  // "Not found" below a creator's address is Linkyo's own page, set in Geist. The browser draws it, so its hint travels in
  // the data of the one answer that says so: in a not-found file (part of every page's data) or the layout it would reach
  // every creator page.
  it("is hinted under /u only by an answer that says not found", () => {
    const pages = path.join(import.meta.dirname, "app/u/[username]");
    for (const file of ["page.tsx", "[project]/page.tsx", "media-kit/page.tsx"]) {
      const source = readFileSync(path.join(pages, file), "utf8");
      expect(source, file).toMatch(/^ {4}preloadLinkyoFace\(\);\n {4}notFound\(\);$/m);
      expect(source.match(/preloadLinkyoFace\(\)/g), file).toHaveLength(1);
    }
    for (const file of ["not-found.tsx", "[project]/not-found.tsx", "media-kit/not-found.tsx"]) expect(readFileSync(path.join(pages, file), "utf8"), file).not.toContain("preload");
  });
});
