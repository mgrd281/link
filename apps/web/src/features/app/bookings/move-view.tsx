"use client";

import { Banner, Button, Calendar, cn, IconButton, icons, Skeleton, TimeSlotGroup, type TimeSlotPeriod } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";

import { formatMonth, formatOffset, formatTime, formatWeekday, listComma, zoneLabel } from "@/features/bookings/format";
import { groupSlots, slotEngine, type AvailabilityRows, type Slot, type SlotEngine } from "@/features/bookings/slots";
import { weekOf, weekStart } from "@/features/bookings/week";
import { addDays, dayIn, formatterIn, offsetMinutes, wallToInstant, type Day } from "@/lib/time/zoned";

import { SwitchRow } from "../switch-row";

import { useBookings } from "./context";
import type { BookingDetail, OwnerWarning } from "./types";
import { dayWords, weekdayWords } from "./ui";
import { useBookingWords } from "./words";

/*
 * "Verschieben", pushed inside the detail (ADR 0110 §14): step 2 of the visitor's flow in the console tone — a week of
 * days, the kit's `TimeSlotGroup` with the live times of the account's calendar without this booking itself, the zone
 * line and the visitor's own time. "Datum wählen" expands the kit `Calendar` inline (no second sheet: ADR 0061's
 * sheet-stack risk); Back closes it first, then the view. The owner's own rules (§5): times outside the hours come
 * behind "Auch außerhalb meiner Zeiten" and are saved after their warning.
 */

const STEP_MINUTES = 15;

/**
 * The engine for a week and the day after it: "Auch außerhalb meiner Zeiten" also offers the last evening of the week,
 * and an appointment that starts then may end on the next day (an option takes at most eight hours).
 */
const readTo = (to: Day): Day => addDays(to, 1);
export const weekEngine = (rows: AvailabilityRows, from: Day, to: Day): SlotEngine => slotEngine(rows, { fromDay: from, toDay: readTo(to) });

/** Every quarter of an hour of a day that is still to come and collides with nothing; `except` are times shown already. */
export function outsideStarts(engine: SlotEngine | null, { optionId, day, zone, now, except }: { optionId: string; day: Day; zone: string; now: Date; except: ReadonlySet<string> }): string[] {
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  const out: string[] = [];
  for (let minute = 0; minute < 1440; minute += STEP_MINUTES) {
    const wall = wallToInstant(zone, year, month, date, Math.floor(minute / 60), minute % 60);
    if (wall.status === "gap") continue;
    const instant = wall.status === "overlap" ? wall.earlier : wall.instant;
    const iso = instant.toISOString();
    if (instant.getTime() <= now.getTime() || except.has(iso)) continue;
    // Only the overlap and the buffers are hard (§5): those times are never offered.
    const problems = engine ? engine.problems(optionId, instant, now) : [];
    if (!problems.includes("taken") && !problems.includes("option")) out.push(iso);
  }
  return out;
}

interface Loaded {
  key: string;
  rows: AvailabilityRows | null;
}

