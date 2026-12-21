import { useEffect, useState } from "react";

import { addDays } from "@/lib/time/zoned-core";

import { shiftMonthOf } from "./month-days";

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
