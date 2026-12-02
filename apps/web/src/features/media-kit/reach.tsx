import type { MediaKitReach } from "@linkyo/blocks";
import { cn, Icon } from "@linkyo/ui";
import { ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";

import { displayStyle, pageSide } from "@/features/directions/poster/styles";
import { PlatformGlyph, platformName } from "@/features/directions/shared/creator-kit";

import { compact, COMPACT_FROM, compactParts, figureRuns, type KitLocale } from "./format";
import { REACH_SIDE_BY_SIDE, type ReachView } from "./view";

/** A reach figure: the creator's display face, large; on paper one size. */
const FIGURE = "font-creator-display leading-none text-h1 @prose:text-display-sm @work:text-display print:text-h2";
/** Its unit ("K", "Tsd.", "ألف", "Mio."): the body face, set smaller beside the digits. */
const UNIT = "font-creator-body text-h3 font-semibold normal-case tracking-normal whitespace-nowrap @work:text-h2 print:text-title";

/**
 * Reach (ADR 0095): one cell per account, grouped ("Elijah Buchan", "BUCHAN"), columns by count (`gridColumns`).
 * Each cell is a link to the profile where its number can be checked, named by what it shows (the platform, the
 * handle, the figure, what is counted, a second number, a note), never by an `aria-label` that would drop part
 * of it. Subgrid keeps handles, figures, metrics and notes on the same lines across a row. Two small groups stand
 * side by side from layout.work and on paper. The owner sees an account still without its number as a dashed
 * "Number to come" cell; brands never do.
 */
export function KitReach({ reach, locale }: { reach: ReachView; locale: KitLocale }) {
  return (
    <div className={cn("grid min-w-0 gap-8 print:gap-4", reach.sideBySide && REACH_SIDE_BY_SIDE)}>
      {reach.groups.map((group) => (
        <div key={group.title ?? ""} className="grid min-w-0 content-start gap-3 print:gap-1">
          {group.title ? (
            <h3 className="text-small font-semibold text-creator-fg-muted">
              <bdi dir="auto">{group.title}</bdi>
            </h3>
          ) : null}
          <ul className={cn("grid gap-x-3 gap-y-0 @work:gap-x-6 print:gap-x-6", group.columns)}>
            {group.items.map((account) => (
              <ReachCell key={account.id} account={account} locale={locale} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * A handle with places to wrap after its "_" and "." ("@elijah_" / "buchan"), so a narrow cell breaks it at its own
 * seams; only a part still too long for the cell breaks anywhere (`wrap-anywhere`).
 */
function handleParts(handle: string): ReactNode {
  const parts = handle.split(/(?<=[_.])/);
  if (parts.length === 1) return handle;
  // The parts never change order for a given handle, so their place is their key.
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? <wbr /> : null}
      {part}
    </Fragment>
  ));
}

function ReachCell({ account, locale }: { account: MediaKitReach; locale: KitLocale }) {
  const t = useTranslations("mediaKit");
  const thousands = t("units.thousands");
  const pending = account.value === undefined;
  const inner = (
    <>
      <span className="flex min-w-0 items-center gap-2 text-small text-creator-fg-muted">
        <PlatformGlyph platform={account.platform} size="sm" className="shrink-0 text-creator-fg" />
        <span className="sr-only">{platformName(account.platform)}</span>
        <bdi dir="ltr" className="min-w-0 wrap-anywhere">
          {handleParts(account.handle)}
        </bdi>
        {/* The arrow says "check it there": an account still without its number (the owner's view) has nothing to check. */}
        {account.url && !pending ? (
          <Icon
            icon={ArrowUpRight}
            size="sm"
            className="ms-auto shrink-0 text-creator-accent-text transition-colors duration-micro group-hover:text-creator-fg motion-reduce:transition-none print:hidden"
          />
        ) : null}
      </span>
      {account.value === undefined ? (
        <span className="mt-2 text-title font-semibold text-creator-fg-muted print:mt-1">{t("fill.number")}</span>
      ) : (
        <data data-kit-figure value={String(account.value)} className={cn("mt-2 flex flex-wrap items-baseline print:mt-1", FIGURE)} style={displayStyle}>
          {figureRuns(compactParts(account.value, locale, thousands)).map((run, index) =>
            run.kind === "number" ? (
              <span key={index} className="whitespace-nowrap">
                {run.text}
              </span>
            ) : run.kind === "unit" ? (
              <span key={index} className={UNIT}>
                {run.text}
              </span>
            ) : (
              run.text
            ),
          )}
        </data>
      )}
      <span className="mt-2 text-small font-medium print:mt-1">
        {t(`metric.${account.metric}`)}
        {/* The dot stays with the metric before it (a no-break space): a narrow cell wraps after it, never before. */}
        {/* `count` picks the Arabic noun's form after a figure written exactly ("4,350 إعجابًا"); a short one ends in its unit
            ("2.5 مليون إعجاب"), read as a round hundred. German and English ignore it. */}
        {account.extra ? (
          <span className="text-creator-fg-muted">{`\u00A0· ${t(`extra.${account.extra.metric}`, { value: compact(account.extra.value, locale, thousands), count: account.extra.value < COMPACT_FROM ? account.extra.value : 100 })}`}</span>
        ) : null}
      </span>
      {account.note ? (
        <span dir="auto" className={cn(pageSide, "mt-1 text-caption text-creator-fg-muted")}>
          {account.note}
        </span>
      ) : null}
    </>
  );
  const box = "row-span-4 grid grid-rows-subgrid py-4 @work:py-5 print:py-2";
  return (
    <li
      data-kit-reach={account.id}
      className={cn(
        "row-span-4 grid min-w-0 grid-rows-subgrid print:break-inside-avoid",
        // A hairline above each figure, as above each row of the kit: the section ends on its last figure, not a line.
        pending ? "rounded-creator-card border border-dashed border-creator-line-strong px-4" : "border-t border-creator-line",
      )}
    >
      {account.url ? (
        <a href={account.url} className={cn("group rounded-xs focus-visible:focus-ring", box)}>
          {inner}
        </a>
      ) : (
        <div className={box}>{inner}</div>
      )}
    </li>
  );
}
