"use client";

import { Button, cn, Icon, IconButton, icons, Skeleton } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";

import { formatWeekday } from "@/features/bookings/format";
import { weekOf, weekStart } from "@/features/bookings/week";
import { addDays, dayIn, formatterIn, startOfDayIn, type Day } from "@/lib/time/zoned";

import { weekGrid, type CellKind, type GridDay } from "./agenda";
import { useBookings } from "./context";
import { STATUS_LOOK } from "./look-icons";
import { errorCode, type BookingRow, type BusySpan, type CalendarData } from "./types";
import { statusWord } from "./ui";

/*
 * Übersicht's week (ADR 0110 §14): a read-only `TimeGrid` in 15-minute rows, from `md` in landscape and from `lg`. It
 * tells hours, breaks, closed time, time off, holidays, busy time and bookings apart by a fill step, the hatch (closed
 * time, built from tokens in packages/tokens) and a word in every cell, never by tint: the console's greys only (ADR
 * 0062), and the words still there in forced colours. A booking is a button that opens its detail.
 */

/** Each kind's fill: one step of the console's greys, the hatch for closed time, borders that survive forced colours. */
const CELL_LOOK: Readonly<Record<CellKind, string>> = {
  open: "bg-surface",
  break: "bg-canvas-muted",
  closed: "bg-canvas-muted hatch",
  timeOff: "bg-pressed hatch",
  holiday: "bg-hover hatch",
  busy: "bg-pressed",
};

const ROW_MINUTES = 15;

/** A legend swatch, the same fill as its cells. */
function Swatch({ look }: { look: string }) {
  return <span aria-hidden className={cn("inline-block size-icon-sm shrink-0 rounded-xs border border-line", look)} />;
}

