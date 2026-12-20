import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { forwardRef, type HTMLAttributes } from "react";

import { cn } from "./lib/cn";

/**
 * Card v3 (ADR 0127, D2.2). Flat: Linkyo uses no shadows (brand §6, ADR 0037); a card stands apart by its hairline
 * frame on the page (`surface`), by a step in the fill (`muted`: a `canvas-muted` panel, framed in transparent so the
 * two tones line up), or in a creator's roles (`creator`: `creator-surface` framed in `creator-line`, the creator's
 * card radius).
 */
export const cardVariants = cva("border", {
  variants: {
    tone: {
      surface: "rounded-card border-line bg-surface text-fg",
      muted: "rounded-card border-transparent bg-canvas-muted text-fg",
      creator: "rounded-creator-card border-creator-line bg-creator-surface text-creator-fg",
    },
    /** sm: dense tiles (p-4); md: the usual card (p-5); lg: a panel (p-6, the panel radius). */
    size: {
      sm: "p-4",
      md: "p-5",
      lg: "p-6",
    },
    /**
     * A card that is one control (a link card, a choice that leads on): its frame firms on hover and it shows the
     * focus ring. Only the frame moves, so the card never jumps; it carries no control inside (one target per card).
     */
    interactive: {
      true: "cursor-pointer transition-[border-color,background-color] duration-standard ease-standard focus-visible:focus-ring motion-reduce:transition-none",
      false: "",
    },
  },
  compoundVariants: [
    { size: "lg", tone: ["surface", "muted"], class: "rounded-panel" },
    { interactive: true, tone: "surface", class: "hover:border-line-strong" },
    { interactive: true, tone: "muted", class: "hover:border-line-strong" },
    // The focus ring in the creator's own text colour; the frame firms to the creator's control boundary.
    { interactive: true, tone: "creator", class: "[--color-focus:var(--color-creator-fg)] hover:border-creator-line-strong" },
  ],
  defaultVariants: { tone: "surface", size: "md", interactive: false },
});

export interface CardProps extends HTMLAttributes<HTMLDivElement>, Omit<VariantProps<typeof cardVariants>, "interactive"> {
  interactive?: boolean | undefined;
  /** Render the child element (a link, a button) with the card's styles: an interactive card is that one control. */
  asChild?: boolean | undefined;
}

export const Card = forwardRef<HTMLDivElement, CardProps>(function Card({ tone, size, interactive = false, asChild = false, className, ...props }, ref) {
  const Component = asChild ? Slot.Root : "div";
  return <Component ref={ref} className={cn(cardVariants({ tone, size, interactive }), className)} {...props} />;
});
