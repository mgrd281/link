"use client";

import { Direction } from "radix-ui";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";

import { Icon } from "./icon";
import { icons } from "./icons";
import { calendarMove, clampDay, isCalendarKey, monthOfDay, monthWeeks, shiftMonth, weekdayOrder, type CalendarDay, type CalendarMonth, type Weekday } from "./lib/days";
import { cn } from "./lib/cn";

/** What a day is, for its accessible name. */
export interface CalendarDayState {
  /** The word that says why it cannot be chosen ("ausgebucht", "geschlossen"); undefined when it can. */
  unavailable: string | undefined;
  today: boolean;
  selected: boolean;
}

/** A month arrow: its words and the address it leads to without JavaScript. */
export interface CalendarMonthLink {
  label: string;
  href: string;
}

export interface CalendarProps {
  /** The month shown (`YYYY-MM`). */
  month: CalendarMonth;
  /** The month's name with its year ("Dezember 2026"), formatted by the caller (pinned Gregorian, Latin digits). */
  monthLabel: string;
  /** The first day of the week (apps/web `weekStart(locale)`): Monday in German, Saturday in Egyptian Arabic. */
  weekStart: Weekday;
  /**
   * The weekday heads, Monday first (ISO order; the calendar puts them in the week's order): `short` in German and
   * English ("Mo"), `narrow` in Arabic ("ن"), whose short form is the whole name.
   */
  weekdays: readonly string[];
  /** The full weekday names, Monday first, read by screen readers for each column. */
  weekdayNames: readonly string[];
  /** Each day's link without JavaScript (`?day=2027-03-28`): the calendar is a table of links on the server. */
  hrefFor: (day: CalendarDay) => string;
  /** Each day's accessible name ("Montag, 21. Dezember, 6 freie Zeiten" / "…, ausgebucht"), formatted by the caller. */
  dayLabel: (day: CalendarDay, state: CalendarDayState) => string;
  /** The number drawn in a day (Latin digits by default). */
  dayNumber?: ((day: CalendarDay) => string) | undefined;
  /** Why a day cannot be chosen, in one word ("ausgebucht", "geschlossen"); undefined for a day that can. */
  unavailable?: ((day: CalendarDay) => string | undefined) | undefined;
  /** The chosen day: `aria-current="date"`, a check glyph and a 2 px frame on the fill. */
  selected?: CalendarDay | undefined;
  /** Today, in the zone the caller means: a bold number and a dot under it, no frame (its word is in `dayLabel`). */
  today?: CalendarDay | undefined;
  /** The first and last day that can be reached; days outside are drawn as plain numbers. */
  min?: CalendarDay | undefined;
  max?: CalendarDay | undefined;
  /** With JavaScript, a day's link is taken over (the address stays the caller's business). */
  onSelect?: ((day: CalendarDay) => void) | undefined;
  /**
   * With JavaScript, the month arrows and PageUp/PageDown change the month in place (the caller holds `month`).
   * Without it the arrows are plain links and the keys stay within the month.
   */
  onMonthChange?: ((month: CalendarMonth) => void) | undefined;
  /** The month arrows; an arrow left out is not drawn (its place is kept, so nothing moves). */
  previous?: CalendarMonthLink | undefined;
  next?: CalendarMonthLink | undefined;
  /** One line under the grid that explains the en dash ("ausgebucht oder geschlossen"); drawn after a dash. */
  legend?: string | undefined;
  /** "creator": on a creator's page, in the creator's roles (ADR 0127). */
  tone?: "default" | "creator" | undefined;
  /** The page's direction when it is not the root's (`Direction.Provider`). */
  dir?: "ltr" | "rtl" | undefined;
  className?: string | undefined;
}

const noop = () => () => undefined;
/** False on the server and while hydrating, true afterwards: the grid's semantics come only with its keyboard model. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/**
 * A month as a date grid (WAI-ARIA APG, ADR 0110 §8 and §18; ADR 0127, D2.2).
 *
 * On the server and without JavaScript it is a plain `<table>` whose days are links (`hrefFor`), so the month works
 * everywhere and a search engine or a screen reader meets an ordinary table. After hydration, and only then, the
 * table becomes a `grid` with a roving tabindex: one day is in the tab order, the arrows move a day (mirrored in
 * Arabic), up and down a week, Home and End to the ends of the week, PageUp and PageDown a month (with Shift a year),
 * and a month change is announced politely by the month's heading.
 *
 * A day that cannot be chosen stays visible, quiet, with its number struck through and an en dash below it (a glyph,
 * not colour alone) and its word in the accessible name; it is `aria-disabled` and reachable by the keys, as APG asks.
 * The chosen day is the accent fill with a 2 px frame and a check glyph; today has a bold number and a dot under it
 * (ADR 0110 §18), never a frame, so only the choice is framed.
 * In the creator tone it takes the creator's roles: the accent and its text, `creator-accent-edge` for the frame
 * (the creator's text colour where the accent is faint on the surface), `creator-fg-muted` for unavailable days.
 * Forced colours keep the frames, the strike, the dash and the check.
 */
