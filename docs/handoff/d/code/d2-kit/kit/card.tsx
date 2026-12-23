import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { forwardRef, type ElementType, type ForwardedRef, type HTMLAttributes } from "react";

import { cn } from "./lib/cn";

/**
 * Card v3 (ADR 0127, D2.2; every surface of the product since D2.3). Flat: Linkyo uses no shadows (brand §6, ADR 0037);
 * a card stands apart by its hairline frame on the page (`surface`, or `elevated` where it lies on another surface: one
 * step lighter in the dark), by a step in the fill (`muted`, no frame), by a dashed frame where something is still
 * missing or closed (`empty`), or in a creator's roles (`creator`, the creator's card radius).
 */
export const cardVariants = cva("border", {
  variants: {
    tone: {
      surface: "rounded-card border-line bg-surface text-fg",
      elevated: "rounded-card border-line bg-surface-elevated text-fg",
      muted: "rounded-card border-0 bg-canvas-muted text-fg",
      empty: "rounded-card border-dashed border-line-strong text-fg",
      creator: "rounded-creator-card border-creator-line bg-creator-surface text-creator-fg",
    },
    /**
     * sm: dense tiles (p-4); md: the usual card (p-5); lg: a panel (p-6, the panel radius); none: a list or a table that
     * brings its own rows. A step at a wider screen goes into `className` ("lg:p-6").
     */
    size: {
      none: "",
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
    { size: "lg", tone: ["surface", "elevated", "muted", "empty"], class: "rounded-panel" },
    { interactive: true, tone: ["surface", "elevated"], class: "hover:border-line-strong" },
    // Its frame is there from the start, unseen, so the card does not grow when it firms.
    { interactive: true, tone: "muted", class: "border border-transparent hover:border-line-strong" },
    // The focus ring in the creator's own text colour; the frame firms to the creator's control boundary.
    { interactive: true, tone: "creator", class: "[--color-focus:var(--creator-fg)] hover:border-creator-line-strong" },
  ],
  defaultVariants: { tone: "surface", size: "md", interactive: false },
});

/** The plain elements a card can be. A link, a button or a form keeps its own element: `asChild`. */
export type CardElement = "div" | "section" | "article" | "aside" | "figure" | "header" | "footer" | "ul" | "ol" | "li" | "dl" | "p";

export interface CardProps extends HTMLAttributes<HTMLElement>, Omit<VariantProps<typeof cardVariants>, "interactive"> {
  interactive?: boolean | undefined;
  /** The element, where a `div` would lose the meaning (a list, a section with a heading). */
  as?: CardElement | undefined;
  /** Render the child element (a link, a button) with the card's styles: an interactive card is that one control. */
  asChild?: boolean | undefined;
}

export const Card = forwardRef(function Card({ tone, size, interactive = false, as = "div", asChild = false, className, ...props }: CardProps, ref: ForwardedRef<HTMLElement>) {
  const Component: ElementType = asChild ? Slot.Root : as;
  return <Component ref={ref} className={cn(cardVariants({ tone, size, interactive }), className)} {...props} />;
});
