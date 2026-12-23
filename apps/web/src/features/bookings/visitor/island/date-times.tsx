"use client";

import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";

import { bookingLocale, formatDayMonth, formatOffset, formatTime, formatWeekday, zoneLabel } from "@/features/bookings/format";
import { useEarlyInput } from "@/lib/early-input";
import { addDays, dayIn, formatterIn, offsetMinutes, type IsoWeekday } from "@/lib/time/zoned-core";

import { browserZone, noop } from "./browser";
import { weekDays } from "./month-days";
import { pluralOf, type PluralWords } from "./plural";
import { timeGroups } from "./time-groups";

const MonthSheet = lazy(() => import("./month-sheet"));
const MonthGrid = lazy(() => import("./month-grid"));

/** A day of the strip: its state, and its free times once read. */
export interface StripDay {
  day: string;
  state: "open" | "full" | "closed" | "unknown";
  times: TimeItem[];
}

/** A free time as the slot engine gives it (an instant), formatted here in the zone shown. */
export interface TimeItem {
  start: string;
  repeated: boolean;
}

export interface DateTimesWords {
  previousWeek: string;
  nextWeek: string;
  chooseDate: string;
  nextFree: string;
  legend: string;
  dayOpen: PluralWords;
  dayFull: string;
  dayClosed: string;
  times: string;
  morning: string;
  afternoon: string;
  evening: string;
  noTimes: string;
  slotsFailed: string;
  retry: string;
  loading: string;
  zone: string;
  zoneAlso: string;
  myZone: string;
  next: string;
  chosen: string;
  previousMonth: string;
  nextMonth: string;
  close: string;
  full: string;
  closed: string;
  stepOf: string;
}

export interface DateTimesProps {
  /** `/api/bookings/<username>/slots?option=<id>`: the island's week reads. */
  slotsUrl: string;
  /** The GET form's target and its hidden choices (`/<username>/termin`, service, place, minutes, lang, tz). */
  formAction: string;
  hidden: readonly (readonly [string, string])[];
  /** A day link is this plus the day. */
  dayHref: string;
  /** "Datum wählen" without JavaScript: the month view. */
  monthHref: string;
  lang: "de" | "en" | "ar";
  zone: string;
  remote: boolean;
  tzVisitor: boolean;
  myZoneHref: string | null;
  today: string;
  lastDay: string;
  weekStart: IsoWeekday;
  /**
   * The strip never starts before today (a booking preview): the week of today begins at today, and the way back and
   * a day picked in the month stop there, so no day already over is drawn.
   */
  fromToday?: boolean | undefined;
  week: StripDay[];
  selected: string | null;
  firstFree: string | null;
  failed: boolean;
  /** From `md` (and on `?view=month`): the month as the server drew it, a `<table>` of links. */
  monthTable: ReactNode;
  month: { month: string; unavailable: Record<string, string> };
  /** `?view=month` without JavaScript: the month instead of the strip at every width. */
  monthView: boolean;
  words: DateTimesWords;
  /** The kit's glyphs, drawn by the server. */
  glyphs: { previous: ReactNode; next: ReactNode; check: ReactNode; calendar: ReactNode; forward: ReactNode };
}

/** The same address, for `day`. */
export function onDay(address: string, day: string): string {
  const [path = "", query = ""] = address.split("?");
  const params = new URLSearchParams(query);
  params.set("day", day);
  return `${path}?${params.toString()}`;
}

const plain = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/**
 * Step 2's date row, times and bar (ADR 0110 §8), drawn the same on the server and in the browser: without JavaScript
 * the days are links and the times a GET form with an inline "Weiter". With it, the island keeps the address as days
 * change (one history entry per step), reads a new week from the slots route (`no-store`) behind a still skeleton of
 * the same height, says "Zeiten konnten nicht geladen werden · Erneut versuchen" in place when that read fails (the day
 * links keep working as links), adds the zone line where it says something (§6), and shows the bar once a time is
 * chosen. "Datum wählen" opens the kit `Calendar` in a `Sheet`. From `md` the server's month table stands instead of the
 * strip; the kit's month grid takes its place on the first tap in it (that tap's day or month), so nothing beyond the
 * island loads without one (§19, review of B4 and B6).
 */