export function MoveView({
  detail,
  choice,
  onChoice,
  warnings,
  dateOpen,
  onDateOpen,
}: {
  detail: BookingDetail;
  choice: string | null;
  onChoice: (start: string) => void;
  warnings: OwnerWarning[] | null;
  dateOpen: boolean;
  onDateOpen: (open: boolean) => void;
}) {
  const t = useTranslations("app.bookings.move");
  const tFlow = useTranslations("booking.flow");
  const words = useBookingWords();
  const { client, zone, locale, now: clock } = useBookings();
  const calendarId = useId();
  const first = weekStart(locale);
  const now = useMemo(() => new Date(clock), [clock]);
  const today = dayIn(zone, now);
  const bookedDay = dayIn(zone, new Date(detail.startsAt));
  const [day, setDay] = useState<Day>(bookedDay > today ? bookedDay : today);
  const [month, setMonth] = useState(day.slice(0, 7));
  const [outside, setOutside] = useState(false);
  const week = useMemo(() => weekOf(day, first), [day, first]);
  const from = week[0] ?? day;
  const to = week[6] ?? day;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [monthLoaded, setMonthLoaded] = useState<Loaded | null>(null);
  // The week whose read failed (with its attempt), so a new week or "Erneut versuchen" starts clean.
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const failed = failedKey === `${from}:${String(attempt)}`;
  const optionId = detail.optionId;
  const name = words.name(detail);

  // The week's calendar without this booking (the slot engine's input), read again for every week shown.
  useEffect(() => {
    if (!client) return undefined;
    let live = true;
    client.times(detail.id, from, readTo(to)).then(
      (rows) => {
        if (live) setLoaded({ key: from, rows });
      },
      () => {
        if (live) setFailedKey(`${from}:${String(attempt)}`);
      },
    );
    return () => {
      live = false;
    };
  }, [client, detail.id, from, to, attempt]);

  // The month for "Datum wählen", only while it is open (at most 31 days a read).
  const monthFirst = `${month}-01`;
  const monthLast = addDays(`${nextMonth(month)}-01`, -1);
  useEffect(() => {
    if (!client || !dateOpen) return undefined;
    let live = true;
    client.times(detail.id, monthFirst, monthLast).then(
      (rows) => {
        if (live) setMonthLoaded({ key: month, rows });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [client, dateOpen, detail.id, month, monthFirst, monthLast]);

  const ready = loaded?.key === from;
  const engine = useMemo(() => (ready && loaded.rows ? weekEngine(loaded.rows, from, to) : null), [ready, loaded, from, to]);
  const struck = useStruckWords(loaded?.rows);
  const days = useMemo(() => (engine && optionId ? engine.days(optionId, now) : null), [engine, optionId, now]);
  const monthDays = useMemo(() => {
    if (!monthLoaded?.rows || monthLoaded.key !== month || !optionId) return null;
    return slotEngine(monthLoaded.rows, { fromDay: monthFirst, toDay: monthLast }).days(optionId, now);
  }, [monthLoaded, month, optionId, monthFirst, monthLast, now]);

  const current = days?.find((entry) => entry.day === day);
  // Its own time is no move: it is left out.
  const slots = (current?.slots ?? []).filter((slot) => slot.start !== new Date(detail.startsAt).toISOString());
  const outsideSlots = useMemo(() => {
    if (!outside || !optionId || !ready) return [];
    const except = new Set([...slots.map((slot) => slot.start), new Date(detail.startsAt).toISOString()]);
    return outsideStarts(engine, { optionId, day, zone, now, except }).map((start) => ({ start, label: formatTime(locale, zone, new Date(start)) }));
  }, [outside, optionId, ready, slots, day, zone, now, detail.startsAt, engine, locale]);

  const periods: TimeSlotPeriod[] = (() => {
    const grouped = groupSlots(slots);
    const label = (slot: Slot) => `${formatTime(locale, zone, new Date(slot.start))}${slot.repeated ? ` (${formatOffset(slot.offsetMinutes)})` : ""}`;
    return (["morning", "afternoon", "evening"] as const)
      .filter((period) => grouped[period].length > 0)
      .map((period) => ({ label: tFlow(period), slots: grouped[period].map((slot) => ({ value: slot.start, label: label(slot) })) }));
  })();

  const stateOf = (entry: Day) => days?.find((item) => item.day === entry)?.state ?? "closed";
  /**
   * What a day's button says after the weekday and the number it shows: its month and whether it has times. Its name
   * starts with the visible words, so a voice command can name it (WCAG 2.5.3), as the visitor's day row does.
   */
  const dayRest = (entry: Day) => {
    const month = formatterIn(locale, "UTC", { month: "long" }).format(new Date(`${entry}T12:00:00Z`));
    if (entry < today) return `${month}${listComma(locale)}${t("past")}`;
    const state = stateOf(entry);
    const count = days?.find((item) => item.day === entry)?.slots.length ?? 0;
    return `${month}${listComma(locale)}${state === "open" ? t("free", { count }) : state === "full" ? struck.full : t("closed")}`;
  };
  const range = formatterIn(locale, "UTC", { day: "numeric", month: "long" }).formatRange(new Date(`${from}T12:00:00Z`), new Date(`${to}T12:00:00Z`));
  const sample = choice ? new Date(choice) : new Date(`${day}T12:00:00Z`);
  const visitorZone = detail.visitorTimeZone && offsetMinutes(detail.visitorTimeZone, sample) !== offsetMinutes(zone, sample) ? detail.visitorTimeZone : null;
  const weekdays = weekdayWords(locale);

  return (
    <div className="grid grid-cols-1 gap-5" data-move-view>
      <p className="text-small text-fg-secondary">{t("now", { time: words.when(detail) })}</p>

      {/* The week: its range, the arrows and "Datum wählen"; then its seven days, each a toggle. */}
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="me-auto text-body font-semibold">{range}</p>
          <IconButton icon={icons.previous} label={tFlow("previousWeek")} aria-disabled={from <= today ? true : undefined} onClick={() => setDay(addDays(from, -7) < today ? today : addDays(from, -7))} />
          <IconButton icon={icons.next} label={tFlow("nextWeek")} onClick={() => setDay(addDays(from, 7))} />
          <Button
            size="sm"
            variant={dateOpen ? "primary" : "secondary"}
            icon={icons.event}
            aria-expanded={dateOpen}
            aria-controls={calendarId}
            onClick={() => {
              setMonth(day.slice(0, 7));
              onDateOpen(!dateOpen);
            }}
          >
            {tFlow("chooseDate")}
          </Button>
        </div>
        {dateOpen ? (
          <div id={calendarId} className="rounded-lg border border-line p-3" data-move-calendar>
            <Calendar
              month={month}
              monthLabel={formatMonth(locale, monthFirst)}
              weekStart={first}
              weekdays={weekdays.short}
              weekdayNames={weekdays.long}
              hrefFor={(entry) => `?day=${entry}`}
              dayLabel={(entry, state) => `${dayWords(locale, entry, true)}${state.unavailable ? `, ${state.unavailable}` : ""}`}
              unavailable={(entry) => {
                if (outside || !monthDays) return undefined;
                const found = monthDays.find((item) => item.day === entry);
                return found && found.state !== "open" ? (found.state === "full" ? struck.full : t("closed")) : undefined;
              }}
              selected={day}
              today={today}
              min={today}
              max={addDays(today, 366)}
              onSelect={(entry) => {
                setDay(entry);
                onChoice("");
                onDateOpen(false);
              }}
              onMonthChange={(next) => setMonth(next)}
              previous={{ label: tFlow("previousMonth"), href: "?month=previous" }}
              next={{ label: tFlow("nextMonth"), href: "?month=next" }}
              legend={struck.legend}
            />
          </div>
        ) : null}
        {/*
          Seven days a finger can tell apart: 44 px wide each. Below 360 px they do not fit beside each other, so the row
          scrolls (as the visitor's date strip does), with room around it for the focus ring; from 360 px, seven columns.
        */}
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it */}
        <ul role="list" className="-m-1 flex snap-x scroll-px-1 gap-0.5 overflow-x-auto p-1 xs:m-0 xs:grid xs:grid-cols-7 xs:overflow-visible xs:p-0 sm:gap-1" aria-label={t("days")} data-move-days>
          {week.map((entry) => {
            const past = entry < today;
            const state = stateOf(entry);
            return (
              <li key={entry} className="min-w-touch-target flex-1 shrink-0 snap-start xs:min-w-0">
                <button
                  type="button"
                  aria-pressed={entry === day}
                  aria-disabled={past ? true : undefined}
                  onClick={() => {
                    if (past) return;
                    setDay(entry);
                    onChoice("");
                  }}
                  className={cn(
                    // Relative: the words for screen readers stay inside the day, never past the sheet's edge.
                    "relative grid min-h-touch-target w-full place-items-center gap-0.5 rounded-md border border-line px-0.5 py-1 text-caption transition-colors duration-micro focus-visible:focus-ring",
                    // Forced colours drop the fill: the chosen day keeps a frame of its own there (SA-4).
                    "aria-pressed:border-fg aria-pressed:bg-fg aria-pressed:text-fg-inverse forced-colors:aria-pressed:outline",
                    past ? "text-fg-disabled" : "hover:bg-hover",
                  )}
                >
                  <span>{formatWeekday(locale, entry)}</span>
                  <span className={cn("text-small font-semibold tabular-nums", (past || (ready && state !== "open" && !outside)) && "line-through")}>
                    {Number(entry.slice(8))}
                    <span className="sr-only"> {dayRest(entry)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="grid gap-1 text-small text-fg-secondary">
        <p>{t("zone", { zone: zoneLabel(locale, zone, sample) })}</p>
        {visitorZone ? (
          <p data-visitor-zone>
            {choice
              ? t("theirTime", { name, time: formatTime(locale, visitorZone, new Date(choice)), zone: zoneLabel(locale, visitorZone, sample) })
              : t("theirZone", { name, zone: zoneLabel(locale, visitorZone, sample) })}
          </p>
        ) : null}
      </div>

      {warnings && warnings.length > 0 ? (
        <Banner status="warning" title={t("warningsTitle")}>
          <p>{words.warningsText(warnings)}</p>
          <p>{t("warningsBody")}</p>
        </Banner>
      ) : null}

      {!optionId ? (
        <Banner status="warning" title={t("optionGone")} />
      ) : failed ? (
        <div className="grid justify-items-start gap-2">
          <p className="text-small text-fg-secondary">{tFlow("slotsFailed")}</p>
          <Button size="sm" variant="secondary" icon={icons.refresh} onClick={() => setAttempt((count) => count + 1)}>
            {tFlow("retry")}
          </Button>
        </div>
      ) : !ready ? (
        <div className="grid gap-2" aria-busy>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : (
        <div className="grid gap-4">
          <WhyNoTimes rows={loaded.rows} />
          {periods.length > 0 ? (
            <TimeSlotGroup name="move-times" legend={t("times", { day: dayWords(locale, day, true) })} periods={periods} value={choice ?? ""} onChange={onChoice} />
          ) : (
            <p className="text-small text-fg-secondary">{t("noTimes")}</p>
          )}
          <SwitchRow label={t("outside")} description={t("outsideHint")} checked={outside} onChecked={setOutside} />
          {outside ? (
            outsideSlots.length > 0 ? (
              <TimeSlotGroup
                name="move-times-outside"
                legend={t("outsideTimes")}
                periods={[{ label: t("outsideTimes"), slots: outsideSlots.map((slot) => ({ value: slot.start, label: slot.label })) }]}
                hideLegend
                value={choice ?? ""}
                onChange={onChoice}
              />
            ) : (
              <p className="text-small text-fg-secondary">{t("noTimes")}</p>
            )
          ) : null}
        </div>
      )}
    </div>
  );
}

/** Why the week has no times at all, when they are not simply taken: it could not be read, or a calendar was not. */
export function WhyNoTimes({ rows }: { rows: AvailabilityRows | null }) {
  const t = useTranslations("app.bookings.move");
  const reason = rows === null ? "noCalendar" : rows.busyClosed ? "calendarUnread" : null;
  return reason ? (
    <p className="text-small text-fg-secondary" data-no-times={reason}>
      {t(reason)}
    </p>
  ) : null;
}

/**
 * What a struck-through day says, and the legend under the month: booked out or closed; only that no time is free while
 * a calendar that was not read closes every time, as nobody has booked the days out then.
 */
export function useStruckWords(rows: AvailabilityRows | null | undefined): { full: string; legend: string } {
  const t = useTranslations("app.bookings.move");
  const tFlow = useTranslations("booking.flow");
  const none = t("free", { count: 0 });
  return rows?.busyClosed ? { full: none, legend: none } : { full: t("full"), legend: tFlow("legend") };
}

/** "2026-12" → "2027-01". */
function nextMonth(month: string): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  return number === 12 ? `${String(year + 1)}-01` : `${String(year)}-${String(number + 1).padStart(2, "0")}`;
}
