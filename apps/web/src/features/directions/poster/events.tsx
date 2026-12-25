import type { BlockOf } from "@linkyo/blocks";
import { promisesTickets } from "@linkyo/blocks/feed-source";
import { FEED_PROVIDER_NAMES, feedKey } from "@linkyo/blocks/rules";
import { cn, Icon, icons, ticketIcon } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { useCreatorFormat } from "../shared/creator-kit";
import { eventsFoldChevron, eventsFoldClasses } from "./events-classes";
import { foldAt } from "./events-fold";
import { EventTabsIsland, type EventRowNode } from "./events-island";
import { displayStyle, pageSide, pressable } from "./styles";

type EventItem = BlockOf<"events">["items"][number];

/**
 * Sold-out dates are not links (nothing to do); everything else leads to the show's page. A row that promises tickets
 * (promisesTickets) carries the ticket badge; a synced show the provider listed as not on sale keeps its link with a
 * neutral arrow named "Details" instead, and the page says nothing about stock or a sale date (ADR 0104, follow-up
 * "An offsale state").
 */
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
        <span dir="auto" className={cn(pageSide, "truncate text-small text-creator-fg-muted")}>{place}</span>
        {/* The hour on a line of its own, which wraps rather than being cut (programme D4 item 2). A span, not a second
            <time>: the date above is the one machines read, and one <time> stands for one show. */}
        {event.time ? (
          <span data-event-time="" className="text-small text-creator-fg-muted tabular-nums">
            {f.date(event.date, { weekday: "short" })} · {event.time}
          </span>
        ) : null}
        {event.status === "few" || soldOut ? (
          <span className={cn("text-caption font-semibold tracking-wide uppercase", soldOut ? "text-creator-fg-muted" : "text-creator-accent-text")}>
            {soldOut ? t("soldOut") : t("fewLeft")}
          </span>
        ) : null}
      </span>
      {soldOut ? null : promisesTickets(event) ? (
        <span className="grid size-control-md shrink-0 place-items-center rounded-full bg-creator-accent text-creator-accent-fg">
          <Icon icon={ticketIcon} size="sm" label={t("tickets")} />
        </span>
      ) : (
        <span className="grid size-control-md shrink-0 place-items-center rounded-full border border-creator-line-strong text-creator-fg">
          <Icon icon={icons.external} size="sm" label={t("events.details")} />
        </span>
      )}
    </EventLink>
  );
}

const monthKey = (iso: string): string => iso.slice(0, 7);

/**
 * A row's key: `<provider>:<show id>` for a synced show, `own:<index>` for an own one. A merge never lists one show
 * twice; should a list ever do so anyway, the repeat is keyed by its position (`seen` holds the keys given so far),
 * so keys stay unique.
 */
function rowKey(item: EventItem, index: number, seen: Set<string>): string {
  const synced = item.source === undefined ? null : feedKey(item.source);
  if (synced === null || seen.has(synced)) return `own:${String(index)}`;
  seen.add(synced);
  return synced;
}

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
 * open, and the show being edited might sit behind it.
 *
 * Rows are keyed by where they come from, never by date and city (a matinee and an evening show in one city share
 * both): a synced show by its provider's show id (`ticketmaster:<id>`, ADR 0104), an own show by its position
 * (`own:<index>`). The same keys reach the island.
 *
 * The rows come already trimmed to the shows that have not ended (ADR 0097, `blocksShownNow` in the renderer), so
 * the tabs are the months of upcoming shows only, and the fold counts those. Each date is a `<time dateTime>`, and
 * the list, in whichever form, sits in one `<div data-events="">` (no class: nothing moves).
 *
 * Tour dates (ADR 0104): when a row came from a connected artist (an item with `source`, set only by the merge on the
 * server or in the dashboard's preview), one line under the list, or under the island, names the provider: text in
 * the creator's colours, no logo and no link. It is drawn here, outside the island, so it adds no script, and a list
 * of own dates only has none.
 */
export function EventTabs({ items, surface, fold = true }: { items: EventItem[]; surface: string; fold?: boolean }) {
  const t = useTranslations("creator");
  const months = [...new Set(items.map((item) => monthKey(item.date)))].sort();
  const seen = new Set<string>();
  const rows = items.map((event, index) => ({ key: rowKey(event, index, seen), month: monthKey(event.date), node: <EventRow event={event} surface={surface} /> }));
  const provider = items.find((item) => item.source !== undefined)?.source?.provider;
  const shown = fold ? foldAt(items.length) : null;
  const summary =
    shown === null ? null : (
      <>
        {t("events.showAll", { count: items.length })}
        <Icon icon={icons.expand} size="sm" className={eventsFoldChevron} />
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
  // One mark around whatever is drawn (ADR 0097): tests and the picture baseline find a page's date list by it. Without
  // a synced row the list is its only child, as before: a second child, even an empty one, would move the island's
  // ids (useId follows the tree) and change every page's markup.
  if (provider === undefined) return <div data-events="">{list}</div>;
  return (
    <div data-events="">
      {list}
      <p className="mt-2 text-start text-caption text-creator-fg-muted">{t.rich("events.feedSource", { name: FEED_PROVIDER_NAMES[provider], bdi: (chunks) => <bdi>{chunks}</bdi> })}</p>
    </div>
  );
}
