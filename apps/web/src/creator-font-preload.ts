import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { preload } from "react-dom";

import { nextFontAddress } from "@/arabic-font-preload";

/**
 * A creator theme's own Latin faces, preloaded by the pages set in them. A creator's page, a project's page and the
 * media kit hint the display face alone (`only: "display"`, D4): their first view is the name and a picture, and the
 * running text further down may swap. The booking flow hints both (review of B4 and B6: Lighthouse measured CLS 0.0025
 * on its phone and 0.0009 on its desktop on /de/p/moritz-albrecht/termin, where ADR 0110 §19 asks for 0). fonts.ts
 * declares these faces without a preload (a page fetches only the faces its theme sets), so the browser found the
 * pairing's display and body faces only once the CSS was in and the text laid out, drew the fallback first and swapped
 * them in after the first paint: the header's languages and the foot's links narrowed, the title's text moved up 3 px
 * (0.00094 in each of three loads at 1350 px, 0 with these hints). With them the files come next to the CSS, as Plex
 * does on Arabic pages (arabic-font-preload.ts, whose note on a throttled connection holds here too).
 *
 * Each address must be the very file of fonts.ts's `@font-face` rules, or the page would fetch the face twice:
 * the same source files (src/creator-font-preload.test.ts compares them with fonts.ts), under next/font's name for a
 * face with a metric fallback. Geist is a face like the others: no page of a creator hints it unless its pairing sets
 * it (a hint for the same file from a layout is the same one: React keeps one per address).
 */
const FACE_FILES: Readonly<Record<string, readonly string[]>> = {
  geist: [new URL("../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2", import.meta.url).href],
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

/**
 * The Arabic companions, by weight. An Arabic page's pairing is the Arabic one, but it is set in the companions its own
 * pairing or template names first in its stacks (theme.ts, arabicStacks). They have no metric fallback (fonts.ts says
 * why), so a name drawn in the system's face first re-wraps when its own arrives, and everything below it moves: CLS
 * 0.126 on /ar/p/elena-novak (Amiri) and 0.120 on /ar/p/freya-nilsen (Readex Pro), measured on 2026-12-23.
 */
const ARABIC_FILES: Readonly<Record<string, Readonly<Record<number, string>>>> = {
  "arabic-plex": {
    400: new URL("../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2", import.meta.url).href,
    500: new URL("../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-500-normal.woff2", import.meta.url).href,
    600: new URL("../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2", import.meta.url).href,
    700: new URL("../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-700-normal.woff2", import.meta.url).href,
  },
  "arabic-lalezar": { 400: new URL("./assets/fonts/lalezar/lalezar-arabic-400-normal.woff2", import.meta.url).href },
  "arabic-rakkas": { 400: new URL("./assets/fonts/rakkas/rakkas-arabic-400-normal.woff2", import.meta.url).href },
  "arabic-amiri": {
    400: new URL("./assets/fonts/amiri/amiri-arabic-400-normal.woff2", import.meta.url).href,
    700: new URL("./assets/fonts/amiri/amiri-arabic-700-normal.woff2", import.meta.url).href,
  },
  "arabic-readex": {
    400: new URL("./assets/fonts/readex-pro/readex-pro-arabic-400-normal.woff2", import.meta.url).href,
    700: new URL("./assets/fonts/readex-pro/readex-pro-arabic-700-normal.woff2", import.meta.url).href,
  },
  "arabic-changa": { 700: new URL("./assets/fonts/changa/changa-arabic-700-normal.woff2", import.meta.url).href },
};

/** The faces each pairing face id names, for the tests: the bundler's addresses of fonts.ts's source files. */
export const CREATOR_FACE_FILES = FACE_FILES;
export const ARABIC_FACE_FILES = ARABIC_FILES;

/** `display`: only the pairing's display face, what a creator page's first view sets its name in. */
interface Faces {
  only?: "display" | undefined;
}

type FacesOf = Pick<ResolvedCreatorTheme, "pairing"> & { cssVars?: Readonly<Record<string, string>> | undefined };

/** The files of the Arabic faces a stack names, first to last: "var(--font-face-arabic-readex), var(--font-face-arabic-plex), …". */
const arabicFacesIn = (stack = ""): Readonly<Record<number, string>>[] =>
  [...stack.matchAll(/--font-face-(arabic-[a-z]+)/g)].flatMap(([, face = ""]) => {
    const files = ARABIC_FILES[face];
    return files ? [files] : [];
  });

/**
 * The name's face in the weight it is drawn in, and the text's faces: all their weights, or with `only: "display"` the
 * regular weight of a text face other than Plex (Readex Pro, 10 KB: without it /ar/p/freya-nilsen moved by 0.118 on a slow
 * phone, 2026-12-23). Plex comes from preloadArabicFace, which every Arabic page calls.
 */
function arabicAddresses(vars: Readonly<Record<string, string>>, { only }: Faces): string[] {
  const [name = {}] = arabicFacesIn(vars["--creator-font-display"]);
  const drawn = name[Number(vars["--creator-display-weight"])] ?? Object.values(name)[0];
  const text = arabicFacesIn(vars["--creator-font-body"]);
  const [own] = text;
  const regular = own !== ARABIC_FILES["arabic-plex"] ? own?.[400] : undefined;
  const rest = only === "display" ? (regular ? [regular] : []) : text.flatMap((files) => Object.values(files));
  return [...new Set([...(drawn ? [drawn] : []), ...rest])].map((href) => nextFontAddress(href));
}

/** The addresses of the theme's display and body faces as next/font serves them, each once. */
export function creatorFaceAddresses({ pairing, cssVars = {} }: FacesOf, { only }: Faces = {}): string[] {
  const { display, body } = pairing;
  if (display.face.startsWith("arabic")) return arabicAddresses(cssVars, { only });
  const faces = new Set<string>(only === "display" ? [display.face] : [display.face, body.face]);
  return [...faces].flatMap((face) => FACE_FILES[face] ?? []).map((href) => nextFontAddress(href, { metricFallback: true }));
}

/** Puts the preload hints for the theme's display and body faces into the page's head (React hoists them). */
export function preloadCreatorFaces(theme: FacesOf, faces: Faces = {}): void {
  for (const href of creatorFaceAddresses(theme, faces)) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
}
