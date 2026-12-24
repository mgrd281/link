import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { AvailabilityRows } from "@/features/bookings/slots";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { outsideStarts, useStruckWords, weekEngine, WhyNoTimes } from "./move-view";

/*
 * "Verschieben" (ADR 0110 §14): why a week has no times at all, when that is not because they are taken, and what a
 * struck-through day says then. The view itself is driven in e2e/bookings-dashboard-app.spec.ts and, with calendars, in
 * e2e/bookings-calendars-app.spec.ts.
 */

const FILES = { de, en, ar } as const;
const rows = (busyClosed: boolean): AvailabilityRows => ({ timeZone: "Europe/Berlin", holidayRegion: "DE", slotStepMinutes: 30, dailyCap: null, hours: [], overrides: [], timeOff: [], holidays: [], bookings: [], busy: [], busyClosed, counts: [], options: [] });
const text = (found: AvailabilityRows | null, lang: keyof typeof FILES = "de") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      <WhyNoTimes rows={found} />
    </NextIntlClientProvider>,
  ).replace(/<[^>]+>/g, "");

describe("why the week has no times", () => {
  it("is a calendar that was not read, while the owner wants no times then", () => {
    expect(text(rows(true))).toBe("Gerade bietet deine Seite keine Zeiten an: Ein Kalender wurde nicht gelesen. Unter „Auch außerhalb meiner Zeiten“ kannst du trotzdem eine Zeit wählen.");
    for (const lang of ["en", "ar"] as const) expect(text(rows(true), lang)).toBe(FILES[lang].app.bookings.move.calendarUnread);
  });

  it("is the calendar of the account that could not be read", () => {
    expect(text(null)).toBe(de.app.bookings.move.noCalendar);
  });

  it("needs no word otherwise", () => {
    expect(text(rows(false))).toBe("");
  });
});

describe("a struck-through day and the legend under the month", () => {
  function Words({ found }: { found: AvailabilityRows | null | undefined }) {
    const { full, legend } = useStruckWords(found);
    return `${full} | ${legend}`;
  }
  const words = (found: AvailabilityRows | null | undefined, lang: keyof typeof FILES) =>
    renderToStaticMarkup(
      <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
        <Words found={found} />
      </NextIntlClientProvider>,
    );

  it("say booked out or closed", () => {
    for (const lang of ["de", "en", "ar"] as const)
      for (const found of [rows(false), null, undefined]) expect(words(found, lang)).toBe(`${FILES[lang].app.bookings.move.full} | ${FILES[lang].booking.flow.legend}`);
  });

  it("say only that no time is free while a calendar was not read: nobody has booked the days out", () => {
    expect(words(rows(true), "de")).toBe("keine freie Zeit | keine freie Zeit");
    expect(words(rows(true), "en")).toBe("no free times | no free times");
    for (const lang of ["de", "en", "ar"] as const) expect(words(rows(true), lang)).not.toContain(FILES[lang].booking.flow.legend);
  });
});

describe("times outside the hours", () => {
  const zone = "Europe/Berlin";
  const option = (minutes: number): AvailabilityRows["options"] => [{ id: "cut", serviceId: "hair", minutes, before: 0, after: 0, minNoticeMinutes: 0, maxDaysAhead: 60, approval: "auto" }];
  const starts = (day: string, minutes: number, more: Partial<AvailabilityRows> = {}, week: [string, string] = ["2026-12-21", "2026-12-27"]) =>
    outsideStarts(weekEngine({ ...rows(false), options: option(minutes), ...more }, ...week), { optionId: "cut", day, zone, now: new Date("2026-03-01T00:00:00Z"), except: new Set() });

  it("are offered up to the last quarter of the week's last day, though the appointment ends in the next week", () => {
    const sunday = starts("2026-12-27", 60);
    expect(sunday).toHaveLength(96);
    expect(sunday.at(-1)).toBe("2026-12-27T22:45:00.000Z");
    expect(starts("2026-12-27", 480)).toHaveLength(96);
    expect(starts("2026-12-21", 60)).toHaveLength(96);
  });

  it("leave out what an appointment of the next morning needs", () => {
    const monday = [{ start: "2026-12-27T23:00:00.000Z", end: "2026-12-27T23:30:00.000Z", before: 0, after: 0 }];
    expect(starts("2026-12-27", 60, { bookings: monday }).at(-1)).toBe("2026-12-27T22:00:00.000Z");
  });

  it("hold on the days the clock changes, the last of their week", () => {
    expect(starts("2026-03-29", 60, {}, ["2026-03-23", "2026-03-29"])).toHaveLength(92);
    expect(starts("2026-10-25", 60, {}, ["2026-10-19", "2026-10-25"])).toHaveLength(96);
  });
});
