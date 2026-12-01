import type { BlockOf } from "@linkyo/blocks";

import { QuotesSection } from "@/features/directions/poster/portfolio-sections";

/**
 * Testimonials (ADR 0095): the one quotes block the creator chose, drawn exactly as their page draws it on the wide
 * canvas (`QuotesSection`): the same quotes, the same note on who chose them, a quote about a project leading to it.
 */
export function KitQuotes({ block, ownerName, projects, base, suffix }: { block: BlockOf<"quotes">; ownerName: string; projects: BlockOf<"project">[]; base: string; suffix?: string | undefined }) {
  // On paper the quotes stand three across in small type, styled from here so the page's own markup never moves.
  return (
    <div className="min-w-0 print:[&_blockquote_p]:text-small print:[&_figure]:gap-2 print:[&_figure]:p-3 print:[&>div>div:first-child]:grid-cols-3 print:[&>div>div:first-child]:gap-3">
      <QuotesSection block={block} ownerName={ownerName} projects={projects} base={base} suffix={suffix} wide />
    </div>
  );
}
