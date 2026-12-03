import type { MediaKitCollab } from "@linkyo/blocks";
import { cn, Icon } from "@linkyo/ui";
import { ArrowUpRight } from "lucide-react";

import { displayStyle, pageSide } from "@/features/directions/poster/styles";
import { ltrIslands } from "@/features/directions/shared/ltr-islands";

const BRAND = "font-creator-display text-h3 leading-tight break-words @work:text-h2 rtl:leading-snug print:text-title";

/**
 * Past collaborations (ADR 0095): a client list set in type, no logos. Each row names the brand in the creator's
 * display face, what the work was and its year, under a hairline (as the page's own collaborations); a row with
 * proof of the work is a link (the brand in the accent, an arrow that turns in Arabic). Two columns of rows from
 * layout.work. On paper two columns up to four rows (never three and a lone fourth), three beyond (twelve rows in
 * four). Rows side by side keep their brand, work and year at the top, however long the other's brand runs.
 */
export function KitCollabs({ collabs }: { collabs: readonly MediaKitCollab[] }) {
  return (
    <ul className={cn("grid min-w-0 grid-cols-1 @work:grid-cols-2 @work:gap-x-6 print:gap-x-4", collabs.length <= 4 ? "print:grid-cols-2" : "print:grid-cols-3")}>
      {collabs.map((collab) => {
        const linked = collab.url !== undefined;
        const body = (
          <>
            <span className="flex min-w-0 items-baseline gap-3">
              <span
                dir="auto"
                className={cn(pageSide, BRAND, "min-w-0 flex-1", linked && "text-creator-accent-text transition-colors duration-micro group-hover:text-creator-fg motion-reduce:transition-none")}
                style={displayStyle}
              >
                {collab.brand}
              </span>
              {linked ? <Icon icon={ArrowUpRight} size="sm" className="shrink-0 self-center text-creator-accent-text print:hidden" /> : null}
              {collab.year ? <span className="shrink-0 text-small text-creator-fg-muted tabular-nums">{collab.year}</span> : null}
            </span>
            {collab.work ? (
              <span dir="auto" className={cn(pageSide, "text-small text-creator-fg-muted")}>
                {ltrIslands(collab.work)}
              </span>
            ) : null}
          </>
        );
        const row = "grid content-start gap-0.5 py-4 @work:py-5 print:py-2";
        return (
          <li key={collab.id} className="grid min-w-0 border-t border-creator-line print:break-inside-avoid">
            {collab.url ? (
              <a href={collab.url} className={cn("group rounded-xs focus-visible:focus-ring", row)}>
                {body}
              </a>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
