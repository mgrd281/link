import type { BlockOf } from "@linkyo/blocks";
import { cn, Icon } from "@linkyo/ui";
import { ChevronDown, Ticket } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { useCreatorFormat } from "../shared/creator-kit";
import { eventsFoldChevron, eventsFoldClasses } from "./events-classes";
import { foldAt } from "./events-fold";
import { EventTabsIsland, type EventRowNode } from "./events-island";
import { displayStyle, pageSide, pressable } from "./styles";

type EventItem = BlockOf<"events">["items"][number];

/** Sold-out dates are not links (nothing to do); everything else leads to tickets. */
function EventLink({ href, className, children }: { href: string | null; className: string; children: ReactNode }) {
  return href ? (
    <a href={href} className={className}>
      {children}
    </a>
  ) : (
    <div className={className}>{children}</div>
  );
}

function EventRow({ event, surface }: { event: EventItem; surface: string }) {
  const t = useTranslations("creator");
  const locale = useLocale();
  const f = useCreatorFormat(locale);
  const soldOut = event.status === "soldout";
  const place = event.name ? `${event.city} · ${event.venue}` : event.venue;
  return (
    <EventLink href={soldOut ? null : event.url} className={cn("flex items-center gap-4 rounded-creator-card p-3", surface, !soldOut && pressable)}>
      <time dateTime={event.date} className="grid size-16 shrink-0 content-center justify-items-center gap-1 rounded-md bg-creator-bg leading-none">
        <span className="font-creator-display text-h2 leading-none" style={displayStyle}>
          {f.date(event.date, { day: "2-digit" })}
        </span>
        <span className="text-caption font-semibold text-creator-fg-muted uppercase">{f.date(event.date, { month: "short" })}</span>
      </time>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span dir="auto" className={cn(pageSide, "line-clamp-2 text-body-lg leading-snug font-semibold", soldOut && "text-creator-fg-muted line-through")}>{event.name ?? event.city}</span>
        <span dir="auto" className={cn(pageSide, "truncate text-small text-creator-fg-muted")}>
          {place}
          {event.time ? ` · ${event.time}` : null}
        </span>
        {event.status === "few" || soldOut ? (
          <span className={cn("text-caption font-semibold tracking-wide uppercase", soldOut ? "text-creator-fg-muted" : "text-creator-accent-text")}>
            {soldOut ? t("soldOut") : t("fewLeft")}
          </span>
        ) : null}
      </span>
      {soldOut ? null : (
        <span className="grid size-control-md shrink-0 place-items-center rounded-full bg-creator-accent text-creator-accent-fg">
          <Icon icon={Ticket} size="sm" label={t("tickets")} />
        </span>
      )}
    </EventLink>
  );
}

const monthKey = (iso: string): string => iso.slice(0, 7);

/** Dates as an ordered list; `start` numbers a list that goes on from an earlier one. */
function DateList({ rows, start, className = "grid gap-2" }: { rows: EventRowNode[]; start?: number | undefined; className?: string | undefined }) {
  return (
    <ol start={start} className={className}>
      {rows.map((row) => (
        <li key={row.key}>{row.node}</li>
      ))}
    </ol>
  );
}

/**
 * Dates grouped by month behind tabs ("All" first, so nothing is hidden by default or without JS).
 * Each date is drawn here, on the server for a public page; with dates in two or more months the
 * tabs are a client island (`./events-island.tsx`) that chooses which rows show (ADR 0008).
 *
 * A long list folds (ADR 0096, `./events-fold.ts`): from 13 dates the first 10 show and the rest wait in
 * a native `<details>`, so every date stays reachable without script. With one month the fold is drawn
 * here; with several the island folds its All view, with the words, the chevron and the class lists made
 * here. The dashboard's preview never folds (`fold={false}`): it is inert, so a fold there could never
 * open, and the show being edited might sit behind it. Rows are keyed by position: a matinee and an
 * evening show in one city share date and city.
 *
 * The rows come already trimmed to the shows that have not ended (ADR 0097, `blocksShownNow` in the renderer), so
 * the tabs are the months of upcoming shows only, and the fold counts those. Each date is a `<time dateTime>`, and
 * the list, in whichever form, sits in one `<div data-events="">` (no class, a single block child: nothing moves).
 */
export function EventTabs({ items, surface, fold = true }: { items: EventItem[]; surface: string; fold?: boolean }) {
  const t = useTranslations("creator");
  const months = [...new Set(items.map((item) => monthKey(item.date)))].sort();
  const rows = items.map((event, index) => ({ key: String(index), month: monthKey(event.date), node: <EventRow event={event} surface={surface} /> }));
  const shown = fold ? foldAt(items.length) : null;
  const summary =
    shown === null ? null : (
      <>
        {t("events.showAll", { count: items.length })}
        <Icon icon={ChevronDown} size="sm" className={eventsFoldChevron} />
      </>
    );
  // The fold's words and class lists travel to the island only when it folds: a page whose dates span two months
  // and fold nowhere carries none of them in its flight data.
  const list =
    months.length >= 2 ? (
      shown === null ? (
        <EventTabsIsland months={months} rows={rows} />
      ) : (
        <EventTabsIsland months={months} rows={rows} fold={{ shown }} summary={summary} classes={eventsFoldClasses} />
      )
    ) : shown === null ? (
      <DateList rows={rows} />
    ) : (
      <div>
        <DateList rows={rows.slice(0, shown)} />
        <details className={eventsFoldClasses.details}>
          <summary className={eventsFoldClasses.summary}>{summary}</summary>
          <DateList rows={rows.slice(shown)} start={shown + 1} className={eventsFoldClasses.rest} />
        </details>
      </div>
    );
  // One mark around whatever is drawn (ADR 0097): tests and the picture baseline find a page's date list by it.
  return <div data-events="">{list}</div>;
}
