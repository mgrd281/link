import { generatePalette, resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { encode } from "uqr";

/*
 * A page's QR code, worked out without the browser: the owner's share sheet (`features/app/share-qr.tsx`) and the
 * desktop box of creator pages (ADR 0101) draw the same modules in the same ink. Pure on purpose: no "use client"
 * (a server component calls it), and no "@/" imports (the e2e imports it by its relative path).
 */

/** ISO/IEC 18004 asks for four modules of quiet zone, so a code printed on a colored flyer still scans. */
export const QR_BORDER = 4;

/** A QR code as drawn: its size in modules (the quiet zone on each side included) and one SVG path of its modules. */
export interface QrModules {
  size: number;
  path: string;
}

/**
 * The modules of a QR code (error correction M, `QR_BORDER` modules of quiet zone) as one SVG path: one rectangle
 * one module high per horizontal run of dark modules (`M{x} {y}h{n}v1h-{n}z`), which draws exactly the squares of
 * the code in far fewer characters than one square per module.
 */
export function qrModules(value: string): QrModules {
  const { size, data } = encode(value, { ecc: "M", border: QR_BORDER });
  let path = "";
  data.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x += 1;
        continue;
      }
      const start = x;
      while (row[x]) x += 1;
      const run = x - start;
      path += `M${start} ${y}h${run}v1h-${run}z`;
    }
  });
  return { size, path };
}

/**
 * The colour a creator page's QR code is printed in: the page's accent, at the lightness the theme
 * engine gives accent text on a light page, so it keeps at least 4.5:1 against the white paper
 * around it (a scanner needs the contrast; a pale accent would not scan). Hue and chroma stay.
 */
export function qrInk(theme: CreatorThemeConfig): string {
  const { accent } = resolveCreatorTheme(theme).palette;
  return generatePalette({ accent, mode: "light" }).accentText;
}
