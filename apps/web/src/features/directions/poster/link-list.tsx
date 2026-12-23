import type { BlockOf } from "@linkyo/blocks";
import type { CreatorButtonStyle } from "@linkyo/tokens";
import { cn, Icon } from "@linkyo/ui";
import { ArrowUpRight } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { LinkGlyph } from "../shared/creator-kit";
import { linkGlyph } from "../shared/link-icons";
import { ltrIslands } from "../shared/ltr-islands";
import { AdLabel, TextLink } from "./cards";
import { linkDestination, type PosterItem, type PosterSection } from "./sections";
import { cardHover, pageSide, pressable } from "./styles";

/**
 * The list look of a section's links (`layout.links` "list", a page key like `desktop`): a studio's menu of prices
 * rather than a stack of tiles. Consecutive plain links stand in one list between hairlines, without fills or icon
 * tiles; each row's title is set a step larger than its second line, and that line, split at its line breaks, shows
 * every line whole (no clamp, so a price or a qualifier is never cut at 320 px, WCAG 1.4.10). On a canvas page the
 * lines stand at the row's end from layout.work, like the prices of a menu. Every other page draws its links as tiles
 * (`TextLink`), and its markup does not change.
 */

/** A plain link a list may hold: not highlighted (the page's one filled link stays a tile) and without a code chip. */
export const listable = (item: PosterItem | undefined): item is PosterItem & { kind: "block"; block: BlockOf<"link"> } =>
  item?.kind === "block" && item.block.type === "link" && !item.block.highlight && item.block.code === undefined;

/** A section's items with consecutive plain links gathered into one list (`listable`), in their order. */
export type ListPart = { kind: "item"; item: PosterItem } | { kind: "list"; links: BlockOf<"link">[] };

export function listParts(items: readonly PosterItem[]): ListPart[] {
  const parts: ListPart[] = [];
  for (const item of items) {
    const last = parts.at(-1);
    if (listable(item)) {
      if (last?.kind === "list") last.links.push(item.block);
      else parts.push({ kind: "list", links: [item.block] });
    } else parts.push({ kind: "item", item });
  }
  return parts;
}

/** Written by an AI draft, edited afterwards or not (AI Act Art. 50(2)): marked on the row. */
const aiMark = (block: BlockOf<"link">) => (block.origin === "ai" || block.origin === "ai-edited" ? { "data-ai-generated": "true" } : {});

/** A line with a figure in it: a length, a price. */
const figured = (line: string): boolean => /\p{Nd}/u.test(line);

/** The rows' feedback: the tile's own (`pressable`, `cardHover`), still under reduced motion. */
const rowFeedback = cn(pressable, cardHover, "motion-reduce:transition-none motion-reduce:after:transition-none");

