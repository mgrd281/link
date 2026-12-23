import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { OpeningSection } from "./hours-pane";
import { defaultSettings } from "./read";
import type { BookingSettings } from "./types";

/*
 * "Sind deine Buchungszeiten deine Öffnungszeiten?" (ADR 0110 §7): with "Ja" and no Bundesland the page says "Jetzt
 * geöffnet" on every public holiday, at Christmas too. The question tells the owner so, and where to change it.
 */

const now = vi.hoisted((): { settings: unknown; zone: string } => ({ settings: null, zone: "Europe/Berlin" }));
vi.mock("./use-save", () => ({ useSave: () => ({ busy: false, run: () => Promise.resolve(true) }) }));
vi.mock("./context", () => ({ useBookings: () => ({ client: null, zone: now.zone, state: { settings: now.settings } }) }));

const FILES = { de, en, ar } as const;
const section = (settings: Partial<BookingSettings>, zone = "Europe/Berlin", lang: keyof typeof FILES = "de") => {
  now.settings = { ...defaultSettings(), timeZone: zone, ...settings };
  now.zone = zone;
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      <OpeningSection />
    </NextIntlClientProvider>,
  );
};
const said = (html: string) => /<p[^>]*data-opening-note[^>]*>([^<]*)</.exec(html)?.[1];

describe("the opening hours and the public holidays", () => {
  it("say that the page is open on public holidays until a Bundesland is chosen", () => {
    expect(said(section({ hoursAreOpening: true, holidayRegion: null }))).toBe("Bis du dein Bundesland wählst, zeigt dich deine Seite auch an Feiertagen als geöffnet.");
    for (const lang of ["en", "ar"] as const) expect(said(section({ hoursAreOpening: true, holidayRegion: null }, "Europe/Berlin", lang))).toBe(FILES[lang].app.bookings.hours.opening.noRegion);
  });

  it("send a studio abroad to its days off: there is no Bundesland to choose", () => {
    const text = said(section({ hoursAreOpening: true, holidayRegion: null }, "Asia/Dubai"));
    expect(text).toBe(de.app.bookings.hours.opening.elsewhere);
    expect(text).toContain(de.app.bookings.hours.timeOff.title);
    expect(text).not.toContain("Bundesland");
  });

  it("say nothing with a Bundesland, and nothing while the answer is no", () => {
    expect(said(section({ hoursAreOpening: true, holidayRegion: "DE-BY" }))).toBeUndefined();
    expect(said(section({ hoursAreOpening: false, holidayRegion: null }))).toBeUndefined();
  });
});
