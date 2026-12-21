import { useEffect, useState } from "react";

import { formatWeekday } from "@/features/bookings/format";
import { addDays, formatterIn } from "@/lib/time/zoned";

/** 2024-01-01 was a Monday: the seven days from it name the weekdays, Monday first (the kit Calendar's ISO order). */
const MONDAY_FIRST = Array.from({ length: 7 }, (_, index) => `2024-01-0${String(index + 1)}`);

/** The month grid's column heads, Monday first: `short` in de and en, `narrow` in ar (format.ts). */
export const weekdayHeads = (locale: string): string[] => MONDAY_FIRST.map((day) => formatWeekday(locale, day));

/** The full weekday names, Monday first, for screen readers. */
export const weekdayNames = (locale: string): string[] => MONDAY_FIRST.map((day) => formatterIn(locale, "UTC", { weekday: "long" }).format(new Date(`${day}T12:00:00Z`)));

/** The month `step` months from `month` (`YYYY-MM`). */
export function shiftMonthOf(month: string, step: number): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  const index = year * 12 + (number - 1) + step;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export interface MonthWords {
  full: string;
  closed: string;
}

/**
 * The days of a month that cannot be chosen (full or closed, with their word), read from the slots route for the
 * part of the month inside the booking window. The month the server drew comes with the page; another is read once.
 */
export function useMonthStates(slotsUrl: string, month: string, today: string, lastDay: string, words: MonthWords, initial?: { month: string; unavailable: Record<string, string> }) {
  const [read, setRead] = useState<Record<string, Record<string, string>>>(() => (initial ? { [initial.month]: initial.unavailable } : {}));
  useEffect(() => {
    if (read[month]) return;
    const first = `${month}-01` < today ? today : `${month}-01`;
    const end = addDays(`${shiftMonthOf(month, 1)}-01`, -1);
    const last = end > lastDay ? lastDay : end;
    if (first > last) return;
    const days = Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000) + 1;
    let stop = false;
    void fetch(`${slotsUrl}&from=${first}&days=${String(days)}`, { cache: "no-store", headers: { accept: "application/json" } })
      .then((response) => (response.ok ? (response.json() as Promise<{ days: { day: string; state: string }[] }>) : null))
      .then((body) => {
        if (stop || !body) return;
        const unavailable: Record<string, string> = {};
        for (const item of body.days) if (item.state === "full" || item.state === "closed") unavailable[item.day] = item.state === "full" ? words.full : words.closed;
        setRead((current) => ({ ...current, [month]: unavailable }));
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [slotsUrl, month, today, lastDay, words.full, words.closed, read]);
  return read[month] ?? {};
}
