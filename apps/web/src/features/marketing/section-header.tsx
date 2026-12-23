import { cn } from "@linkyo/ui";
import type { ReactNode } from "react";

import { SECTION_TITLE } from "./headings";

/**
 * The head of a section of the website: its title (h2) at the one section size (`SECTION_TITLE`), a sentence under it and,
 * above it, a short mark where a section has one. Home, /portfolio and the site pages share it. A card that carries an icon
 * tile above its title (Sicherheit, Funktionen) and a head that stays beside its list (the questions) lay out their own.
 */
export function SectionHeader({
  id,
  title,
  accent,
  lead,
  above,
  center = false,
  still = false,
}: {
  id: string;
  title: ReactNode;
  /** The second line of a title in two halves, in Linkyo Teal, as the hero's promise has it. */
  accent?: ReactNode;
  lead?: ReactNode;
  above?: ReactNode;
  /** Centred from tablets on; phones always read from the start edge. */
  center?: boolean;
  /** Without the reveal while scrolling (the site pages, which are read, not toured). */
  still?: boolean;
}) {
  return (
    <header className={cn("grid max-w-prose gap-4", !still && "mk-reveal", center && "md:mx-auto md:justify-items-center md:text-center")}>
      {above}
      <h2 id={id} className={SECTION_TITLE}>
        {accent === undefined ? (
          title
        ) : (
          <>
            <span className="block">{title}</span>
            <span className="block text-link">{accent}</span>
          </>
        )}
      </h2>
      {lead ? <p className="text-body-lg text-pretty text-fg-secondary">{lead}</p> : null}
    </header>
  );
}
