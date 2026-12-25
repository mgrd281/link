import { preload } from "react-dom";

/**
 * IBM Plex Sans Arabic, preloaded on Arabic pages only (live check of 2026-12-20, PERF-P1-01): fonts.ts declares Plex
 * without a preload (German and English pages never ask for an Arabic file, D2.1), so on an Arabic page the browser
 * found the face only once the CSS was in and the text laid out, drew the system's Arabic face first and swapped
 * Plex in later: the bio of /ar/p/elijahbuchan went from one line to two and the links below it moved (CLS 0.037).
 * With these hints the browser fetches the weights next to the CSS, so Plex is there before the first paint. All four:
 * an Arabic page's first view sets each of them (400 running text, 500 labels and buttons, 600 titles, 700 names;
 * measured on /ar, /ar/app, /ar/templates and the Arabic examples, 2026-12-21), so the hints fetch nothing the page
 * would not fetch anyway; with 400 and 700 alone the buttons' and the shop line's text still swapped late (CLS 0.0004
 * on a slow 4G phone).
 *
 * The address must be the very file fonts.ts's `@font-face` names, or the page would load it twice. next/font/local
 * writes each source file to `/_next/static/media/<stem>.<content hash>.woff2` with the dashes of the stem as
 * underscores; `new URL(…, import.meta.url)` makes the bundler emit the same file under its own name with the same
 * content hash. `nextFontAddress` turns the one into the other; e2e/arabic-font-preload-app.spec.ts checks that the
 * hint names a file of the page's `@font-face` rules and that the file is fetched once.
 */
const PLEX_FILES = [
  new URL("../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2", import.meta.url).href,
  new URL("../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-500-normal.woff2", import.meta.url).href,
  new URL("../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2", import.meta.url).href,
  new URL("../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-700-normal.woff2", import.meta.url).href,
];

/**
 * next/font/local's address of a source file the bundler emitted as `<stem>.<hash>.woff2`: the stem's dashes as
 * underscores. A face with next/font's metric fallback (`adjustFontFallback`, on unless fonts.ts turns it off, as for
 * the Arabic faces) carries `-s` after its stem (`lato_latin_400_normal-s.<hash>.woff2`).
 */
export function nextFontAddress(href: string, { metricFallback = false }: { metricFallback?: boolean } = {}): string {
  const slash = href.lastIndexOf("/") + 1;
  const file = href.slice(slash);
  const dot = file.indexOf(".");
  if (dot < 0) return href;
  return `${href.slice(0, slash)}${file.slice(0, dot).replaceAll("-", "_")}${metricFallback ? "-s" : ""}${file.slice(dot)}`;
}

const FONT = { as: "font", type: "font/woff2", crossOrigin: "anonymous" } as const;

/**
 * Puts the preload hints for Plex 400 to 700 into the page's head (React hoists them); call it on Arabic pages only.
 *
 * With a low priority, so that the browser asks for the style sheets first. React writes a typeface's hint before the
 * sheets, and asked for alike the 178 KB of Plex went ahead of the 50 KB of sheets the first paint waits for. The largest
 * element of the Arabic pages stands after 1.8 to 2.1 s on a slow line instead of 2.5 to 2.9. A middling line pays for it:
 * its first text is laid out before Plex is there, 0.03 to 0.39 s later than before (ADR 0134 has the numbers).
 */
export function preloadArabicFace(): void {
  for (const href of PLEX_FILES) preload(nextFontAddress(href), { ...FONT, fetchPriority: "low" });
}

/**
 * Geist, the face of Linkyo's own pages, hinted in every language by the layouts they stand in (`[locale]`, the booking
 * flow's, the page for an unknown address), and under /u only by a page that answers "not found", which is Linkyo's own.
 * Not by fonts.ts: a hint there reaches every page of the app, and a creator's page fetched 69 KB of a face it never
 * sets (D4).
 */
export function preloadLinkyoFace(): void {
  const geist = new URL("../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2", import.meta.url).href;
  preload(nextFontAddress(geist, { metricFallback: true }), FONT);
}
