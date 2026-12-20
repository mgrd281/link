"use client";

import { isoWeekday, shiftDay, shiftMonth, type CalendarDay, type CalendarDayState, type CalendarMonth, type CalendarProps, type TimeSlotPeriod } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { buildCalendar } from "@/lib/ics";
import { formatRangeIn, formatterIn, wallToInstant, weekStart } from "@/lib/time/zoned";

/**
 * Sample data for the booking pickers on /design (ADR 0127, D2.2), shown only in a build with bookings on (ADR 0110,
 * off until live). Fixed dates, so the specimens and their pictures never change with the clock: March 2027, "today"
 * the 8th, the 10th chosen, Sundays closed and a few days fully booked. Every word comes from `design.kitV3`, every
 * date and time from the pinned formatters of `lib/time/zoned.ts` (Gregorian, Latin digits).
 */
export const SAMPLE_ZONE = "Europe/Berlin";
export const SAMPLE_TODAY: CalendarDay = "2027-03-08";
export const SAMPLE_DAY: CalendarDay = "2027-03-10";
export const SAMPLE_MONTH: CalendarMonth = "2027-03";
const LAST_DAY: CalendarDay = "2027-05-31";
const SOLD_OUT = new Set(["2027-03-18", "2027-04-09", "2027-04-23", "2027-05-14"]);
/** A Monday: the ISO week from here gives the weekday names. */
const A_MONDAY = "2027-03-01";
const noon = (day: CalendarDay) => new Date(`${day}T12:00:00Z`);

/** The times of a sample day, as wall clocks in Berlin, in parts of the day; one is fully booked. */
const TIMES: readonly { period: "morning" | "afternoon" | "evening"; times: readonly string[] }[] = [
  { period: "morning", times: ["09:00", "09:30", "10:30", "11:00"] },
  { period: "afternoon", times: ["13:00", "14:30", "15:00", "16:30"] },
  { period: "evening", times: ["18:00", "19:30"] },
];
const BOOKED_TIME = "14:30";
const MINUTES = 60;

/** The calendar's words and rules for the sample month, ready to spread on `Calendar` (month and choice held here). */
export function useCalendarSample(): Omit<CalendarProps, "tone"> & { selected: CalendarDay } {
  const locale = useLocale();
  const t = useTranslations("design.kitV3.calendar");
  const [month, setMonth] = useState<CalendarMonth>(SAMPLE_MONTH);
  const [selected, setSelected] = useState<CalendarDay>(SAMPLE_DAY);
  const words = useMemo(() => {
    const isoDays = Array.from({ length: 7 }, (_, index) => noon(shiftDay(A_MONDAY, index)));
    // Arabic's short weekday is the whole name ("الاثنين"), too wide for a day's column: narrow there ("ن").
    const short = formatterIn(locale, "UTC", { weekday: locale === "ar" ? "narrow" : "short" });
    const long = formatterIn(locale, "UTC", { weekday: "long" });
    return {
      // German's short form ends in a full stop ("Mo."): a column head drops it.
      weekdays: isoDays.map((date) => short.format(date).replace(/\.$/, "")),
      weekdayNames: isoDays.map((date) => long.format(date)),
      weekStart: weekStart(locale),
      date: formatterIn(locale, "UTC", { weekday: "long", day: "numeric", month: "long" }),
      month: formatterIn(locale, "UTC", { month: "long", year: "numeric" }),
    };
  }, [locale]);
  const unavailable = (day: CalendarDay) => (isoWeekday(day) === 7 ? t("closed") : SOLD_OUT.has(day) ? t("soldOut") : undefined);
  const free = (day: CalendarDay) => ((Number(day.slice(8, 10)) * 5) % 7) + 1;
  return {
    month,
    onMonthChange: setMonth,
    monthLabel: words.month.format(noon(`${month}-15`)),
    weekStart: words.weekStart,
    weekdays: words.weekdays,
    weekdayNames: words.weekdayNames,
    hrefFor: (day) => `?day=${day}#kitV3`,
    dayLabel: (day: CalendarDay, state: CalendarDayState) =>
      [words.date.format(noon(day)), state.unavailable ?? t("free", { count: free(day) }), state.today ? t("today") : null].filter(Boolean).join(t("separator")),
    unavailable,
    selected,
    onSelect: setSelected,
    today: SAMPLE_TODAY,
    min: SAMPLE_TODAY,
    max: LAST_DAY,
    previous: month > SAMPLE_MONTH ? { label: t("previous"), href: `?month=${shiftMonth(month, -1)}#kitV3` } : undefined,
    next: month < LAST_DAY.slice(0, 7) ? { label: t("next"), href: `?month=${shiftMonth(month, 1)}#kitV3` } : undefined,
    legend: t("legend"),
  };
}

/** The times of `day` in parts of the day, each with its range for screen readers; one is fully booked. */
export function useTimeSample(day: CalendarDay, only?: "morning" | "afternoon"): TimeSlotPeriod[] {
  const locale = useLocale();
  const t = useTranslations("design.kitV3.times");
  return useMemo(() => {
    const [year, month, date] = day.split("-").map(Number) as [number, number, number];
    const clock = formatterIn(locale, SAMPLE_ZONE, { hour: "2-digit", minute: "2-digit" });
    return TIMES.filter((part) => !only || part.period === only).map(({ period, times }) => ({
      label: t(period),
      slots: times.map((time) => {
        const [hour, minute] = time.split(":").map(Number) as [number, number];
        const start = wallToInstant(SAMPLE_ZONE, year, month, date, hour, minute).instant;
        const end = new Date(start.getTime() + MINUTES * 60_000);
        return {
          value: time,
          label: clock.format(start),
          accessibleLabel: formatRangeIn(locale, SAMPLE_ZONE, start, end, { hour: "2-digit", minute: "2-digit" }),
          unavailableLabel: time === BOOKED_TIME ? t("soldOut") : undefined,
        };
      }),
    }));
  }, [day, locale, only, t]);
}

/** The add-to-calendar rows for a sample appointment: three web calendars by address, and a file made on the device. */
export function useAddToCalendarSample(day: CalendarDay, time: string) {
  const t = useTranslations("design.kitV3.addToCalendar");
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const start = wallToInstant(SAMPLE_ZONE, year, month, date, hour, minute).instant;
  const end = new Date(start.getTime() + MINUTES * 60_000);
  const summary = t("event");
  const location = t("place");
  // Title, time and place only: never a manage link or a reference (ADR 0110 §13).
  const compact = (at: Date) => at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const query = (params: Record<string, string>) => new URLSearchParams(params).toString();
  const outlook = { subject: summary, startdt: start.toISOString(), enddt: end.toISOString(), location, path: "/calendar/action/compose", rru: "addevent" };
  const download = () => {
    const text = buildCalendar({ prodId: "-//Linkyo//Design//EN", events: [{ uid: crypto.randomUUID(), stamp: new Date(), start, end, summary, location }] });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
    link.download = "linkyo.ics";
    link.click();
    URL.revokeObjectURL(link.href);
  };
  return [
    { label: t("google"), href: `https://calendar.google.com/calendar/render?${query({ action: "TEMPLATE", text: summary, dates: `${compact(start)}/${compact(end)}`, location })}` },
    { label: t("outlook"), href: `https://outlook.live.com/calendar/0/action/compose?${query(outlook)}` },
    { label: t("office"), href: `https://outlook.office.com/calendar/0/action/compose?${query(outlook)}` },
    { label: t("ics"), onSelect: download },
  ];
}
