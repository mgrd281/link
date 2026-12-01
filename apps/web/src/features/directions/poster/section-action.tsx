import { cn, Icon } from "@linkyo/ui";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";

import { ltrIslands } from "../shared/ltr-islands";
import type { SectionAction as Action } from "./sections";
import { pressable } from "./styles";

/**
 * Where a section's action stands (ADR 0094, audit item 25):
 * - `foot`: a full-width secondary button under the section's content (phones and the column): a strong edge, no
 *   fill, the body colour, an arrow, at least 44 px tall;
 * - `head`: at the end of the title's row on the wide canvas (from layout.work only), in a creator page's link style
 *   (the link colour, bold, an arrow, the body colour under the pointer), its 44 px target grown past the line by an
 *   invisible extension so the row keeps its height.
 */
const PLACES = {
  foot: cn(
    "flex min-h-touch-target w-full min-w-0 items-center justify-center gap-2 rounded-creator-button border border-creator-line-strong px-4 py-2 text-center text-body font-semibold text-creator-fg",
    pressable,
  ),
  head: "relative hidden min-w-0 shrink-0 items-center gap-1 rounded-xs text-body font-semibold text-creator-accent-text transition-colors duration-micro before:absolute before:inset-x-0 before:-inset-y-3 hover:text-creator-fg focus-visible:focus-ring motion-reduce:transition-none @work:inline-flex",
} as const;

/**
 * A section's one action: the creator's words (they find their own direction; handles and addresses inside them
 * run left to right) and an arrow that turns around in Arabic, outside the words' own direction. It names the
 * header block that holds it (`data-block`), so a tap on it counts for that block. The renderer draws at most one
 * per width: a section on the wide canvas has it in its title's row from layout.work and under its content below.
 */
export function SectionAction({ action, block, place, className }: { action: Action; block: string; place: keyof typeof PLACES; className?: string | undefined }): ReactNode {
  return (
    <a href={action.url} data-block={block} data-section-action={place} className={cn(PLACES[place], className)}>
      <span dir="auto" className="min-w-0 text-balance break-words">
        {ltrIslands(action.label)}
      </span>
      <Icon icon={ArrowUpRight} size="sm" className="shrink-0" />
    </a>
  );
}
