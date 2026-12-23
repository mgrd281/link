import { cn } from "@linkyo/ui";
import type { ReactNode } from "react";

/**
 * The website's one container: `max-w-content` (1120 px) with the page's side padding. `wide` is the home page, whose
 * header and hero span `content-wide` (1600 px) from 1280 px (ADR 0084 §5): every section and the footer then share
 * their start line. It always fills its place (`w-full`): in a grid, `mx-auto` alone shrinks a section to its words
 * and centres it a few pixels off the line.
 */
export const container = (wide = false) => cn("mx-auto w-full max-w-content px-5 md:px-10", wide && "xl:max-w-content-wide");

/** A section of the website: its anchor, its name for screen readers and the container. */
export function Shell({ id, labelledBy, wide = false, className, children }: { id?: string; labelledBy: string; wide?: boolean; className?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={cn(container(wide), "scroll-mt-24", className)}>
      {children}
    </section>
  );
}
