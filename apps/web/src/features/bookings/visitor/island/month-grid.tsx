"use client";

import { Calendar } from "@linkyo/ui";
import { useEffect, useState } from "react";

import { formatLongDay, formatMonth, listComma } from "@/features/bookings/format";
import type { IsoWeekday } from "@/lib/time/zoned-core";

import { shiftMonthOf, weekdayHeads, weekdayNames } from "./month-days";
import { useMonthStates } from "./month";

export interface MonthGridProps {
  slotsUrl: string;
  /** The month the server drew, with its unavailable days. */
  initial: { month: string; unavailable: Record<string, string> };
  /** The month to show first: the tapped day's, or the one the tapped arrow of the server's table names. */
  start: string;
  /** After a key's tap on the server's table: the day (`YYYY-MM-DD`) or the arrow (its label) to focus here. */
  focus: string | null;
  locale: string;
  weekStart: IsoWeekday;
  dayHref: string;
  monthHref: string;
  selected: string | undefined;
  today: string;
  lastDay: string;
  words: { previous: string; next: string; legend: string; chosen: string; full: string; closed: string };
  onPick: (day: string) => void;
}

/**
 * The month beside the times from `md` (ADR 0110 §8, §18): the server draws it as a `<table>` of links; on the first
 * tap in it this kit `Calendar` takes its place (loaded then, never without a tap: §19) and adds the APG date grid
 * (`role=grid`, roving tabindex, arrows mirrored in Arabic). Picking a day shows its times without leaving the step.
 */
export default function MonthGrid({ slotsUrl, initial, start, focus, locale, weekStart, dayHref, monthHref, selected, today, lastDay, words, onPick }: MonthGridProps) {
  const [month, setMonth] = useState(start);
  // A key's tap on the table: the focus stays on its day or arrow, now in the grid (else on the grid's day in the tab order).
  useEffect(() => {
    if (!focus) return;
    const box = document.querySelector("[data-booking-month]");
    const found = [...(box?.querySelectorAll<HTMLElement>("[data-day], a[aria-label]") ?? [])].find((item) => item.dataset.day === focus || item.getAttribute("aria-label") === focus);
    (found ?? box?.querySelector<HTMLElement>("[data-day][tabindex='0']"))?.focus();
  }, [focus]);
  const unavailable = useMonthStates(slotsUrl, month, today, lastDay, words, initial);
  const monthLink = (target: string) => `${monthHref.replace(/([?&])month=[^&]*/, "$1").replace(/[?&]$/, "")}${monthHref.includes("?") ? "&" : "?"}month=${target}`;
  return (
    <Calendar
      month={month}
      monthLabel={formatMonth(locale, `${month}-01`)}
      weekStart={weekStart}
      weekdays={weekdayHeads(locale)}
      weekdayNames={weekdayNames(locale)}
      hrefFor={(day) => `${dayHref}${day}`}
      dayLabel={(day, state) => [formatLongDay(locale, day), state.unavailable, state.selected ? words.chosen : undefined].filter(Boolean).join(listComma(locale))}
      unavailable={(day) => unavailable[day]}
      selected={selected}
      today={today}
      min={today}
      max={lastDay}
      onSelect={onPick}
      onMonthChange={setMonth}
      previous={month > today.slice(0, 7) ? { label: words.previous, href: monthLink(shiftMonthOf(month, -1)) } : undefined}
      next={month < lastDay.slice(0, 7) ? { label: words.next, href: monthLink(shiftMonthOf(month, 1)) } : undefined}
      legend={Object.keys(unavailable).length > 0 ? words.legend : undefined}
      tone="creator"
    />
  );
}
