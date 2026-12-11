"use client";

import type { FeedShow, FeedView } from "@linkyo/blocks/event-feeds";
import type { EventFeedProvider } from "@linkyo/blocks/rules";
import { Badge, Switch } from "@linkyo/ui";
import { useFormatter, useTranslations } from "next-intl";
import { Fragment, useId, type ReactNode } from "react";

import { feedText } from "./feed-messages";

/**
 * A connected artist's shows in the events form (ADR 0104, spec §3.2): every upcoming show the feed lists, in date
 * order, each with a switch that puts it on the page or leaves it off (`feed.hidden`). A show the creator also typed
 * in themselves is marked "Doppelt" and has no switch: the own one is shown. The switch is named by the row's own
 * visible date and place, then "auf deiner Seite zeigen" (WCAG 2.5.3, label in name), a hidden part of its name only.
 * A new show on the page (`fresh`: ADR 0104, "Follow-up: new shows") is marked "Neu"; the mark describes the switch
 * (aria-describedby), so its name stays the same.
 *
 * A show the provider listed as not on sale or as rescheduled (`providerStatus`: ADR 0104, follow-up "An offsale
 * state") gets a note in the provider's words: "not on sale when last checked", and, only for a shown row whose show
 * the page visitors get shows now (`onPage`), that the page links to it without promising tickets; "rescheduled, the date
 * here is the new one", or, for a duplicate whose own entry has another day (FeedView.ownDates), that the own entry
 * still has that day. The note describes the switch too (aria-describedby), never names it.
 */

type Kind = "shown" | "hidden" | "duplicate";

const DAY = { day: "numeric", month: "short", timeZone: "UTC" } as const;
/**
 * The own entry's day in a note, with the month written out: a short month can end in a full stop ("3. Dez."), and the
 * day closes the note's sentence.
 */
const NOTE_DAY = { day: "numeric", month: "long", timeZone: "UTC" } as const;
/** The same with the year, when the own entry's year is not the show's: else "moved to 20 Dec" beside "still 20 December". */
const NOTE_DAY_YEAR = { ...NOTE_DAY, year: "numeric" } as const;

/** Date, then time (none first): the order visitors see. */
const byTime = (a: FeedShow, b: FeedShow): number => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? "");

const NONE: ReadonlySet<string> = new Set();

interface FeedRowsProps {
  view: FeedView;
  /** The feed's provider: the notes name it. */
  provider: EventFeedProvider;
  /**
   * The synced shows the page visitors get shows now (`shownOnPage` in ./feed-panel: the live block holds the feed, the
   * page is not paused, the feed is not stale or gone). Only a shown row among them says what the page does with it.
   */
  onPage: ReadonlySet<string>;
  onToggle: (id: string, hide: boolean) => void;
  fresh?: ReadonlySet<string>;
}

export function FeedRows({ view, provider, onPage, onToggle, fresh = NONE }: FeedRowsProps) {
  const rows: { show: FeedShow; kind: Kind }[] = [
    ...view.shown.map((show) => ({ show, kind: "shown" as const })),
    ...view.hidden.map((show) => ({ show, kind: "hidden" as const })),
    ...view.duplicates.map((show) => ({ show, kind: "duplicate" as const })),
  ].sort((a, b) => byTime(a.show, b.show));
  if (rows.length === 0) return null;
  return (
    // Safari (VoiceOver) drops the list semantics of a <ul> without bullets unless the role is set.
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- see above
    <ul role="list" className="overflow-hidden rounded-lg border border-line">
      {rows.map(({ show, kind }) => (
        <FeedRow
          key={show.id}
          show={show}
          kind={kind}
          provider={provider}
          onPage={kind === "shown" && onPage.has(show.id)}
          ownDate={kind === "duplicate" ? view.ownDates?.get(show.id) : undefined}
          fresh={kind === "shown" && fresh.has(show.id)}
          onToggle={onToggle}
        />
      ))}
    </ul>
  );
}

interface FeedRowProps {
  show: FeedShow;
  kind: Kind;
  provider: EventFeedProvider;
  /** A shown row whose show the page visitors get shows now. */
  onPage: boolean;
  /** The own entry's day, for a duplicate whose own entry has another one (FeedView.ownDates). */
  ownDate: string | undefined;
  fresh: boolean;
  onToggle: (id: string, hide: boolean) => void;
}

function FeedRow({ show, kind, provider, onPage, ownDate, fresh, onToggle }: FeedRowProps) {
  const t = useTranslations("app.feeds");
  const format = useFormatter();
  const id = useId();
  const dayOf = (date: string, style: typeof DAY | typeof NOTE_DAY | typeof NOTE_DAY_YEAR = DAY): string => format.dateTime(new Date(`${date}T12:00:00Z`), style);
  const day = dayOf(show.date);
  let note: ReactNode = null;
  if (show.providerStatus === "offsale") {
    const promise = onPage ? feedText(t, "offsaleOnPage", { provider }) : null;
    note = promise === null ? feedText(t, "offsaleRow", { provider }) : <>{feedText(t, "offsaleRow", { provider })} {promise}</>;
  } else if (show.providerStatus === "rescheduled") {
    note = ownDate !== undefined && ownDate !== show.date ? feedText(t, "rescheduledOwnDate", { provider, date: dayOf(ownDate, ownDate.slice(0, 4) === show.date.slice(0, 4) ? NOTE_DAY : NOTE_DAY_YEAR) }) : feedText(t, "rescheduledRow", { provider });
  }
  const described = [fresh ? `${id}-fresh` : null, note === null ? null : `${id}-note`].filter((part) => part !== null).join(" ");
  // Names, cities and venues are the provider's words in their own script: each keeps its direction.
  const place = [show.name, show.city, show.venue, show.time].flatMap((part) => (part?.trim() ? [part.trim()] : []));
  return (
    <li className="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0">
      <span id={`${id}-day`} className="min-w-12 shrink-0 text-small font-semibold tabular-nums">
        {day}
      </span>
      <span className="grid min-w-0 flex-1 gap-1">
        <span id={`${id}-place`} className="text-small text-fg">
          {place.map((part, index) => (
            <Fragment key={index}>
              {index > 0 ? " · " : null}
              <bdi dir="auto">{part}</bdi>
            </Fragment>
          ))}
        </span>
        {fresh ? (
          <span className="flex">
            <Badge id={`${id}-fresh`} size="sm" tone="primary">
              {t("fresh")}
            </Badge>
          </span>
        ) : null}
        {kind === "hidden" ? <span className="text-small font-regular text-fg-secondary">{t("hiddenRow")}</span> : null}
        {kind === "duplicate" ? (
          <span className="flex flex-wrap items-center gap-2">
            <Badge size="sm">{t("duplicate")}</Badge>
            <span className="text-small font-regular text-fg-secondary">{t("duplicateNote")}</span>
          </span>
        ) : null}
        {note === null ? null : (
          <span id={`${id}-note`} className="text-small font-regular text-fg-secondary">
            {note}
          </span>
        )}
      </span>
      {kind === "duplicate" ? null : (
        <>
          {/* Only a part of the switch's name: `hidden` keeps it out of the list's text (a screen reader would read it
              once as text and again as the switch), and aria-labelledby still reads it. */}
          <span id={`${id}-on`} hidden>
            {t("showOnPage")}
          </span>
          <Switch
            checked={kind === "shown"}
            onCheckedChange={(on) => onToggle(show.id, !on)}
            aria-labelledby={`${id}-day ${id}-place ${id}-on`}
            aria-describedby={described === "" ? undefined : described}
          />
        </>
      )}
    </li>
  );
}
