import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { preload } from "react-dom";

import { nextFontAddress } from "@/arabic-font-preload";

/**
 * A creator theme's own Latin faces, preloaded on the booking flow (review of B4 and B6: Lighthouse measured CLS 0.0025
 * on its phone and 0.0009 on its desktop on /de/p/moritz-albrecht/termin, where ADR 0110 §19 asks for 0). fonts.ts
 * declares these faces without a preload (a page fetches only the faces its theme sets), so the browser found the
 * pairing's display and body faces only once the CSS was in and the text laid out, drew the fallback first and swapped
 * them in after the first paint: the header's languages and the foot's links narrowed, the title's text moved up 3 px
 * (0.00094 in each of three loads at 1350 px, 0 with these hints). With them the files come next to the CSS, as Plex
 * does on Arabic pages (arabic-font-preload.ts, whose note on a throttled connection holds here too).
 *
 * Each address must be the very file of fonts.ts's `@font-face` rules, or the page would fetch the face twice:
 * the same source files (src/creator-font-preload.test.ts compares them with fonts.ts), under next/font's name for a
 * face with a metric fallback. Geist needs no hint (fonts.ts preloads it on every page); an Arabic page's pairing is
 * the Arabic one, whose faces are not here (the `[locale]` layout preloads Plex there).
 */
const FACE_FILES: Readonly<Record<string, readonly string[]>> = {
  inter: [new URL("../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", import.meta.url).href],
  anton: [new URL("../node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2", import.meta.url).href],
  "instrument-serif": [new URL("../node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2", import.meta.url).href],
  "space-grotesk": [new URL("../node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2", import.meta.url).href],
  bricolage: [new URL("../node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2", import.meta.url).href],
  playfair: [new URL("../node_modules/@fontsource-variable/playfair-display/files/playfair-display-latin-wght-normal.woff2", import.meta.url).href],
  // Both weights: running text in 400, the flow's labels, buttons and names in 600 and 700 (drawn by the 700 file).
  lato: [
    new URL("../node_modules/@fontsource/lato/files/lato-latin-400-normal.woff2", import.meta.url).href,
    new URL("../node_modules/@fontsource/lato/files/lato-latin-700-normal.woff2", import.meta.url).href,
  ],
  "geist-mono": [new URL("../node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2", import.meta.url).href],
};

/** The faces each pairing face id names, for the tests: the bundler's addresses of fonts.ts's source files. */
export const CREATOR_FACE_FILES = FACE_FILES;

/** The addresses of the theme's display and body faces as next/font serves them, each once. */
export function creatorFaceAddresses(theme: Pick<ResolvedCreatorTheme, "pairing">): string[] {
  const faces = new Set<string>([theme.pairing.display.face, theme.pairing.body.face]);
  return [...faces].flatMap((face) => FACE_FILES[face] ?? []).map((href) => nextFontAddress(href, { metricFallback: true }));
}

/** Puts the preload hints for the theme's display and body faces into the page's head (React hoists them). */
export function preloadCreatorFaces(theme: Pick<ResolvedCreatorTheme, "pairing">): void {
  for (const href of creatorFaceAddresses(theme)) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
}
