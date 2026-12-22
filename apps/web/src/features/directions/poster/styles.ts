import type { CreatorButtonStyle } from "@linkyo/tokens";
import type { HeadingStyle } from "@linkyo/tokens/creator";
import { cn } from "@linkyo/ui";
import type { CSSProperties } from "react";

/**
 * For creator-written text, together with `dir="auto"`. The attribute lets the text run in its own
 * direction (a Latin title on an Arabic page keeps its punctuation in place and is cut off at its
 * own end; an Arabic title on a German page likewise). This class keeps the line on the page's side,
 * next to its icon and under its neighbours, instead of jumping to the other edge: `match-parent`
 * takes "start" and "end" as the parent means them. Chromium knows the value only under its older
 * name, so that one is the base and the standard name applies wherever it is supported.
 */
export const pageSide = "[text-align:-webkit-match-parent] supports-[text-align:match-parent]:[text-align:match-parent]";

/** The creator's display face with its pairing's weight, tracking and case. */
export const displayStyle: CSSProperties = {
  fontWeight: "var(--creator-display-weight)",
  letterSpacing: "var(--creator-display-tracking)",
  textTransform: "var(--creator-display-transform)",
};

/** Media cards follow the creator's button style. "Filled" stays soft so the artwork remains the loudest thing. */
export const cardSurface: Record<CreatorButtonStyle, string> = {
  filled: "bg-creator-surface-2",
  soft: "bg-creator-surface-2",
  outline: "border border-creator-line-strong",
  glass: "border border-creator-line bg-creator-glass backdrop-blur-glass",
  shadow: "border border-creator-line bg-creator-surface",
  minimal: "border-b border-creator-line",
};

/** Hover/press feedback in currentColor: works on every surface, theme and photo. */
export const pressable = cn(
  "relative isolate transition-[scale] duration-standard ease-standard active:scale-pressed motion-reduce:active:scale-none",
  "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-current after:opacity-0",
  "after:transition-opacity after:duration-micro hover:after:opacity-hover active:after:opacity-pressed",
  "focus-visible:focus-ring",
);

/**
 * What a link card adds to `pressable` (put it next to it): under the pointer a frame of 2 px appears
 * just inside its edge, in the card's own text colour (`currentColor`: it shows on every fill, theme and
 * photo, as the overlay does) at the token strength `opacity-secondary`. The overlay alone moved a pixel
 * by about 5 of 255, so a card under the pointer looked like the one beside it. The frame is a
 * pseudo-element laid over the card, so nothing moves or changes size, and it fades in over the micro
 * duration, not at all under reduced motion. Keyboard focus keeps `pressable`'s ring (a frame inside it
 * would only double the line). No shadow, no underline. Not for cards that hold a picture to their edge
 * (the artwork would cover the frame), nor for the minimal style (a line under the title, no card).
 */
export const cardHover = cn(
  "before:pointer-events-none before:absolute before:inset-0 before:rounded-[inherit] before:border-emphasis before:border-current before:opacity-0",
  "before:transition-opacity before:duration-micro motion-reduce:before:transition-none hover:before:opacity-secondary",
);

/**
 * Section titles per template: the display face; the body face in title case or in caps; for the
 * newer templates small caps after a number, before a rule, or after "//"; for portfolios a small
 * numbered caption under a hairline (marker) or the display face set large after a small number
 * (headline). The renderer adds the number, the rule and the "//".
 * Arabic has no capitals and takes no letter-spacing (it would pull the joined letters apart), so
 * the caps styles drop both wherever the title runs right to left.
 */
export function sectionTitle(style: HeadingStyle): { className: string; style?: CSSProperties } {
  if (style === "display") return { className: "font-creator-display text-h2 leading-tight", style: displayStyle };
  if (style === "numbered" || style === "rule" || style === "mono") {
    return { className: "flex items-center gap-3 font-creator-body text-small leading-tight font-bold tracking-wide uppercase-latin" };
  }
  if (style === "marker") return { className: "flex min-w-0 items-baseline gap-3 font-creator-body text-small leading-snug font-semibold" };
  if (style === "headline") {
    return { className: "flex min-w-0 items-baseline gap-3 font-creator-display text-h1 leading-tight text-balance break-words hyphens-auto @work:text-display-sm rtl:leading-snug", style: displayStyle };
  }
  return { className: cn("font-creator-body text-h3 leading-tight font-bold tracking-tight", style === "sans-upper" && "uppercase") };
}

/** Block titles sit one level below their section title (h2 at the top of the page, h3 inside a section). */
export type HeadingTag = "h2" | "h3";

/**
 * Horizontal scrollers bleed to the screen edge on phones and align with the column on wide screens. A row that scrolls
 * is a Tab stop of its own (a scroll region); on a phone it runs from edge to edge, so its ring is drawn just inside
 * its box there (an outline set in by its own width), or its sides would fall outside the screen and only its top and
 * bottom would show.
 */
export const railFrame =
  "-mx-creator-gutter min-w-0 rounded-creator-card focus-visible:focus-ring @max-prose:focus-visible:outline-offset-[calc(var(--border-width-focus)*-1)] @prose:mx-0";
// No scrollbar (the founder's choice, 1 Dec 2026): on a phone the grey bar under a row while it is swiped read as a stray
// line; the cut card at the row's end already says there is more.
export const railTrack = "mk-no-scrollbar snap-x snap-mandatory scroll-px-creator-gutter overflow-x-auto px-creator-gutter pb-1 @prose:scroll-px-0 @prose:px-0";

/**
 * A canvas page's picture under the pointer (ADR 0093): a product or the highlighted card leans in a
 * little, never with reduced motion. The picture's box clips it; its link carries `group`.
 */
export const deskZoom = "@work:motion-safe:transition-[scale] @work:motion-safe:duration-slow @work:motion-safe:ease-standard @work:motion-safe:group-hover:scale-lift";
