/**
 * The track `Segmented` and `Tabs` share (ADR 0127, D2.2): a pale rounded track with a 2 px inset, and items that are
 * quiet until chosen, when they become a raised tile with an input-strength border. The border gives the chosen item
 * 3:1 against the track (WCAG 1.4.11): a white pill on the pale track alone is barely visible. Every item carries a
 * transparent border, so nothing jumps when the choice moves. Forced colours flatten fills and borders to one system
 * colour: an outline keeps the choice visible there.
 *
 * The chosen state is written out per primitive (`data-[state=on]` for a toggle group, `data-[state=active]` for a
 * tab): Tailwind finds classes only as whole words in the source.
 */
export const TRACK = "items-stretch gap-0.5 rounded-md bg-canvas-muted p-0.5";

/** An item at rest: quiet text in a transparent frame, the text darkening on hover. */
export const TRACK_ITEM = [
  "items-center justify-center whitespace-nowrap rounded-sm border border-transparent px-3 font-medium text-fg-secondary",
  "transition-[background-color,border-color,color] duration-micro ease-standard hover:text-fg",
].join(" ");

/** The chosen segment of a toggle group (`Segmented`). */
export const TRACK_ITEM_ON = "data-[state=on]:border-line-input data-[state=on]:bg-surface-elevated data-[state=on]:text-fg forced-colors:data-[state=on]:outline";

/** The chosen tab (`Tabs`). */
export const TRACK_ITEM_ACTIVE =
  "data-[state=active]:border-line-input data-[state=active]:bg-surface-elevated data-[state=active]:text-fg forced-colors:data-[state=active]:outline";