export function DateTimes(props: DateTimesProps) {
  const { words, lang, zone, glyphs } = props;
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const visitorZone = useSyncExternalStore(noop, browserZone, () => null);
  // English follows the visitor's region (12 hours in the US): the browser knows it better than a header.
  const locale = useSyncExternalStore(
    noop,
    () => bookingLocale(lang, lang === "en" ? (navigator.language.split("-")[1] ?? null) : null),
    () => bookingLocale(lang, null),
  );
  const [week, setWeek] = useState(props.week);
  const [selected, setSelected] = useState(props.selected);
  const [chosen, setChosen] = useState<string | null>(null);
  const early = useEarlyInput();
  const [state, setState] = useState<"ready" | "loading" | "failed">(props.failed ? "failed" : "ready");
  const [sheet, setSheet] = useState(false);
  const [said, setSaid] = useState("");
  // The kit's month grid, once a tap in the server's table asked for it: its month and what to focus there.
  const [grid, setGrid] = useState<{ month: string; focus: string | null } | null>(null);
  const pending = useRef<string | null>(null);
  const live = useRef<HTMLParagraphElement>(null);

  // A step reached by a choice takes focus at its title and says where it is (§18). Never from someone who was faster
  // than the island and is already choosing a time.
  useEffect(() => {
    if (window.location.search.length > 1 && !document.activeElement?.closest("form")) document.getElementById("flow-title")?.focus();
    if (live.current) live.current.textContent = words.stepOf;
  }, [words.stepOf]);

  // The zone shown: the creator's, or the visitor's with `tz=visitor` (only the browser knows it).
  const shownZone = props.tzVisitor && visitorZone ? visitorZone : zone;
  const sample = new Date(`${selected ?? props.today}T12:00:00Z`);
  const differs = visitorZone !== null && offsetMinutes(visitorZone, sample) !== offsetMinutes(zone, sample);
  const zoneLine = props.remote || differs;
  // The visitor's city in the page's language ("نيويورك") for "= 03:00 in New York (UTC−5)": the names table loads only
  // for a visitor whose zone differs, never with the island; until then, and for a zone outside it, the id's last part.
  const [city, setCity] = useState<{ zone: string; name: string | null } | null>(null);
  useEffect(() => {
    if (!differs) return undefined;
    let current = true;
    void import("@/features/bookings/zone-names").then(({ zoneCity }) => {
      if (current) setCity({ zone: visitorZone, name: zoneCity(visitorZone, lang) });
    });
    return () => {
      current = false;
    };
  }, [differs, visitorZone, lang]);

  const href = (day: string) => `${props.dayHref}${day}`;
  const current = selected ? week.find((item) => item.day === selected) : undefined;
  const longDay = (day: string) => formatterIn(locale, "UTC", { weekday: "long", day: "numeric", month: "long" }).format(new Date(`${day}T12:00:00Z`));
  /** A day and its state in words, around `named` (the whole day, or what a link says after what it shows). */
  const dayState = (item: StripDay, named: string) =>
    item.state === "open"
      ? pluralOf(words.dayOpen, locale, item.times.length).replace("{day}", named)
      : item.state === "unknown"
        ? named
        : (item.state === "full" ? words.dayFull : words.dayClosed).replace("{day}", named);
  const dayName = (item: StripDay) => dayState(item, longDay(item.day));
  /**
   * What a day's link says after the weekday and the number it shows, so its name begins with what is drawn (WCAG 2.5.3,
   * label in name): "Mo. 21" and then "Dezember, 24 freie Zeiten".
   */
  const dayRest = (item: StripDay) => dayState(item, formatterIn(locale, "UTC", { month: "long" }).format(new Date(`${item.day}T12:00:00Z`)));

  // The address names the day; so do the links the server drew for the first one: the header's languages (DG1), the other
  // places and durations, the month's arrows. Without it "90 Min." led back to the first day.
  const keep = (day: string) => {
    window.history.replaceState(window.history.state, "", href(day));
    for (const link of document.querySelectorAll<HTMLAnchorElement>("a[hreflang], a[data-keeps-day]")) link.href = onDay(link.href, day);
  };
  /** An address of the server's for the day it chose, as a link of this island: for the day chosen now. */
  const here = (address: string) => (selected ? onDay(address, selected) : address);
  /** The first day of a week to draw: as given, or today when `fromToday` and it lies before. */
  const weekFrom = (day: string) => (props.fromToday && day < props.today ? props.today : day);

  async function loadWeek(from: string, pick?: string) {
    pending.current = from;
    setState("loading");
    setChosen(null);
    try {
      const response = await fetch(`${props.slotsUrl}&from=${from}&days=7`, { cache: "no-store", headers: { accept: "application/json" } });
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as { days: { day: string; state: StripDay["state"]; slots: TimeItem[] }[] };
      if (pending.current !== from) return;
      const next = body.days.map((item) => ({ day: item.day, state: item.state, times: item.slots.map((slot) => ({ start: slot.start, repeated: slot.repeated })) }));
      setWeek(next);
      const open = pick ?? next.find((item) => item.state === "open")?.day ?? next[0]?.day ?? from;
      setSelected(open);
      keep(open);
      setState("ready");
      const count = next.find((item) => item.day === open)?.times.length ?? 0;
      setSaid(pluralOf(words.dayOpen, locale, count).replace("{day}", longDay(open)));
    } catch {
      if (pending.current !== from) return;
      // The new week's days stay links: without its times, a tap loads the day as a page.
      setWeek(Array.from({ length: 7 }, (_, index) => ({ day: addDays(from, index), state: "unknown" as const, times: [] })));
      setSelected(null);
      setState("failed");
    }
  }

  const pickDay = (event: MouseEvent<HTMLAnchorElement>, item: StripDay) => {
    if (!plain(event) || item.state === "unknown") return;
    event.preventDefault();
    setSelected(item.day);
    setChosen(null);
    setState("ready");
    keep(item.day);
    setSaid(dayName(item));
  };

  const moveWeek = (event: MouseEvent<HTMLAnchorElement>, from: string) => {
    if (!plain(event)) return;
    event.preventDefault();
    void loadWeek(from);
  };

  const pickOther = (day: string) => {
    setSheet(false);
    if (week.some((item) => item.day === day && item.state !== "unknown")) {
      setSelected(day);
      setChosen(null);
      keep(day);
      return;
    }
    void loadWeek(weekFrom(weekDays(day, props.weekStart)[0] ?? day), day);
  };

  const firstDay = week[0]?.day ?? props.today;
  const canBack = firstDay > props.today;
  const canForward = addDays(firstDay, 7) <= props.lastDay;
  const unavailable = week.some((item) => item.state === "full" || item.state === "closed");
  const monthLabel = formatterIn(locale, "UTC", { month: "long", year: "numeric" }).format(new Date(`${week[3]?.day ?? firstDay}T12:00:00Z`));

  const periods = timeGroups(current?.times ?? [], shownZone, locale);
  const dated = (day: string) => `${formatWeekday(locale, day)} ${formatDayMonth(locale, day)}`;

  const chosenAt = chosen ? new Date(chosen) : null;
  const also =
    chosenAt && differs && visitorZone && shownZone === zone
      ? words.zoneAlso
          .replace("{time}", formatTime(locale, visitorZone, chosenAt))
          .replace("{place}", (city?.zone === visitorZone ? city.name : null) ?? (visitorZone.split("/").at(-1) ?? visitorZone).replaceAll("_", " "))
          .replace("{offset}", formatOffset(offsetMinutes(visitorZone, chosenAt)))
      : null;
  const arrow =
    "relative inline-flex size-control-md shrink-0 items-center justify-center rounded-creator-button text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring before:absolute before:-inset-0.5 pointer-coarse:before:-inset-1";
  const link =
    "inline-flex min-h-touch-target items-center gap-1 text-small font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring motion-reduce:transition-none";
  const submit =
    "inline-flex min-h-control-xl shrink-0 items-center justify-center gap-2 rounded-creator-button border border-creator-accent-edge bg-creator-accent px-6 text-body font-semibold text-creator-accent-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring";

  const strip = (
    <div className={props.monthView ? "hidden" : "grid gap-2 md:hidden"} data-booking-strip="">
      <div className="flex items-center justify-between gap-2">
        {canBack ? (
          <a href={href(weekFrom(addDays(firstDay, -7)))} onClick={(event) => moveWeek(event, weekFrom(addDays(firstDay, -7)))} aria-label={words.previousWeek} className={arrow}>
            {glyphs.previous}
          </a>
        ) : (
          <span aria-hidden className="size-control-md" />
        )}
        <p className="text-small font-semibold">{monthLabel}</p>
        {canForward ? (
          <a href={href(addDays(firstDay, 7))} onClick={(event) => moveWeek(event, addDays(firstDay, 7))} aria-label={words.nextWeek} className={arrow}>
            {glyphs.next}
          </a>
        ) : (
          <span aria-hidden className="size-control-md" />
        )}
      </div>
      {/* Five columns below 360 px (the row scrolls, with room for the focus ring on every side, a day snapped to its
          start included), seven from 360 with 2 px gaps; every day at least 44 px. */}
      <ul className="-m-1 flex snap-x scroll-px-1 overflow-x-auto p-1 xs:m-0 xs:gap-0.5 xs:overflow-visible xs:p-0">
        {week.map((item) => {
          const isChosen = item.day === selected;
          const closed = item.state === "full" || item.state === "closed";
          return (
            <li key={item.day} className="shrink-0 basis-1/5 snap-start xs:shrink xs:grow xs:basis-0">
              <a
                href={href(item.day)}
                onClick={(event) => pickDay(event, item)}
                aria-current={isChosen ? "date" : undefined}
                data-day={item.day}
                className={[
                  // Relative: the words for screen readers stay inside the day (and its scrolling row), never past the page's edge.
                  "relative flex min-h-touch-target flex-col items-center justify-center rounded-creator-button border py-1 text-small tabular-nums [--color-focus:var(--creator-fg)] focus-visible:focus-ring",
                  isChosen
                    ? "border-emphasis border-creator-accent-edge bg-creator-accent font-semibold text-creator-accent-fg"
                    : closed
                      ? "border-transparent text-creator-fg-muted"
                      : "border-creator-line hover:border-creator-line-strong",
                ].join(" ")}
              >
                <span className="text-caption">{formatWeekday(locale, item.day)}</span>
                <span className={closed ? "line-through" : undefined}>
                  {String(Number(item.day.slice(8)))}
                  <span className="sr-only"> {dayRest(item)}</span>
                </span>
                <span aria-hidden className="flex h-icon-xs items-center text-caption leading-none">
                  {isChosen ? glyphs.check : closed ? "–" : null}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {/* The legend and the ways to other days share one line where it fits (the first times stay high on a phone). */}
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        {unavailable ? (
          // The dash is a glyph, as beside the kit Calendar's legend: the words alone are read out.
          <p className="text-caption text-creator-fg-muted">
            <span aria-hidden>– </span>
            {words.legend}
          </p>
        ) : null}
        {hydrated ? (
          <button type="button" onClick={() => setSheet(true)} className={link}>
            {glyphs.calendar}
            {words.chooseDate}
          </button>
        ) : (
          <a href={here(props.monthHref)} className={link}>
            {glyphs.calendar}
            {words.chooseDate}
          </a>
        )}
        {props.firstFree && props.firstFree !== selected ? (
          <a href={href(props.firstFree)} className={link}>
            {glyphs.forward}
            {words.nextFree}
          </a>
        ) : null}
      </div>
    </div>
  );

  // A tap on the server's table (from md): its day is chosen here, and the kit grid takes the table's place on that day
  // or the month its arrow names. Without the island, and in `?view=month`, the table's links lead on as pages.
  const openGrid = (event: MouseEvent<HTMLElement>) => {
    const link = (event.target as Element).closest("a");
    if (!link || grid || props.monthView || !plain(event)) return;
    event.preventDefault();
    const day = link.dataset.day;
    if (day) pickOther(day);
    // A key's click (`detail` 0) keeps the focus on the same day or arrow in the grid.
    setGrid({ month: day?.slice(0, 7) ?? new URL(link.href).searchParams.get("month") ?? props.month.month, focus: event.detail ? null : (day ?? link.getAttribute("aria-label")) });
  };

  const month =
    grid && !props.monthView ? (
      <Suspense fallback={props.monthTable}>
        <MonthGrid
          slotsUrl={props.slotsUrl}
          initial={props.month}
          start={grid.month}
          focus={grid.focus}
          locale={locale}
          weekStart={props.weekStart}
          dayHref={props.dayHref}
          monthHref={here(props.monthHref)}
          selected={selected ?? undefined}
          today={props.today}
          lastDay={props.lastDay}
          words={{ previous: words.previousMonth, next: words.nextMonth, legend: words.legend, chosen: words.chosen, full: words.full, closed: words.closed }}
          onPick={pickOther}
        />
      </Suspense>
    ) : (
      props.monthTable
    );

  return (
    <div className="grid gap-4 md:grid-cols-2 md:items-start md:gap-8">
      <p ref={live} aria-live="polite" className="sr-only" />
      {strip}
      {/* The table's own links' clicks (Enter on a link is one too), caught on their way: the grid opens on the first. */}
      <div data-booking-month="" onClickCapture={openGrid} className={props.monthView ? "grid" : "hidden md:grid"}>
        {month}
      </div>
      <div className="grid gap-4">
        <p aria-live="polite" className="sr-only">
          {said}
        </p>
        {/* No tick put back by the browser on the way back here: it goes by the place in the list, and the list may have changed. */}
        <form method="get" action={props.formAction} autoComplete="off" className="grid gap-4" data-booking-times="">
          {props.hidden.map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {selected ? <input type="hidden" name="day" value={selected} /> : null}
          {zoneLine ? (
            <p className="text-small text-creator-fg-muted">
              {words.zone.replace("{zone}", zoneLabel(locale, shownZone, sample))}
              {props.remote && props.myZoneHref && differs && !props.tzVisitor ? (
                <>
                  {" · "}
                  <a href={here(props.myZoneHref)} data-keeps-day className={link}>
                    {words.myZone}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
          {state === "loading" ? (
            <div aria-busy="true" className="grid gap-2" role="status">
              <span className="sr-only">{words.loading}</span>
              {[0, 1, 2].map((row) => (
                <span key={row} className="h-touch-target rounded-creator-button bg-creator-surface-2 motion-safe:animate-pulse" />
              ))}
            </div>
          ) : state === "failed" ? (
            <p role="status" className="flex flex-wrap items-center gap-x-2 text-small">
              <span>{words.slotsFailed}</span>
              <span aria-hidden>·</span>
              {hydrated ? (
                <button type="button" onClick={() => void loadWeek(week[0]?.day ?? props.today)} className={link}>
                  {words.retry}
                </button>
              ) : (
                <a href={selected ? href(selected) : props.monthHref} className={link}>
                  {words.retry}
                </a>
              )}
            </p>
          ) : periods.length > 0 ? (
            <fieldset className="grid min-w-0 gap-4">
              <legend className="sr-only">{words.times}</legend>
              {periods.map((group, index) => (
                <div key={group.day + group.period} role="group" aria-labelledby={`period-${String(index)}`} className="grid gap-1">
                  <p id={`period-${String(index)}`} className="text-caption text-creator-fg-muted">
                    {words[group.period]}
                    {/* A time on another date where the visitor is (tz=visitor) says which. */}
                    {group.day === selected ? null : ` · ${dated(group.day)}`}
                  </p>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {group.slots.map((slot) => (
                      // The chosen look follows the radio itself (`has-checked`), as the kit's TimeSlotGroup draws it.
                      <label
                        key={slot.value}
                        className="group/slot relative flex min-h-touch-target cursor-pointer flex-col items-center justify-center rounded-creator-button border border-creator-line-strong bg-creator-surface px-2 py-1 text-small font-medium tabular-nums transition-colors duration-micro [--color-focus:var(--creator-fg)] not-has-checked:hover:bg-creator-surface-2 has-checked:border-emphasis has-checked:border-creator-accent-edge has-checked:bg-creator-accent has-checked:font-semibold has-checked:text-creator-accent-fg has-focus-visible:focus-ring motion-reduce:transition-none"
                      >
                        <input
                          ref={early(setChosen)}
                          type="radio"
                          name="start"
                          value={slot.value}
                          required
                          checked={slot.value === chosen}
                          onChange={() => setChosen(slot.value)}
                          // The whole time, not a 1 px box: scrolling to the focused radio clears the bar (flow.css).
                          className="absolute inset-0 cursor-pointer opacity-0"
                        />
                        <span className="flex items-center gap-1">
                          <span className="hidden group-has-checked/slot:inline-flex">{glyphs.check}</span>
                          {slot.label}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </fieldset>
          ) : (
            <p className="text-small text-creator-fg-muted">{words.noTimes}</p>
          )}
          {also ? <p className="text-small text-creator-fg-muted">{also}</p> : null}
          {/* Without JavaScript the form ends in its own button; with it, the bar takes over once a time is chosen. */}
          {hydrated || periods.length === 0 ? null : (
            <div>
              <button type="submit" className={submit}>
                {words.next}
              </button>
            </div>
          )}
          {hydrated && chosenAt && selected ? (
            // The bar's row is a size token high (`control-xl`, the button's own height) between two `spacing-3`, with the
            // iPhone's safe areas below and at the sides; flow.css gives the page the same room (scroll-padding-bottom).
            <div
              data-booking-bar=""
              className="fixed inset-x-0 bottom-0 layer-sticky border-t border-creator-line bg-creator-bg pt-3 pr-[env(safe-area-inset-right)] pb-[calc(var(--spacing-3)+env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)]"
            >
              <div className="mx-auto flex h-control-xl w-full max-w-creator items-center justify-between gap-3 px-creator-gutter md:max-w-column-wide">
                <p className="min-w-0 text-small font-semibold tabular-nums">{`${dated(dayIn(shownZone, chosenAt))} · ${formatTime(locale, shownZone, chosenAt)}`}</p>
                <button type="submit" className={submit}>
                  {words.next}
                  {glyphs.forward}
                </button>
              </div>
            </div>
          ) : null}
        </form>
      </div>
      {sheet ? (
        <Suspense fallback={null}>
          <MonthSheet
            open={sheet}
            onClose={() => setSheet(false)}
            locale={locale}
            weekStart={props.weekStart}
            slotsUrl={props.slotsUrl}
            today={props.today}
            lastDay={props.lastDay}
            selected={selected ?? props.today}
            dayHref={props.dayHref}
            words={{ title: words.chooseDate, previous: words.previousMonth, next: words.nextMonth, close: words.close, chosen: words.chosen, full: words.full, closed: words.closed, legend: words.legend }}
            onPick={pickOther}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
