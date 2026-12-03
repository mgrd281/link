"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { cx } from "../shared/cx";
import type { EventsFoldClasses } from "./events-classes";

/** One date of the list, drawn where the page is rendered (`./events.tsx`), with its month ("2026-12"). */
export interface EventRowNode {
  key: string;
  month: string;
  node: ReactNode;
}

/**
 * Dates grouped by month behind tabs ("All" first, so nothing is hidden by default or without JS).
 * ARIA tabs: arrow keys move (mirrored in RTL), Home/End jump, focus follows selection. The rows come
 * drawn; the island only chooses which of them show.
 *
 * A long list (`fold`, ADR 0096) folds its All view: the first `fold.shown` rows, then a native
 * `<details>` with the rest. Its words and chevron (`summary`) and its class lists (`classes`) come made
 * from the page (./events.tsx), so the island carries neither; a list that does not fold gets none of the
 * three, so its page carries none of them in its flight data. A month shows every row of that month. The
 * panel is drawn anew for each tab, so the All view comes back with its fold closed.
 */
export function EventTabsIsland({
  months,
  rows,
  fold,
  summary,
  classes,
}: {
  months: string[];
  rows: EventRowNode[];
  fold?: { shown: number } | null | undefined;
  summary?: ReactNode;
  classes?: EventsFoldClasses | undefined;
}) {
  const t = useTranslations("creator");
  const locale = useLocale();
  const isRtl = locale === "ar";
  const baseId = useId();
  const tabs = ["all", ...months];
  const [selected, setSelected] = useState("all");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "short", year: "2-digit", timeZone: "UTC" });
  const visible = selected === "all" ? rows : rows.filter((row) => row.month === selected);
  // Folds only with its class lists at hand: without them every row of the view shows.
  const shown = fold && classes && selected === "all" ? fold.shown : visible.length;
  const list = (part: EventRowNode[], className: string, start?: number) => (
    <ol start={start} className={className}>
      {part.map((row) => (
        <li key={row.key}>{row.node}</li>
      ))}
    </ol>
  );

  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = isRtl ? "ArrowLeft" : "ArrowRight";
    const previous = isRtl ? "ArrowRight" : "ArrowLeft";
    let target: number | null = null;
    if (event.key === next) target = (index + 1) % tabs.length;
    else if (event.key === previous) target = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = tabs.length - 1;
    if (target === null) return;
    event.preventDefault();
    setSelected(tabs[target] ?? "all");
    refs.current[target]?.focus();
  };

  return (
    <div className="grid gap-3">
      <div className="-mx-creator-gutter overflow-x-auto px-creator-gutter @prose:mx-0 @prose:px-0">
        <div role="tablist" aria-label={t("filterMonths")} className="flex w-max gap-2">
          {tabs.map((tab, index) => {
            const isSelected = tab === selected;
            return (
              <button
                key={tab}
                ref={(node) => {
                  refs.current[index] = node;
                }}
                type="button"
                role="tab"
                id={`${baseId}-tab-${tab}`}
                aria-selected={isSelected}
                aria-controls={`${baseId}-panel`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setSelected(tab)}
                onKeyDown={(event) => move(event, index)}
                className={cx(
                  "inline-flex h-control-sm shrink-0 items-center rounded-full px-4 text-small font-semibold uppercase transition-colors duration-micro focus-visible:focus-ring",
                  isSelected ? "bg-creator-accent text-creator-accent-fg" : "bg-creator-surface-2 text-creator-fg hover:bg-creator-surface",
                )}
              >
                {tab === "all" ? t("allDates") : monthLabel.format(new Date(`${tab}-01T12:00:00Z`))}
              </button>
            );
          })}
        </div>
      </div>
      <div key={selected} role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${selected}`} tabIndex={0} className="rounded-creator-card focus-visible:focus-ring">
        {list(visible.slice(0, shown), "grid gap-2")}
        {classes && shown < visible.length ? (
          <details className={classes.details}>
            <summary className={classes.summary}>{summary}</summary>
            {list(visible.slice(shown), classes.rest, shown + 1)}
          </details>
        ) : null}
      </div>
    </div>
  );
}
