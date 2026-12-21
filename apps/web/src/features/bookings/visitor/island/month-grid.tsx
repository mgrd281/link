"use client";

import { Calendar } from "@linkyo/ui";
import { useState } from "react";

import { formatLongDay, formatMonth, listComma } from "@/features/bookings/format";
import type { IsoWeekday } from "@/lib/time/zoned-core";

import { shiftMonthOf, weekdayHeads, weekdayNames } from "./month-days";
import { useMonthStates } from "./month";

export interface MonthGridProps {
  slotsUrl: string;
  /** The month the server drew, with its unavailable days. */
  initial: { month: string; unavailable: Record<string, string> };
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
 * The month beside the times from `md` (ADR 0110 §8, §18): the server draws it as a `<table>` of links; once the page
 * runs, this kit `Calendar` takes its place (loaded after hydration, outside the first load) and adds the APG date
 * grid (`role=grid`, roving tabindex, arrows mirrored in Arabic). Picking a day shows its times without leaving the step.
 */
export default function MonthGrid({ slotsUrl, initial, locale, weekStart, dayHref, monthHref, selected, today, lastDay, words, onPick }: MonthGridProps) {
  const [month, setMonth] = useState(initial.month);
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
