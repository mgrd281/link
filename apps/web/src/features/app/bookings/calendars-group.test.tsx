import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { bookingLocale } from "@/features/bookings/format";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { BusyGroup, CalendarsGroup, FeedGroup } from "./calendars-group";
import { defaultSettings } from "./read";
import type { BookingSettings, CalendarConnection } from "./types";

/*
 * Optionen › Kalender as it is drawn (ADR 0110 §13, §14; plan B7, D.2), in the three languages: the feed without and
 * with an address, a row for each state a calendar can be in, the limit of three, the owner's two choices, and that no
 * control offers to link a service. What the buttons do is proven in e2e/bookings-calendars-app.spec.ts.
 */

const place = vi.hoisted(() => ({ help: false, lang: "de", locale: "de-DE" }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactElement }) => <a href={href}>{children}</a>,
}));
vi.mock("./context", () => ({
  useBookings: () => ({
    client: null,
    state: null,
    zone: "Europe/Berlin",
    lang: place.lang,
    locale: place.locale,
    version: 0,
    now: 0,
    revision: 1,
    setRevision: () => undefined,
    refresh: () => undefined,
    say: () => undefined,
    help: place.help,
  }),
}));

const FILES = { de, en, ar } as const;
type Lang = keyof typeof FILES;

function draw(node: ReactElement, lang: Lang = "de"): string {
  place.lang = lang;
  place.locale = bookingLocale(lang);
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      {node}
    </NextIntlClientProvider>,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|\s+/g, " ");

const settings = (patch: Partial<BookingSettings> = {}): BookingSettings => ({
  ...defaultSettings(),
  ...patch,
});
const AT = "2026-12-22T13:05:00.000Z";
const calendar = (patch: Partial<CalendarConnection> = {}): CalendarConnection => ({
  id: "a",
  label: "Privat",
  host: "calendar.google.com",
  state: "ok",
  stale: false,
  lastReadAt: AT,
  lastOkAt: AT,
  lastError: null,
  events: 12,
  createdAt: AT,
  ...patch,
});
const busy = (
  list: CalendarConnection[] | null,
  patch: Partial<BookingSettings> = {},
  lang: Lang = "de",
  failure: "offline" | null = null,
) =>
  draw(
    <BusyGroup
      settings={settings(patch)}
      list={list}
      setList={() => undefined}
      failure={failure}
      reload={() => Promise.resolve(null)}
    />,
    lang,
  );

describe("the feed", () => {
  it("offers an address, and says what the calendar will show", () => {
    const html = draw(<FeedGroup settings={settings()} />);
    expect(html).toContain('data-calendar-feed="none"');
    expect(text(html)).toContain("Adresse erstellen");
    expect(text(html)).not.toMatch(/Abo aktiv|Abo beenden/);
    expect(text(html)).toContain("Google Kalender liest Abos nur alle paar Stunden.");
  });

  it("says since when it runs, with a new address and its end, and never shows an address again", () => {
    const html = draw(<FeedGroup settings={settings({ feed: true, feedSince: AT })} />);
    expect(html).toContain('data-calendar-feed="active"');
    expect(text(html)).toContain("Abo aktiv seit 22. Dezember 2026");
    expect(text(html)).toContain("Neue Adresse erstellen");
    expect(text(html)).toContain("Abo beenden");
    expect(html).not.toMatch(/webcal:|<textarea/);
  });
});