export function Calendar(props: CalendarProps) {
  const hydrated = useHydrated();
  return <CalendarView {...props} interactive={hydrated} />;
}

/** The calendar as drawn: `interactive` adds the grid semantics and the keyboard model (exported for its tests). */
export function CalendarView({
  month,
  monthLabel,
  weekStart,
  weekdays,
  weekdayNames,
  hrefFor,
  dayLabel,
  dayNumber = (day) => String(Number(day.slice(8, 10))),
  unavailable = () => undefined,
  selected,
  today,
  min,
  max,
  onSelect,
  onMonthChange,
  previous,
  next,
  legend,
  tone = "default",
  dir,
  className,
  interactive,
}: CalendarProps & { interactive: boolean }) {
  const pageDir = Direction.useDirection();
  const rtl = (dir ?? pageDir) === "rtl";
  const creator = tone === "creator";
  const headingId = useId();
  const tableRef = useRef<HTMLTableElement>(null);
  const [focused, setFocused] = useState<CalendarDay | undefined>(undefined);
  /** Set by a key, so the focus follows the roving day once it is drawn (a month change draws a new table). */
  const moveFocus = useRef(false);

  const weeks = monthWeeks(month, weekStart);
  const order = weekdayOrder(weekStart);
  const inRange = (day: CalendarDay) => (min === undefined || day >= min) && (max === undefined || day <= max);
  const days = weeks.flat().filter((day): day is CalendarDay => day !== null && inRange(day));
  const choosable = (day: CalendarDay) => unavailable(day) === undefined;
  // The one day in the tab order: the focused one, else the chosen one, today, the first that can be chosen, the first.
  const roving =
    [focused, selected, today].find((day) => day !== undefined && monthOfDay(day) === month && inRange(day)) ?? days.find(choosable) ?? days[0];

  useEffect(() => {
    if (!moveFocus.current || roving === undefined) return;
    moveFocus.current = false;
    tableRef.current?.querySelector<HTMLElement>(`[data-day="${roving}"]`)?.focus();
  }, [roving, month]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const from = event.currentTarget.dataset.day;
    if (!from) return;
    if (event.key === " ") {
      // Space chooses, as Enter does on a link.
      event.preventDefault();
      event.currentTarget.click();
      return;
    }
    if (!isCalendarKey(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    let target = clampDay(calendarMove(from, event.key, { rtl, weekStart, shiftKey: event.shiftKey }), min, max);
    const targetMonth = monthOfDay(target);
    if (targetMonth !== month) {
      // Without a month to change to, the keys stay within the month shown.
      if (!onMonthChange) target = from;
      else onMonthChange(targetMonth);
    }
    moveFocus.current = true;
    setFocused(target);
    if (target === from) tableRef.current?.querySelector<HTMLElement>(`[data-day="${from}"]`)?.focus();
  };

  const choose = (day: CalendarDay) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (!onSelect || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setFocused(day);
    onSelect(day);
  };

  const monthArrow = (link: CalendarMonthLink | undefined, step: -1 | 1) => {
    const icon = step < 0 ? icons.previous : icons.next;
    const frame = cn(
      "relative inline-flex size-control-md shrink-0 items-center justify-center",
      creator ? "rounded-creator-button text-creator-fg [--color-focus:var(--creator-fg)]" : "rounded-md text-fg",
      // 44 px on touch: the box plus an invisible extension.
      "before:absolute before:-inset-0.5 pointer-coarse:before:-inset-1",
    );
    if (!link) return <span aria-hidden className={frame} />;
    return (
      <a
        href={link.href}
        aria-label={link.label}
        onClick={(event) => {
          if (!onMonthChange || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onMonthChange(shiftMonth(month, step));
        }}
        className={cn(
          frame,
          "border transition-colors duration-micro motion-reduce:transition-none focus-visible:focus-ring",
          creator ? "border-creator-line-strong hover:bg-creator-surface-2" : "border-line-input hover:bg-hover",
        )}
      >
        {/* Chevrons are directional: they mirror in Arabic by themselves (Icon). */}
        <Icon icon={icon} size="sm" />
      </a>
    );
  };

  return (
    <div className={cn("grid min-w-0 gap-3", creator ? "text-creator-fg" : "text-fg", className)}>
      <div className="flex items-center gap-2 px-1">
        {/* Names the grid and announces a month change (a live region says nothing on load). */}
        <p id={headingId} aria-live="polite" className="min-w-0 flex-1 truncate px-1 text-body font-semibold">
          {monthLabel}
        </p>
        {monthArrow(previous, -1)}
        {monthArrow(next, 1)}
      </div>
      <table
        ref={tableRef}
        role={interactive ? "grid" : undefined}
        aria-labelledby={headingId}
        // Columns touch (a selected day's frame needs no gap) and rows keep 2 px: seven 44 px days fit a 308 px wide month.
        className="w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-0.5"
      >
        <thead>
          <tr role={interactive ? "row" : undefined}>
            {order.map((weekday) => (
              <th
                key={weekday}
                scope="col"
                role={interactive ? "columnheader" : undefined}
                className={cn("pb-1 text-caption font-medium", creator ? "text-creator-fg-muted" : "text-fg-secondary")}
              >
                {/* The full name is the column's name; the short one is what is drawn. */}
                <span aria-hidden>{weekdays[weekday - 1]}</span>
                <span className="sr-only">{weekdayNames[weekday - 1]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.find(Boolean) ?? "-"} role={interactive ? "row" : undefined}>
              {week.map((day, column) => {
                if (day === null) return <td key={`empty-${String(column)}`} role={interactive ? "gridcell" : undefined} />;
                const word = unavailable(day);
                const isSelected = day === selected;
                const isToday = day === today;
                const reachable = inRange(day);
                const state: CalendarDayState = { unavailable: word, today: isToday, selected: isSelected };
                const shape = cn(
                  "relative flex min-h-touch-target w-full flex-col items-center justify-center gap-0.5 py-1 text-small tabular-nums",
                  creator ? "rounded-creator-card [--color-focus:var(--creator-fg)]" : "rounded-md",
                );
                // Today: a bold number and a dot under it (its word is in the name), no frame: frames are the choice's alone.
                const todayMark = isToday && !isSelected && "font-bold";
                const number = <span className={reachable && word !== undefined ? "line-through" : undefined}>{dayNumber(day)}</span>;
                // One slot under the number: the check of the chosen day, the en dash of a day that cannot be chosen, or
                // today's dot (a glyph, so forced colours keep it).
                const mark = isSelected ? (
                  <Icon icon={icons.confirm} size="xs" strong />
                ) : word !== undefined ? (
                  <span aria-hidden className="text-caption leading-none">
                    –
                  </span>
                ) : isToday ? (
                  <span aria-hidden data-today className="h-icon-xs text-caption leading-none font-bold">
                    •
                  </span>
                ) : (
                  <span aria-hidden className="h-icon-xs" />
                );
                const inTabOrder = interactive && day === roving;
                let cell;
                if (!reachable) {
                  cell = (
                    <span className={cn(shape, creator ? "text-creator-fg-muted" : "text-fg-tertiary")}>
                      {number}
                      <span aria-hidden className="h-icon-xs" />
                    </span>
                  );
                } else if (word !== undefined) {
                  // A disabled link: there is nothing to choose. In the grid the keys still reach it (APG).
                  cell = (
                    <span
                      data-day={day}
                      role="link"
                      aria-disabled
                      tabIndex={interactive ? (inTabOrder ? 0 : -1) : undefined}
                      onKeyDown={interactive ? onKeyDown : undefined}
                      aria-label={dayLabel(day, state)}
                      className={cn(shape, "cursor-not-allowed focus-visible:focus-ring", creator ? "text-creator-fg-muted" : "text-fg-secondary", todayMark)}
                    >
                      {number}
                      {mark}
                    </span>
                  );
                } else {
                  cell = (
                    <a
                      data-day={day}
                      href={hrefFor(day)}
                      aria-current={isSelected ? "date" : undefined}
                      aria-label={dayLabel(day, state)}
                      tabIndex={interactive ? (inTabOrder ? 0 : -1) : undefined}
                      onKeyDown={interactive ? onKeyDown : undefined}
                      onClick={choose(day)}
                      className={cn(
                        shape,
                        "transition-colors duration-micro motion-reduce:transition-none focus-visible:focus-ring",
                        isSelected
                          ? creator
                            ? "border-emphasis border-creator-accent-edge bg-creator-accent font-semibold text-creator-accent-fg"
                            : "border-emphasis border-primary bg-selected font-semibold text-selected-fg"
                          : creator
                            ? // A creator's month: a day that can be chosen stands as a hairline tile, as in the week strip,
                              // so it differs from a day already over by more than its colour.
                              "border border-creator-line font-medium text-creator-fg hover:border-creator-line-strong hover:bg-creator-surface-2"
                            : "font-medium text-fg hover:bg-hover",
                        todayMark,
                      )}
                    >
                      {number}
                      {mark}
                    </a>
                  );
                }
                return (
                  <td key={day} role={interactive ? "gridcell" : undefined} aria-selected={interactive && reachable && word === undefined ? isSelected : undefined} className="p-0">
                    {cell}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {legend ? (
        <p className={cn("flex items-baseline gap-2 px-1 text-caption", creator ? "text-creator-fg-muted" : "text-fg-secondary")}>
          <span aria-hidden>–</span>
          {legend}
        </p>
      ) : null}
    </div>
  );
}