export function LinkList({
  links,
  desk = false,
  columns = 1,
  preview = false,
}: {
  links: readonly BlockOf<"link">[];
  /** A canvas page (ADR 0093): from layout.work each row sets its lines at its end, beside the title. */
  desk?: boolean | undefined;
  /** From layout.work, two lists side by side (under the canvas's media, as the map's two links). */
  columns?: 1 | 2;
  /** The dashboard's preview finds the block being edited by its id. */
  preview?: boolean | undefined;
}) {
  const two = desk && columns === 2;
  return (
    <ul
      data-link-list
      className={cn("grid min-w-0 grid-cols-1 border-y border-creator-line divide-y divide-creator-line", two && "@work:grid-cols-2 @work:gap-x-6 @work:divide-y-0 @work:border-b-0")}
    >
      {links.map((block) => {
        const lines = block.subtitle?.split("\n") ?? [];
        // On a canvas page the lines that open the row without a figure ("Mit warmen Basaltsteinen", "Nur im Studio")
        // stay under the title at the reading start; the end column keeps the lines with figures (lengths, prices),
        // so their amounts line up from row to row. Below layout.work the lines keep their order under the title.
        const lead = desk && lines.some(figured) ? lines.slice(0, Math.max(0, lines.findIndex(figured))) : [];
        const rest = lines.slice(lead.length);
        return (
          <li key={block.id} data-block-ids={preview ? block.id : undefined} className={cn("min-w-0", two && "@work:border-b @work:border-creator-line")}>
            <a href={block.url} data-block={block.id} {...aiMark(block)} className={cn("flex min-h-touch-target items-center gap-3 py-4", rowFeedback)}>
              <span className={cn("grid min-w-0 flex-1 gap-1 text-start", desk && "@work:grid-cols-[minmax(0,1fr)_auto] @work:items-baseline @work:gap-x-6")}>
                <span dir="auto" className={cn(pageSide, "block text-body-lg leading-snug font-semibold text-pretty hyphens-manual break-words rtl:leading-normal")}>
                  {block.title}
                </span>
                {lead.length > 0 ? (
                  <span data-link-lead className="grid min-w-0 gap-0.5 @work:col-start-1 @work:row-start-2">
                    {lead.map((line, index) => (
                      <span key={`${String(index)}:${line}`} dir="auto" className={cn(pageSide, "block text-body text-creator-fg-muted")}>
                        {ltrIslands(line)}
                      </span>
                    ))}
                  </span>
                ) : null}
                <span className={cn("grid min-w-0 gap-0.5", desk && "@work:justify-items-end @work:text-end", lead.length > 0 && "@work:col-start-2 @work:row-span-2 @work:row-start-1")}>
                  {rest.length > 0 ? (
                    rest.map((line, index) => (
                      <span key={`${String(index)}:${line}`} dir="auto" className={cn(pageSide, "block text-body text-creator-fg-muted tabular-nums")}>
                        {ltrIslands(line)}
                      </span>
                    ))
                  ) : (
                    // No line of the creator's own: the address, as a tile shows it.
                    <span className={cn(pageSide, "block truncate text-body text-creator-fg-muted")}>
                      <bdi dir="ltr">{linkDestination(block.url)}</bdi>
                    </span>
                  )}
                  {block.affiliate ? <AdLabel className="justify-self-start text-creator-fg-muted" /> : null}
                </span>
              </span>
              {block.badge ? (
                <span dir="auto" className={cn(pageSide, "shrink-0 rounded-full bg-creator-accent px-2 py-0.5 text-caption font-semibold text-creator-accent-fg")}>
                  {block.badge}
                </span>
              ) : null}
              <Icon icon={ArrowUpRight} size="sm" className="shrink-0" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The hero's opening links on a page with the list look (ADR 0094, audit item 1): the highlighted link stays the
 * filled tile, the page's one loud action; every other link becomes a small outlined button with its glyph and its
 * title, two to a row from 360 px (`@phone`), one under the other below it. A link that says more than its title (an
 * advertisement with its "Anzeige" label, a badge, a discount code) stays the tile that says it all (`TextLink`): a
 * small button would drop what the visitor must read. The order of the links (and so the tab order) is the section's:
 * the booking stays first.
 */
export function HeroLinkPair({
  section,
  linkStyle,
  preview = false,
  afterPrimary,
}: {
  section: PosterSection;
  linkStyle: CreatorButtonStyle;
  preview?: boolean | undefined;
  afterPrimary?: ReactNode;
}) {
  const parts: ReactNode[] = [];
  let quiet: BlockOf<"link">[] = [];
  const flush = () => {
    if (quiet.length === 0) return;
    const first = quiet[0];
    parts.push(
      <div key={`pair-${first?.id ?? ""}`} data-hero-pair className="grid min-w-0 grid-cols-1 gap-3 @phone:grid-cols-2">
        {quiet.map((block) => (
          <a
            key={block.id}
            href={block.url}
            data-block={block.id}
            data-block-ids={preview ? block.id : undefined}
            {...aiMark(block)}
            className={cn(
              "inline-flex min-h-touch-target min-w-0 items-center justify-center gap-2 rounded-creator-button border border-creator-line-strong px-3 text-body font-semibold",
              pressable,
              "motion-reduce:transition-none motion-reduce:after:transition-none",
            )}
          >
            <LinkGlyph glyph={linkGlyph(block.url, block.icon)} size="sm" className="shrink-0" />
            <span dir="auto" className="min-w-0 break-words">
              {block.title}
            </span>
          </a>
        ))}
      </div>,
    );
    quiet = [];
  };
  for (const item of section.items) {
    if (item.kind !== "block" || item.block.type !== "link") continue;
    const block = item.block;
    if (block.highlight || block.affiliate || block.badge || block.code !== undefined) {
      flush();
      parts.push(
        <div key={block.id} className="contents" data-block={block.id} data-block-ids={preview ? block.id : undefined} {...aiMark(block)}>
          <TextLink block={block} style={linkStyle} />
        </div>,
      );
      if (block.highlight && afterPrimary) parts.push(<Fragment key={`after-${block.id}`}>{afterPrimary}</Fragment>);
    } else quiet.push(block);
  }
  flush();
  return <div className="grid min-w-0 grid-cols-1 gap-3">{parts}</div>;
}
