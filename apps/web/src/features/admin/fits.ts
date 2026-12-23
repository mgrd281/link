import { cn } from "@linkyo/ui";

/**
 * The grid of the key figures: two beside each other on a phone and a tablet, three or four from lg (rows without a hole),
 * the last of an odd number over the whole width. No column gets narrower than a word: with letters at twice their size
 * the tiles stand below each other instead of running out of the window.
 */
export const tileGrid = (tiles: number): string =>
  cn(
    "grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(var(--spacing-32),34%)),1fr))] gap-3 max-lg:*:last:odd:col-span-full",
    tiles % 3 === 0
      ? "lg:grid-cols-[repeat(auto-fit,minmax(min(100%,max(var(--spacing-32),30%)),1fr))]"
      : "lg:grid-cols-[repeat(auto-fit,minmax(min(100%,max(var(--spacing-32),22%)),1fr))]",
  );

/** A button whose words wrap where large text leaves them no room on one line, by its size. */
export const WRAPS = {
  sm: "h-auto min-h-control-sm max-w-full py-1 whitespace-normal",
  md: "h-auto min-h-control-md max-w-full py-1 whitespace-normal",
} as const;
