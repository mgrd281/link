"use client";

import { Calendar, Sheet } from "@linkyo/ui";
import { useState, type CSSProperties } from "react";

import { formatLongDay, formatMonth, listComma } from "@/features/bookings/format";
import type { IsoWeekday } from "@/lib/time/zoned-core";

import { shiftMonthOf, weekdayHeads, weekdayNames } from "./month-days";
import { useMonthStates } from "./month";

/** The creator theme's variables on the step's frame (`--creator-*`, set inline by the server). */
function frameTheme(): CSSProperties {
  const frame = document.querySelector<HTMLElement>("[data-booking-frame]");
  const vars: Record<string, string> = {};
  if (frame) for (const name of Array.from(frame.style)) if (name.startsWith("--")) vars[name] = frame.style.getPropertyValue(name);
  return vars;
}

export interface MonthSheetProps {
  open: boolean;
  onClose: () => void;
  locale: string;
  weekStart: IsoWeekday;
  slotsUrl: string;
  today: string;
  lastDay: string;
  selected: string;
  dayHref: string;
  words: { title: string; previous: string; next: string; close: string; chosen: string; full: string; closed: string; legend: string };
  onPick: (day: string) => void;
}

/**
 * "Datum wählen" with JavaScript (ADR 0110 §8): the kit `Calendar` in a `Sheet`, loaded only when the visitor opens it,
 * so neither weighs on the step. A date six weeks out is three taps: open, next month, the day. The days stay links
 * (`dayHref`), so a modified click still opens the day as a page; full and closed days are struck through.
 */
export default function MonthSheet({ open, onClose, locale, weekStart, slotsUrl, today, lastDay, selected, dayHref, words, onPick }: MonthSheetProps) {
  const [month, setMonth] = useState(selected.slice(0, 7));
  const unavailable = useMonthStates(slotsUrl, month, today, lastDay, words);
  // The sheet is drawn outside the step's frame (a portal): it takes the creator's theme along from the frame's style.
  const [themeVars] = useState(frameTheme);
  // In the creator tone the sheet's close button is the creator's own (the kit's names itself in a tooltip, and the
  // flow has no tooltip layer).
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={words.title}
      closeLabel={words.close}
      initialFocus="sheet"
      tone="creator"
      style={themeVars}
    >
      <Calendar
        month={month}
        monthLabel={formatMonth(locale, `${month}-01`)}
        weekStart={weekStart}
        weekdays={weekdayHeads(locale)}
        weekdayNames={weekdayNames(locale)}
        hrefFor={(day) => `${dayHref}${day}`}
        dayLabel={(day, state) =>
          [formatLongDay(locale, day), state.unavailable, state.selected ? words.chosen : undefined].filter(Boolean).join(listComma(locale))
        }
        unavailable={(day) => unavailable[day]}
        selected={selected}
        today={today}
        min={today}
        max={lastDay}
        onSelect={onPick}
        onMonthChange={setMonth}
        previous={month > today.slice(0, 7) ? { label: words.previous, href: `${dayHref}${shiftMonthOf(month, -1)}-01` } : undefined}
        next={month < lastDay.slice(0, 7) ? { label: words.next, href: `${dayHref}${shiftMonthOf(month, 1)}-01` } : undefined}
        legend={Object.keys(unavailable).length > 0 ? words.legend : undefined}
        tone="creator"
      />
    </Sheet>
  );
}
