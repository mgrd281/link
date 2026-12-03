import { tokens } from "@linkyo/tokens";
import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";

import type { KitLocale } from "./format";

/**
 * The media kit on paper (ADR 0095): the browser's own print, so Arabic is shaped by the browser and the
 * route stays static. This is the one stylesheet the kit adds for it, emitted by the route as a `<style>`
 * (never in the dashboard); the layout itself is `print:` classes on the kit's parts.
 */

/** The colours a kit's parts read (`themeStyle`); paper replaces each of them on a dark or vivid page. */
const PAPER_VARS = [
  "--creator-bg",
  "--creator-surface",
  "--creator-surface-2",
  "--creator-fg",
  "--creator-fg-muted",
  "--creator-accent",
  "--creator-accent-fg",
  "--creator-accent-text",
  "--creator-line",
  "--creator-line-strong",
  // Only where the paper palette keeps a spot (the guard, ADR 0094); otherwise the page's own pair stays.
  "--creator-spot",
  "--creator-spot-fg",
] as const;

/**
 * An address the running footer may print: lowercase host and path parts only, so it cannot leave the CSS
 * string it is written into ("linkyo.app/mila/media-kit", "linkyo.app/en/p/elijahbuchan/media-kit").
 */
const PRINTABLE_ADDRESS = /^[a-z0-9.-]+(\/[a-z0-9._-]+)*$/;

/**
 * One `@media print{…}` block for a kit:
 * - the sheet: A4 portrait, `tokens.print.margin.top` mm above and below, `tokens.print.margin.end` mm at the
 *   sides;
 * - a running footer in the bottom margin boxes: the kit's address (when `address` is printable) at the start
 *   and "1 / 2" at the end, in the page's body face at `tokens.print.type.footer.size` pt in the paper's muted
 *   colour. Margin boxes are physical, so Arabic swaps them. They are a progressive enhancement (Chromium 131
 *   and later); elsewhere the address still prints in the cover's kicker;
 * - the kit's type at print sizes: one rem on paper is the letters' smallest body size
 *   (`tokens.print.type.letterBodyMin`, 10 pt), not the screen's 16 px (12 pt on paper, larger than any of
 *   Linkyo's documents). Every size and space of the kit is in rem, so all of it steps down together, and a kit at
 *   every limit stays on three A4 pages;
 * - on a dark or vivid page, paper in the page's own hue: the document's background and every colour the kit
 *   reads, from the theme in light mode. `!important` is required: `themeStyle()` writes the theme's
 *   colours inline on the kit's root, and an inline declaration beats any normal stylesheet rule.
 *
 * The footer names its face outright: the margin boxes belong to the page context, which inherits from the
 * document's root, not from the kit's root where `--creator-font-body` is set.
 */
export function paperStyle(config: CreatorThemeConfig, locale: KitLocale, address?: string): string {
  const current = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  const paper = resolveCreatorTheme({ ...config, mode: "light" }, { rtlScript: locale === "ar" });
  const m = tokens.print.margin;
  const box = (content: string) =>
    // eslint-disable-next-line linkyo/no-raw-design-values -- the family is the theme engine's own stack (tokens), written into the print sheet
    `{content:${content};font-size:${String(tokens.print.type.footer.size)}pt;font-family:${paper.cssVars["--creator-font-body"] ?? paper.pairing.body.stack};color:${paper.palette.fgMuted}}`;
  const [start, end] = locale === "ar" ? (["right", "left"] as const) : (["left", "right"] as const);
  const where = address !== undefined && PRINTABLE_ADDRESS.test(address) ? `@bottom-${start}${box(`"${address}"`)}` : "";
  // The count reads left to right in every language ("1 / 2"): in Arabic the page context's rtl would draw "2 / 1"
  // (the spaced slash is neutral between two numbers), so a left-to-right isolate holds it.
  const figures = `counter(page) " / " counter(pages)`;
  const count = `@bottom-${end}${box(locale === "ar" ? `"\\2066" ${figures} "\\2069"` : figures)}`;
  const page = `@page{size:A4;margin:${String(m.top)}mm ${String(m.end)}mm;${where}${count}}`;
  // The size is a print token (points), written into the print sheet.
  const type = `html{font-size:${String(tokens.print.type.letterBodyMin.size)}pt}`;
  if (current.palette.mode === "light") return `@media print{${page}${type}}`;
  const colours = PAPER_VARS.flatMap((name) => {
    const value = paper.cssVars[name];
    return value === undefined ? [] : [`${name}:${value} !important`];
  }).join(";");
  return `@media print{${page}${type}html,body{background-color:${paper.palette.bg} !important}[data-media-kit]{${colours}}}`;
}