describe("a calendar's row", () => {
  it("names the calendar and its server, left to right in every language", () => {
    for (const lang of ["de", "en", "ar"] as const) {
      const html = busy([calendar()], {}, lang);
      expect(html, lang).toContain('<bdi dir="ltr">calendar.google.com</bdi>');
      expect(html, lang).toContain("<bdi>Privat</bdi>");
    }
  });

  it("names the server once when the owner gave the calendar no name", () => {
    const html = busy([calendar({ label: "cal.example.org", host: "cal.example.org" })]);
    expect(html.split("cal.example.org")).toHaveLength(2);
  });

  it("says when it was read and what was found", () => {
    expect(text(busy([calendar()]))).toContain("Gelesen um 14:05 · 12 belegte Zeiten");
    expect(text(busy([calendar({ events: 0 })]))).toContain("Gelesen um 14:05 · keine belegten Zeiten");
    expect(text(busy([calendar({ events: 1 })], {}, "en"))).toMatch(/Read at \S+( [ap]m)? · 1 busy time /i);
    expect(text(busy([calendar({ events: 2 })], {}, "ar"))).toContain("وقتان مشغولان");
  });

  it("says that it is being read until the first answer", () => {
    const html = busy([calendar({ state: "new", lastReadAt: null, lastOkAt: null, events: null })]);
    expect(html).toContain('data-calendar-status="reading"');
    expect(text(html)).toContain("Wird gelesen …");
  });

  it("warns that it was not read, since when, what that means for the page and why", () => {
    const stale = calendar({ state: "stale", stale: true, lastError: "timeout" });
    const open = text(busy([stale]));
    expect(open).toMatch(/Kalender seit 22\. Dezember\D+14:05 nicht gelesen/);
    expect(open).toContain("kann jemand eine Zeit buchen, die dort belegt ist");
    expect(open).toContain("Der Kalender hat zu lange nicht geantwortet.");
    expect(open).not.toContain("Gelesen um");
    const closed = text(busy([stale], { busyStale: "closed" }));
    expect(closed).toContain("bietet deine Seite keine Zeiten an");
    expect(closed).not.toContain("kann jemand eine Zeit buchen");
  });

  it("says at once that a first read failed, without a word on the page before 30 minutes have passed", () => {
    const html = text(
      busy([calendar({ state: "broken", lastOkAt: null, lastError: "not_calendar", events: null })]),
    );
    expect(html).toContain("Kalender noch nicht gelesen");
    expect(html).toContain("Unter dieser Adresse liegt kein Kalender.");
    expect(html).not.toMatch(/Bis er wieder gelesen wird/);
  });

  it("describes its buttons by its name and server", () => {
    const html = busy([calendar()]);
    const id = /<div id="([^"]+)"><p[^>]*><bdi>Privat/.exec(html)?.[1] ?? "";
    expect(id).not.toBe("");
    expect(html.split(`aria-describedby="${id}"`)).toHaveLength(3);
  });
});

describe("the list", () => {
  it("says that there is none yet, and lets one be added", () => {
    const html = busy([]);
    expect(text(html)).toContain("Noch kein Kalender.");
    expect(html).not.toContain('aria-disabled="true"');
  });

  it("takes three at most and says so beside the button, which stays reachable", () => {
    const three = ["a", "b", "c"].map((id) => calendar({ id }));
    const html = busy(three);
    expect(html).toMatch(
      /<button[^>]*aria-disabled="true"[^>]*aria-describedby="([^"]+)"[^>]*>.*?Kalender hinzufügen/s,
    );
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""/);
    expect(text(html)).toContain("Höchstens drei Kalender.");
    expect(text(busy(three.slice(0, 2)))).not.toContain("Höchstens drei Kalender.");
  });

  it("says what went wrong when it could not be read, with another try", () => {
    const html = busy(null, {}, "de", "offline");
    expect(text(html)).toContain("Du bist offline.");
    expect(text(html)).toContain(de.app.bookings.retry);
    expect(text(html)).not.toContain("Kalender hinzufügen");
  });

  it("holds its place while it is read", () => {
    expect(busy(null)).toContain('aria-busy="true"');
  });
});

describe("the owner's choices", () => {
  it("are all-day times and what the page does while a calendar cannot be read", () => {
    const checked = (html: string) => {
      const radios = [...html.matchAll(/<input type="radio"[^>]*>/g)].map(([tag]) => tag);
      expect(radios).toHaveLength(2);
      return radios
        .filter((tag) => tag.includes('checked=""'))
        .map((tag) => /value="(\w+)"/.exec(tag)?.[1])
        .join();
    };
    expect(checked(busy([]))).toBe("open");
    expect(checked(busy([], { busyStale: "closed" }))).toBe("closed");
    expect(busy([])).toMatch(/role="switch"[^>]*aria-checked="true"|aria-checked="true"[^>]*role="switch"/);
    expect(busy([], { busyAllDay: false })).toMatch(
      /role="switch"[^>]*aria-checked="false"|aria-checked="false"[^>]*role="switch"/,
    );
  });
});

describe("the whole group", () => {
  it("is the target of the e-mail's address, and leads to its help article only where help has it", () => {
    place.help = false;
    const without = draw(<CalendarsGroup settings={settings()} />);
    expect(without).toMatch(/<section id="kalender"/);
    expect(without).not.toContain("/hilfe#kalender");
    place.help = true;
    expect(draw(<CalendarsGroup settings={settings()} />)).toContain('href="/hilfe#kalender"');
    place.help = false;
  });

  it("offers no link to a calendar service in any language", () => {
    for (const lang of ["de", "en", "ar"] as const) {
      const html = `${draw(<CalendarsGroup settings={settings({ feed: true, feedSince: AT })} />, lang)}${busy([calendar()], {}, lang)}`;
      expect(text(html), lang).not.toMatch(/verbinden|connect|ربط/i);
      expect(html, lang).not.toMatch(/accounts\.google\.com|login\.(microsoftonline|live)\.com/);
    }
  });
});
