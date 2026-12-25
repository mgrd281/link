import type * as Kit from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import { createRef, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bookingLocale } from "@/features/bookings/format";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { feedAddresses } from "./calendar-address";
import { BusyGroup, CalendarsGroup, FeedAddress, FeedGroup, type Calendars } from "./calendars-group";
import { defaultSettings } from "./read";
import type { BookingSettings, BookingsClient, CalendarConnection } from "./types";

/*
 * Optionen › Kalender as it is drawn (ADR 0110 §13, §14; plan B7, D.2), in the three languages: the feed without and
 * with an address, a row for each state a calendar can be in, the limit of three, the owner's two choices, and that no
 * control offers to link a service. What "Neu lesen" says is proven here through the button's own handler; what the other
 * buttons do, in e2e/bookings-calendars-app.spec.ts.
 */

const place = vi.hoisted(() => ({
  help: false,
  /** What the place read of the account; null: not read yet, nothing is held back. */
  state: null as object | null,
  lang: "de",
  locale: "de-DE",
  client: null as null | Pick<BookingsClient, "readCalendar">,
  /** Another change of the group is being saved. */
  busy: false,
  said: [] as string[],
  toasts: [] as { title: string; tone?: string }[],
  /** What the drawn buttons were given, in their order: a static drawing presses none. */
  buttons: [] as { children?: unknown; onClick?: (() => void) | undefined }[],
}));
beforeEach(() => {
  Object.assign(place, { help: false, state: null, client: null, busy: false, said: [], toasts: [], buttons: [] });
});
vi.mock("@linkyo/ui", async (importOriginal) => {
  const kit = await importOriginal<typeof Kit>();
  return {
    ...kit,
    toast: (input: { title: string; tone?: string }) => place.toasts.push(input),
    Button: (props: ComponentProps<typeof kit.Button>) => {
      place.buttons.push(props as (typeof place.buttons)[number]);
      return <kit.Button {...props} />;
    },
  };
});
vi.mock("./use-save", () => ({ useSave: () => ({ busy: place.busy, run: () => Promise.resolve(true) }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactElement }) => <a href={href}>{children}</a>,
}));
vi.mock("./context", () => ({
  useBookings: () => ({
    client: place.client,
    state: place.state,
    zone: "Europe/Berlin",
    lang: place.lang,
    locale: place.locale,
    version: 0,
    now: 0,
    revision: 1,
    setRevision: () => undefined,
    refresh: () => undefined,
    say: (words: string) => place.said.push(words),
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

/** The settings of an account that accepts bookings: the job reads its calendars. */
const settings = (patch: Partial<BookingSettings> = {}): BookingSettings => ({
  ...defaultSettings(),
  enabled: true,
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
const calendars = (patch: Partial<Calendars> = {}): Calendars => ({
  list: null,
  setList: () => undefined,
  failure: null,
  reload: () => Promise.resolve(null),
  ...patch,
});
const busy = (
  list: CalendarConnection[] | null,
  patch: Partial<BookingSettings> = {},
  lang: Lang = "de",
  failure: "offline" | null = null,
) => draw(<BusyGroup settings={settings(patch)} {...calendars({ list, failure })} />, lang);
/** The opening tag of the button with these words, without its classes (they name states it is not in). */
const button = (html: string, name: string) =>
  (new RegExp(`<button[^>]*>(?:(?!</button>).)*>${name}<`, "s").exec(html)?.[0].split(">")[0] ?? "").replace(
    / class="[^"]*"/,
    "",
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

  it("copies the address with https, and opens the calendar app with webcal", () => {
    const html = draw(
      <FeedAddress
        addresses={feedAddresses("linkyo.app", "0a1b")}
        field={createRef<HTMLTextAreaElement>()}
      />,
    );
    expect(html).toMatch(/<textarea[^>]*>https:\/\/linkyo\.app\/api\/booking-feed\/0a1b<\/textarea>/);
    expect(html).toContain('href="webcal://linkyo.app/api/booking-feed/0a1b"');
    expect(text(html)).not.toContain("webcal");
  });

  it("while the names are being saved, no button claims to work, and none asks what would then be dropped", () => {
    place.busy = true;
    for (const patch of [{}, { feed: true, feedSince: AT }]) {
      const html = draw(<FeedGroup settings={settings(patch)} />);
      const names = patch.feed ? ["Neue Adresse erstellen", "Abo beenden"] : ["Adresse erstellen"];
      for (const name of names) {
        expect(button(html, name), name).toContain('aria-disabled="true"');
        expect(button(html, name), name).not.toMatch(/aria-busy|data-loading|disabled=""/);
      }
    }
    place.busy = false;
    expect(draw(<FeedGroup settings={settings({ feed: true, feedSince: AT })} />)).not.toContain(
      'aria-disabled="true"',
    );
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

  it("while bookings are off, says when it was read with its day, and once that nothing reads it by itself", () => {
    const off = { enabled: false, busyStale: "closed" } as const;
    const old = calendar({ stale: true });
    const html = busy([old, calendar({ id: "b", stale: true })], off);
    expect(html).toContain('data-calendar-status="read"');
    expect(text(html)).toContain("Gelesen am 22. Dezember um 14:05 · 12 belegte Zeiten");
    expect(text(html).split("Solange Buchungen aus sind")).toHaveLength(2);
    expect(text(html)).not.toMatch(/Kalender seit|Bis er wieder gelesen wird/);
    expect(text(busy([old], off, "en"))).toMatch(/Read on December 22 at \S+( [ap]m)? · 12 busy times /i);
    expect(text(busy([old], off, "ar"))).toContain("قُرئ يوم 22 ديسمبر في 14:05 · 12 وقتًا مشغولًا");
    // Without a calendar there is nothing to read, and with bookings on it reads.
    expect(text(busy([], off))).not.toContain("Solange Buchungen aus sind");
    expect(text(busy([calendar()]))).not.toContain("Solange Buchungen aus sind");
  });

  it("names no busy times once they are deleted (30 days without a read), only the day they were read", () => {
    const old = calendar({ stale: true, events: null });
    const row = (lang: Lang) => text(busy([old], { enabled: false }, lang));
    expect(row("de")).toContain("Gelesen am 22. Dezember um 14:05 ");
    expect(row("de")).not.toMatch(/belegte|·/);
    expect(row("en")).toMatch(/Read on December 22 at \S+( [ap]m)? /i);
    expect(row("en")).not.toMatch(/busy time|·/);
    expect(row("ar")).toContain("قُرئ يوم 22 ديسمبر في 14:05 ");
    expect(row("ar")).not.toContain("·");
  });

  it("while bookings are off, still says that one was never read, and why one cannot be", () => {
    const never = busy([calendar({ state: "new", lastReadAt: null, lastOkAt: null, events: null })], {
      enabled: false,
    });
    expect(never).toContain('data-calendar-status="waiting"');
    expect(text(never)).toContain("Kalender noch nicht gelesen");
    expect(text(never)).not.toContain("Wird gelesen");
    const gone = text(
      busy([calendar({ state: "broken", stale: true, lastError: "gone" })], { enabled: false }),
    );
    expect(gone).toContain("Die Adresse gilt nicht mehr.");
    expect(gone).not.toMatch(/Bis er wieder gelesen wird/);
  });

  it("describes its buttons by its name and server", () => {
    const html = busy([calendar()]);
    const id = /<div id="([^"]+)"><p[^>]*><bdi>Privat/.exec(html)?.[1] ?? "";
    expect(id).not.toBe("");
    expect(html.split(`aria-describedby="${id}"`)).toHaveLength(3);
  });
});

describe("Neu lesen", () => {
  /** Presses the first row's button, with what the read leaves behind; `quiet` is the read right after an add. */
  async function press(after: CalendarConnection, patch: Partial<BookingSettings> = {}, lang: Lang = "de") {
    place.client = { readCalendar: () => Promise.resolve("read") };
    place.buttons = [];
    draw(
      <BusyGroup
        settings={settings(patch)}
        {...calendars({ list: [calendar()], reload: () => Promise.resolve([after]) })}
      />,
      lang,
    );
    place.buttons
      .find((props) => props.children === FILES[lang].app.bookings.options.calendars.readAgain)
      ?.onClick?.();
    await vi.waitFor(() => expect(place.said.length + place.toasts.length).toBeGreaterThan(0));
  }

  it("says what was read", async () => {
    await press(calendar({ events: 13 }));
    expect(place.said).toEqual(["Gelesen um 14:05 · 13 belegte Zeiten"]);
    expect(place.toasts).toEqual([]);
  });

  it("says that a read failed and why, never the line of the good read before it", async () => {
    for (const lang of ["de", "en", "ar"] as const) {
      Object.assign(place, { said: [], toasts: [] });
      await press(calendar({ state: "stale", lastError: "timeout" }), {}, lang);
      expect(place.toasts, lang).toEqual([
        { title: FILES[lang].app.bookings.options.calendars.errors.timeout, tone: "danger" },
      ]);
      // The toast announces itself.
      expect(place.said, lang).toEqual([]);
    }
  });
});

describe("the list", () => {
  it("says that there is none yet, and lets one be added", () => {
    const html = busy([]);
    expect(text(html)).toContain("Noch kein Kalender.");
    expect(html).not.toContain('aria-disabled="true"');
  });

  const missing = (ok: boolean, healthAnswer: "no" | "yes" | null) => ({ dpa: { accepted: null, newest: "2026-12", ok, graceUntil: null }, settings: { ...defaultSettings(), healthAnswer } });

  it("waits for the contract and the health answer, says so beside the button and leads there (§17)", () => {
    for (const lang of ["de", "en", "ar"] as const) {
      place.state = missing(false, null);
      const { agreement, options } = FILES[lang].app.bookings;
      const html = busy([], {}, lang);
      const add = button(html, options.calendars.add);
      expect(add, lang).toContain('aria-disabled="true"');
      const id = /aria-describedby="([^"]+)"/.exec(add)?.[1] ?? "none";
      const said = html.slice(html.indexOf(`id="${id}"`));
      for (const word of [agreement.calendar, agreement.dpa, agreement.health]) expect(text(said), lang).toContain(word);
      expect(button(html, agreement.go), lang).not.toContain("disabled");
    }
  });

  it("asks nobody again who has answered with yes, and says for whom bookings are not there", () => {
    place.state = missing(true, "yes");
    const html = busy([]);
    expect(button(html, "Kalender hinzufügen")).toContain('aria-disabled="true"');
    expect(text(html)).toContain("Für Gesundheitsdaten, andere besonders geschützte Angaben und Berufe mit Schweigepflicht sind Buchungen zurzeit nicht verfügbar.");
    expect(text(html)).not.toContain(de.app.bookings.agreement.health);
  });

  it("keeps the calendars that are there readable and removable meanwhile", () => {
    place.state = missing(false, null);
    const html = busy([calendar()]);
    for (const name of ["Neu lesen", "Entfernen"]) expect(button(html, name), name).not.toContain("aria-disabled");
    expect(text(html)).toContain("Privat");
  });

  it("holds nothing back with both given", () => {
    place.state = missing(true, "no");
    const html = busy([]);
    expect(html).not.toContain("data-agreement");
    expect(button(html, "Kalender hinzufügen")).not.toContain("aria-disabled");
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

  it("lets no question open and no choice be made while another change is being saved: it would be dropped", () => {
    expect(busy([calendar()])).not.toContain('aria-disabled="true"');
    place.busy = true;
    const html = busy([calendar()]);
    expect(button(html, "Entfernen")).toContain('aria-disabled="true"');
    expect(button(html, "Neu lesen")).not.toContain("aria-disabled");
    const radios = [...html.matchAll(/<input type="radio"[^>]*>/g)].map(([tag]) => tag);
    expect(radios).toHaveLength(2);
    // Never `disabled`: the chosen one keeps the focus.
    for (const tag of radios) {
      expect(tag).toContain('aria-disabled="true"');
      expect(tag).not.toMatch(/\sdisabled=""/);
    }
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
    const without = draw(<CalendarsGroup settings={settings()} calendars={calendars()} />);
    expect(without).toMatch(/<section id="kalender"/);
    expect(without).not.toContain("/hilfe#kalender");
    place.help = true;
    expect(draw(<CalendarsGroup settings={settings()} calendars={calendars()} />)).toContain(
      'href="/hilfe#kalender"',
    );
  });

  it("is not drawn at all while the database has no calendars yet, but is while they only cannot be read", () => {
    expect(
      draw(<CalendarsGroup settings={settings()} calendars={calendars({ failure: "unavailable" })} />),
    ).toBe("");
    expect(
      draw(<CalendarsGroup settings={settings()} calendars={calendars({ failure: "offline" })} />),
    ).toContain('id="kalender"');
  });

  it("offers no link to a calendar service in any language", () => {
    for (const lang of ["de", "en", "ar"] as const) {
      const html = `${draw(<CalendarsGroup settings={settings({ feed: true, feedSince: AT })} calendars={calendars()} />, lang)}${busy([calendar()], {}, lang)}`;
      expect(text(html), lang).not.toMatch(/verbinden|connect|ربط/i);
      expect(html, lang).not.toMatch(/accounts\.google\.com|login\.(microsoftonline|live)\.com/);
    }
  });
});
