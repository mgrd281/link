import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { AcceptGroup } from "./options-pane";
import { defaultSettings } from "./read";
import type { BookingSettings, BookingsState, CalendarConnection } from "./types";

/*
 * Optionen's first line (ADR 0110 §14): whether anyone can book, and why not. The database's gate (`state.open`) knows
 * nothing of a calendar that cannot be read, so the pane says itself when the page offers no times for that reason.
 */

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));
vi.mock("@/features/account/store", () => ({ accountStore: {}, useSignedIn: () => ({ account: { id: "a" }, site: {} }) }));
vi.mock("./use-save", () => ({ useSave: () => ({ busy: false, run: () => Promise.resolve(true) }) }));
vi.mock("./context", () => ({ useBookings: () => ({ client: null, zone: "Europe/Berlin", locale: "de" }) }));

const FILES = { de, en, ar } as const;
const AT = "2026-12-22T13:05:00.000Z";
const calendar = (stale: boolean): CalendarConnection => ({ id: "a", label: "Privat", host: "calendar.google.com", state: "ok", stale, lastReadAt: AT, lastOkAt: AT, lastError: null, events: 12, createdAt: AT });
const line = (settings: Partial<BookingSettings>, list: CalendarConnection[] | null, lang: keyof typeof FILES = "de") => {
  const patched = { ...defaultSettings(), enabled: true, ...settings };
  const state = { settings: patched, open: patched.enabled, reasons: patched.enabled ? [] : ["disabled"], dpa: { graceUntil: null } } as unknown as BookingsState;
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      <AcceptGroup state={state} calendars={list} />
    </NextIntlClientProvider>,
  ).replace(/<[^>]+>/g, " ");
};

describe("Buchungen annehmen", () => {
  it("says that no times are offered while a calendar was not read and the owner wants none then", () => {
    const text = line({ busyStale: "closed" }, [calendar(false), calendar(true)]);
    expect(text).toContain("An, aber gerade bietet deine Seite keine Zeiten an: Ein Kalender wurde nicht gelesen.");
    expect(text).not.toContain(de.app.bookings.options.accept.open);
    for (const lang of ["en", "ar"] as const) {
      expect(line({ busyStale: "closed" }, [calendar(true)], lang)).toContain(FILES[lang].app.bookings.options.accept.unread);
    }
  });

  it("says that anyone can book while the calendars are read, while the page keeps offering times, and before they are known", () => {
    for (const [stale, list] of [["closed", [calendar(false)]], ["open", [calendar(true)]], ["closed", []], ["closed", null]] as const)
      expect(line({ busyStale: stale }, list && [...list]), stale).toContain(de.app.bookings.options.accept.open);
  });

  it("says that nobody can book while bookings are off, whatever the calendars", () => {
    const text = line({ enabled: false, busyStale: "closed" }, [calendar(true)]);
    expect(text).toContain(de.app.bookings.options.accept.off);
    expect(text).not.toContain("Ein Kalender wurde nicht gelesen");
  });
});
