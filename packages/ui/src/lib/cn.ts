import { tokens } from "@linkyo/tokens";
import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const keys = (record: object): string[] => Object.keys(record).map((key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));

/**
 * The creator roles the theme engine emits (`--color-creator-*`, the token build), so a kit piece in
 * `tone="creator"` can take a caller's creator class and the last one wins (ADR 0127, the creator tone):
 * text `creator-fg`, quiet text and unavailable items `creator-fg-muted`, boundaries `creator-line-strong`,
 * selection `creator-accent` with `creator-accent-fg` and its edge `creator-accent-edge`.
 */
export const CREATOR_COLORS = [
  "creator-bg",
  "creator-surface",
  "creator-surface-2",
  "creator-fg",
  "creator-fg-muted",
  "creator-accent",
  "creator-accent-fg",
  "creator-accent-text",
  "creator-accent-edge",
  "creator-line",
  "creator-line-strong",
  "creator-glass",
  "creator-glow-1",
  "creator-glow-2",
  "creator-spot",
  "creator-spot-fg",
] as const;

/**
 * tailwind-merge that knows the Linkyo theme, so `text-h1` (size) and `text-fg` (color)
 * never cancel each other out, and a later creator role replaces an earlier role of the same kind.
 */
const twMerge = extendTailwindMerge({
  override: {
    theme: {
      text: keys(tokens.text),
      color: [
        ...keys(tokens.semantic),
        "ink",
        "paper",
        "white",
        ...CREATOR_COLORS,
        ...Object.entries(tokens.color).flatMap(([name, scale]) =>
          typeof scale === "object" ? Object.keys(scale).map((step) => `${name}-${step}`) : [],
        ),
      ],
      radius: [...keys(tokens.radius), "creator-button", "creator-card"],
      tracking: keys(tokens.tracking),
      leading: keys(tokens.leading),
      font: [...keys(tokens.font.family), "creator-display", "creator-body"],
      "font-weight": keys(tokens.font.weight),
      spacing: [...Object.keys(tokens.spacing).map((key) => key.replace("_", ".")), ...keys(tokens.size), "creator-button", "creator-gutter"],
      container: keys(tokens.layout),
      blur: keys(tokens.blur),
      ease: keys(tokens.motion.easing),
      aspect: keys(tokens.aspect),
      breakpoint: keys(tokens.breakpoint),
    },
  },
  extend: {
    classGroups: {
      // A token utility of the build (theme.css): uppercase only in de and en. (font-arabic-island stays out
      // of the font group: it applies only on pages in another language, so it never replaces a face.)
      "text-transform": ["uppercase-latin"],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
