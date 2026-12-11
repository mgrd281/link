"use client";

import type { FeedShow, FeedView } from "@linkyo/blocks/event-feeds";
import { Badge, Switch } from "@linkyo/ui";
import { useFormatter, useTranslations } from "next-intl";
import { Fragment, useId } from "react";

/**
 * A connected artist's shows in the events form (ADR 0104, spec §3.2): every upcoming show the feed lists, in date
 * order, each with a switch that puts it on the page or leaves it off (`feed.hidden`). A show the creator also typed
 * in themselves is marked "Doppelt" and has no switch: the own one is shown. The switch is named by the row's own
 * visible date and place, then "auf deiner Seite zeigen" (WCAG 2.5.3, label in name), a hidden part of its name only.
 * A new show on the page (`fresh`: ADR 0104, "Follow-up: new shows") is marked "Neu"; the mark describes the switch
 * (aria-describedby), so its name stays the same.
 */

type Kind = "shown" | "hidden" | "duplicate";

const DAY = { day: "numeric", month: "short", timeZone: "UTC" } as const;

/** Date, then time (none first): the order visitors see. */
const byTime = (a: FeedShow, b: FeedShow): number => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? "");

const NONE: ReadonlySet<string> = new Set();

export function FeedRows({ view, onToggle, fresh = NONE }: { view: FeedView; onToggle: (id: string, hide: boolean) => void; fresh?: ReadonlySet<string> }) {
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
        <FeedRow key={show.id} show={show} kind={kind} fresh={kind === "shown" && fresh.has(show.id)} onToggle={onToggle} />
      ))}
    </ul>
  );
}

function FeedRow({ show, kind, fresh, onToggle }: { show: FeedShow; kind: Kind; fresh: boolean; onToggle: (id: string, hide: boolean) => void }) {
  const t = useTranslations("app.feeds");
  const format = useFormatter();
  const id = useId();
  const day = format.dateTime(new Date(`${show.date}T12:00:00Z`), DAY);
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
            aria-describedby={fresh ? `${id}-fresh` : undefined}
          />
        </>
      )}
    </li>
  );
}
