import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { AvailabilityRows } from "@/features/bookings/slots";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { WhyNoTimes } from "./move-view";

/*
 * "Verschieben" (ADR 0110 §14): why a week has no times at all, when that is not because they are taken. The view itself
 * is driven in e2e/bookings-dashboard-app.spec.ts and, with calendars, in e2e/bookings-calendars-app.spec.ts.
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