export function WeekView({ anchor, onAnchor }: { anchor: Day; onAnchor: (day: Day) => void }) {
  const t = useTranslations("app.bookings.week");
  const tHoliday = useTranslations("app.bookings.holidays");
  const tStatus = useTranslations("booking.status");
  const { client, state, zone, locale, version, now, open } = useBookings();
  const titleId = useId();
  const start = weekStart(locale);
  const days = useMemo(() => weekOf(anchor, start), [anchor, start]);
  const [calendar, setCalendar] = useState<CalendarData | null>(null);
  const [rows, setRows] = useState<{ key: string; items: BookingRow[]; busy: BusySpan[] } | null>(null);
  // The week whose read failed: a new week or version reads again without a reset.
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const first = days[0] ?? anchor;
  const last = days[6] ?? anchor;
  const key = `${first}:${String(version)}:${String(attempt)}`;
  const failed = failedKey === key;
  const holidayRegion = state?.settings.holidayRegion ?? null;
  const allDay = state?.settings.busyAllDay ?? true;

  useEffect(() => {
    if (!client) return undefined;
    let live = true;
    const from = startOfDayIn(zone, first).toISOString();
    const to = startOfDayIn(zone, addDays(last, 1)).toISOString();
    // While the database has no connected calendars yet, a week has no busy times; any other failure is the week's.
    const busyTimes = client.busy(from, to).catch((error: unknown): BusySpan[] => {
      if (errorCode(error) === "unavailable") return [];
      throw error;
    });
    Promise.all([client.calendar(), client.span(from, to), busyTimes]).then(
      ([nextCalendar, items, busy]) => {
        if (!live) return;
        setCalendar(nextCalendar);
        setRows({ key, items, busy });
      },
      () => {
        if (live) setFailedKey(key);
      },
    );
    return () => {
      live = false;
    };
  }, [client, zone, first, last, key]);

  const grid = useMemo(() => {
    if (!calendar || !rows) return null;
    // All-day times show only while they block their days, as the slots count them.
    const busy = rows.busy.filter((span) => allDay || !span.allDay).map((span) => ({ from: span.start, to: span.end }));
    return weekGrid({ days, zone, holidayRegion, calendar, bookings: rows.items, busy });
  }, [calendar, rows, days, zone, holidayRegion, allDay]);
  const today = dayIn(zone, new Date(now));
  const range = formatterIn(locale, "UTC", { day: "numeric", month: "long" }).formatRange(new Date(`${first}T12:00:00Z`), new Date(`${last}T12:00:00Z`));
  const cellWord = (kind: CellKind, label: string | null) => {
    if (kind === "holiday" && label) return `${t("cells.holiday")}: ${tHoliday(label)}`;
    if (kind === "timeOff" && label) return `${t("cells.timeOff")}: ${label}`;
    return t(`cells.${kind}`);
  };
  const time = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

  return (
    // From `md` in landscape and from `lg` (ADR 0110 §14); phones and tablets in portrait read the agenda alone.
    <section aria-labelledby={titleId} data-week-view className="hidden min-w-0 gap-3 md:landscape:grid lg:grid">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={titleId} className="me-auto text-body font-semibold">
          {t("title")} <span className="font-regular text-fg-secondary">{range}</span>
        </h2>
        <Button size="sm" variant="secondary" onClick={() => onAnchor(today)} disabled={days.includes(today)}>
          {t("thisWeek")}
        </Button>
        <IconButton icon={icons.previous} label={t("previous")} onClick={() => onAnchor(addDays(first, -7))} />
        <IconButton icon={icons.next} label={t("next")} onClick={() => onAnchor(addDays(first, 7))} />
      </div>
      {/* The legend: the same fills and words as the cells. */}
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it */}
      <ul role="list" aria-label={t("legend")} className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-fg-secondary">
        {(["open", "break", "closed", "timeOff", "holiday", "busy"] as const).map((kind) => (
          <li key={kind} className="flex items-center gap-2">
            <Swatch look={CELL_LOOK[kind]} />
            {t(`cells.${kind}`)}
          </li>
        ))}
        <li className="flex items-center gap-2">
          <Swatch look="bg-fg" />
          {t("booking")}
        </li>
        <li className="flex items-center gap-2">
          <Swatch look="border-emphasis border-dashed border-fg bg-surface" />
          {tStatus("requested")}
        </li>
      </ul>
      {failed ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-4">
          <p className="me-auto text-small text-fg-secondary">{t("failed")}</p>
          <Button size="sm" variant="secondary" icon={icons.refresh} onClick={() => setAttempt((count) => count + 1)}>
            {t("retry")}
          </Button>
        </div>
      ) : !grid ? (
        <Skeleton className="w-full rounded-lg" style={{ height: "calc(var(--spacing-3) * 44)" }} />
      ) : (
        <Grid days={grid.days} from={grid.from} to={grid.to} today={today} cellWord={cellWord} time={time} onOpen={(id) => open({ kind: "detail", id })} />
      )}
    </section>
  );
}

