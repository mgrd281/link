"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";

import type { Day } from "@/lib/time/zoned";

import { useBookingsLive } from "./live";
import type { BookingDayStats, OwnerLocale } from "./types";

/**
 * "Buchungen" in Stats (ADR 0110 §21), loaded only with bookings on: for the days on screen, the clicks on the page's
 * booking buttons, and the visitors' bookings by the day they were made with what became of them. Counts only, never a
 * share: a click and its booking may fall on two days, and the page counts Berlin's days, bookings the creator's.
 * Nothing shows before bookings were set up, or when they cannot be read. The screen hands in its `Panel`, so this
 * chunk imports nothing of the first load (ADR 0104).
 */
export function BookingStatsPanel({ Panel, from, to, clicks }: { Panel: ComponentType<{ title: string; id: string; children: ReactNode }>; from: Day; to: Day; /** Null: nothing on the page to click. */ clicks: number | null }) {
  const t = useTranslations("app.bookings.stats");
  const locale = useLocale();
  const { client, state } = useBookingsLive(locale as OwnerLocale);
  // While another range is read, the last numbers stay, as on the rest of the screen.
  const [days, setDays] = useState<readonly BookingDayStats[] | null>(null);
  useEffect(() => {
    if (!client || !state?.settings.revision) return;
    let left = false;
    const show = (found: readonly BookingDayStats[] | null) => {
      if (!left) setDays(found);
    };
    client.stats(from, to).then(show, () => show(null));
    return () => {
      left = true;
    };
  }, [client, state, from, to]);

  if (!state?.settings.revision || !days) return null;
  const sum = (count: (day: BookingDayStats) => number) => days.reduce((total, day) => total + count(day), 0);
  const lines = [
    ...(clicks === null ? [] : [{ key: "clicks", value: clicks } as const]),
    { key: "booked", value: sum((day) => day.booked) },
    { key: "confirmed", value: sum((day) => day.confirmed) },
    { key: "cancelled", value: sum((day) => day.cancelled + day.declined) },
  ] as const;
  const number = new Intl.NumberFormat(locale);
  return (
    <Panel title={t("title")} id="booking-stats-title">
      <p className="text-small text-fg-secondary">{t("lead")}</p>
      <dl className="grid grid-cols-1 gap-3 text-small">
        {lines.map(({ key, value }) => (
          <div key={key} className="flex items-baseline justify-between gap-3">
            <dt className="min-w-0 font-medium">{t(key)}</dt>
            <dd className="shrink-0 text-fg-secondary tabular-nums">{number.format(value)}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
