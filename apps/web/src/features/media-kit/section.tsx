import type { HeadingStyle } from "@linkyo/tokens/creator";
import { cn } from "@linkyo/ui";
import type { ReactNode } from "react";

import { pageSide, sectionTitle } from "@/features/directions/poster/styles";

import { sectionHead, type KitSectionKey } from "./view";

/** A part's address on the kit and the id of its heading, never one of the dashboard editor's `kit-*` anchors. */
export const kitHeadingId = (key: KitSectionKey | "contact", inDashboard: boolean): string => `${inDashboard ? "mkp" : "mk"}-${key}-title`;

/**
 * A numbered section of the kit (ADR 0095): its head in the template's own heading style (`sectionHead`, the wide
 * canvas's heads mirrored, `PosterSection` untouched), the number at every width, a meta line beside the title on
 * the wide canvas (the date of the figures, the source of the audience), then its content. The section is its own
 * address (`/media-kit#services`) on a routed kit; in the dashboard's aside it carries no id.
 *
 * Every rule in a section opens what follows it: the head's hairline, then a hairline above each cell or row, none
 * under the last. So the end of one section and the head of the next never draw two lines a gap apart.
 */
export function KitSection({
  sectionKey,
  number,
  title,
  headings,
  meta,
  inDashboard,
  children,
}: {
  sectionKey: KitSectionKey;
  number: string;
  title: string;
  headings: HeadingStyle;
  meta?: ReactNode;
  inDashboard: boolean;
  children: ReactNode;
}) {
  const head = sectionHead(headings);
  const heading = sectionTitle(headings);
  const id = kitHeadingId(sectionKey, inDashboard);
  return (
    <section id={inDashboard ? undefined : sectionKey} aria-labelledby={id} className="grid min-w-0 gap-6 @work:gap-8 print:gap-3">
      <div className={cn("grid gap-2 @work:grid-cols-12 @work:items-baseline @work:gap-x-6 print:break-after-avoid", head.line === "trailing" ? undefined : "border-t border-creator-line pt-4 @work:pt-5 print:pt-2")}>
        {/* Titles set in the display face (display, headline) take one size on paper: the sections, not their heads, fill it. */}
        <h2 id={id} className={cn(heading.className, "flex min-w-0 items-baseline gap-x-3 @work:col-span-8", (headings === "display" || headings === "headline") && "print:text-h3")} style={heading.style}>
          <SectionNumber number={number} kind={head.number} />
          <span dir="auto" className={cn(pageSide, "min-w-0 text-balance break-words")}>
            {title}
          </span>
          {head.line === "trailing" ? <span aria-hidden className="h-px min-w-6 flex-1 self-center bg-creator-line-strong" /> : null}
        </h2>
        {meta ? <p className="text-caption text-creator-fg-muted @work:col-span-4 @work:text-end">{meta}</p> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * The section's number in the heading style's own way ("01"; "// 01" in mono), hidden from screen readers. `muted`
 * is the number of the sans, sans-upper, display, signpost and rule titles.
 */
function SectionNumber({ number, kind }: { number: string; kind: ReturnType<typeof sectionHead>["number"] }) {
  switch (kind) {
    case "accent":
      return (
        <span aria-hidden className="text-creator-accent-text tabular-nums">
          {number}
        </span>
      );
    case "headline":
      return (
        <span aria-hidden className="font-creator-body text-small font-semibold tracking-normal text-creator-accent-text tabular-nums">
          {number}
        </span>
      );
    case "mono":
      return (
        <span aria-hidden className="inline-flex gap-x-2">
          <span className="text-creator-accent-text">{"//"}</span>
          <span className="text-creator-fg-muted tabular-nums">{number}</span>
        </span>
      );
    case "muted":
      // In the title's own face and size, lighter and muted, as the page's own canvas numbers its sections
      // ("01  SHOP"): the kit and the page read as one document, and the number is a chapter's mark, not a footnote's.
      return (
        <span aria-hidden className="font-medium text-creator-fg-muted tabular-nums">
          {number}
        </span>
      );
  }
}