/** The week as one CSS grid: the hours down the start, one column per day, 15 minutes a row. */
function Grid({
  days: gridDays,
  from,
  to,
  today: current,
  cellWord: word,
  time: clock,
  onOpen,
}: {
  days: GridDay[];
  from: number;
  to: number;
  today: Day;
  cellWord: (kind: CellKind, label: string | null) => string;
  time: (minutes: number) => string;
  onOpen: (id: string) => void;
}) {
  const tHoliday = useTranslations("app.bookings.holidays");
  const tStatus = useTranslations("booking.status");
  const { locale } = useBookings();
  const count = Math.max(1, Math.ceil((to - from) / ROW_MINUTES));
  const rowOf = (minutes: number) => 2 + Math.floor((Math.max(from, minutes) - from) / ROW_MINUTES);
  const endRowOf = (minutes: number) => 2 + Math.ceil((Math.min(to, minutes) - from) / ROW_MINUTES);
  const place = (column: number, startMinute: number, endMinute: number): CSSProperties => ({
    gridColumn: column,
    gridRow: `${String(rowOf(startMinute))} / ${String(Math.max(rowOf(startMinute) + 1, endRowOf(endMinute)))}`,
  });
  const hours = Array.from({ length: Math.ceil((to - from) / 60) }, (_, index) => from + index * 60);
  return (
    <div
      data-time-grid
      className="grid min-w-0 overflow-hidden rounded-lg border border-line bg-surface"
      style={{ gridTemplateColumns: "auto repeat(7, minmax(0, 1fr))", gridTemplateRows: `auto repeat(${String(count)}, var(--spacing-3))` }}
    >
      <div aria-hidden className="bg-surface" style={{ gridColumn: 1, gridRow: `1 / ${String(count + 2)}` }} />
      {hours.map((hour) => (
        <div aria-hidden key={hour} className="px-2 text-caption text-fg-tertiary tabular-nums" style={{ gridColumn: 1, gridRow: `${String(rowOf(hour))} / span 4` }}>
          {clock(hour)}
        </div>
      ))}
      {gridDays.map((day, index) => {
        const column = index + 2;
        const holiday = day.holiday ? tHoliday(day.holiday.name) : null;
        return (
          <div key={day.day} role="group" aria-label={formatterIn(locale, "UTC", { weekday: "long", day: "numeric", month: "long" }).format(new Date(`${day.day}T12:00:00Z`))} className="contents">
            <div
              className={cn("grid gap-0.5 border-s border-line bg-surface px-2 py-2 text-caption", day.day === current ? "font-semibold text-fg" : "text-fg-secondary")}
              style={{ gridColumn: column, gridRow: 1 }}
            >
              <span aria-hidden>
                {formatWeekday(locale, day.day)} {Number(day.day.slice(8))}
              </span>
              {holiday ? <span className="truncate font-regular">{holiday}</span> : null}
            </div>
            {day.cells
              .filter((cell) => cell.end > from && cell.start < to)
              .map((cell) => (
                <div
                  key={`${cell.kind}-${String(cell.start)}`}
                  data-cell={cell.kind}
                  className={cn("min-h-0 overflow-hidden border-s border-t border-line px-1 text-caption text-fg-secondary", CELL_LOOK[cell.kind])}
                  style={place(column, cell.start, cell.end)}
                >
                  {/* The word first; the times only for screen readers (the axis shows them). */}
                  <span className="line-clamp-2">{word(cell.kind, cell.label)}</span>
                  <span className="sr-only">
                    {" "}
                    {clock(Math.max(cell.start, from))}–{clock(Math.min(cell.end, to))}
                  </span>
                </div>
              ))}
            {day.bookings.map((booking) => {
              const look = STATUS_LOOK[booking.row.status];
              const request = booking.row.status === "requested" || booking.row.status === "pending_code";
              return (
                <button
                  key={booking.row.id}
                  type="button"
                  data-grid-booking={booking.row.id}
                  onClick={() => onOpen(booking.row.id)}
                  className={cn(
                    "m-0.5 grid min-h-0 content-start overflow-hidden rounded-xs px-1 text-start text-caption focus-visible:focus-ring",
                    request ? "border-emphasis border-dashed border-fg bg-surface text-fg" : "border border-fg bg-fg text-fg-inverse",
                  )}
                  style={place(column, booking.start, booking.end)}
                >
                  <span className="flex min-w-0 items-center gap-1 font-semibold">
                    <Icon icon={look.icon} size="xs" className="shrink-0" />
                    <span className="truncate">{booking.row.visitorName ?? booking.row.serviceTitle}</span>
                  </span>
                  <span className="truncate">
                    {clock(booking.start)} · {tStatus(statusWord(booking.row.status))}
                  </span>
                  <span className="sr-only">
                    {" "}
                    {booking.row.serviceTitle}, {clock(booking.start)}–{clock(booking.end)}
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
