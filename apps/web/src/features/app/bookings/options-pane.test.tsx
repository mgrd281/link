import type * as Ui from "@linkyo/ui";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import type { ComponentProps, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { AVV_NEWEST } from "@/features/legal/avv-versions";
import { COMPANY } from "@/features/legal/company";

import { AcceptGroup, LegalGroup } from "./options-pane";
import { defaultSettings } from "./read";
import { DpaStep } from "./setup-sheet";
import type { BookingSettings, BookingsState, CalendarConnection } from "./types";

/*
 * Optionen's first line (ADR 0110 §14): whether anyone can book, and why not. The database's gate (`state.open`) knows
 * nothing of a calendar that cannot be read, so the pane says itself when the page offers no times for that reason.
 */

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));
const place = vi.hoisted(() => ({ accepted: [] as string[], pressed: new Map<string, () => void>() }));
vi.mock("@/features/account/store", () => ({ accountStore: { flush: () => Promise.resolve() }, useSignedIn: () => ({ account: { id: "a" }, site: { legal: { name: "", address: "", email: "", phone: "" } } }) }));
vi.mock("./use-save", () => ({ useSave: () => ({ busy: false, run: (work: (revision: number) => Promise<unknown>) => work(0).then(() => true) }) }));
vi.mock("./context", () => ({
  useBookings: () => ({ client: { acceptDpa: (version: string) => Promise.resolve(void place.accepted.push(version)) }, zone: "Europe/Berlin", locale: "de", refresh: () => undefined }),
}));
// A static drawing cannot be clicked: each button's press is kept by its words.
vi.mock("@linkyo/ui", async (importOriginal) => {
  const ui = await importOriginal<typeof Ui>();
  const Button = (props: ComponentProps<typeof Ui.Button>) => {
    if (typeof props.children === "string") place.pressed.set(props.children, props.onClick as () => void);
    return <ui.Button {...props} />;
  };
  return { ...ui, Button };
});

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

describe("what is still missing", () => {
  const cards = (accepted: string | null) => {
    const state = { settings: defaultSettings(), open: false, reasons: ["legal", "dpa"], dpa: { accepted, newest: "2027-02", ok: false, graceUntil: null } } as unknown as BookingsState;
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="de" messages={de} timeZone="Europe/Berlin">
        <AcceptGroup state={state} calendars={null} />
      </NextIntlClientProvider>,
    );
    return /<h3 id="bookings-missing-dpa" tabindex="-1"[^>]*>.*?<\/h3>/i.exec(html)?.[0].replace(/<[^>]+>/g, "");
  };

  it("has a title on each card that focus can come to, and a new version of the contract is called one", () => {
    expect(cards(null)).toBe("AVV nicht akzeptiert");
    expect(cards("2026-12")).toBe("Neue Fassung der AVV nicht akzeptiert");
  });
});

/*
 * Accepting (ADR 0142): the contract and the booking rules of the AGB together, in Optionen and in the setup sheet's last
 * step, always with the way to both whole texts and always the version that is shown.
 */
type Lang = keyof typeof FILES;
const LANGS = ["de", "en", "ar"] as const;
const inLang = (lang: Lang, node: ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      {node}
    </NextIntlClientProvider>,
  );
const text = (html: string) => html.replace(/<\/?span\b[^>]*>/g, "").replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replace(/\s+/g, " ");
const dpaState = (newest: string | null, accepted: string | null = null, ok = false) =>
  ({ settings: defaultSettings(), open: false, reasons: ok ? [] : ["dpa"], dpa: { accepted, newest, ok, graceUntil: null } }) as unknown as BookingsState;
const PLACES = {
  Optionen: (newest: string | null) => <AcceptGroup state={dpaState(newest)} calendars={null} />,
  "the setup sheet": (newest: string | null) => <DpaStep version={newest} pressed={false} onPress={(version) => void place.accepted.push(String(version))} />,
} as const;

describe("accepting the contract and the booking rules", () => {
  beforeEach(() => {
    place.accepted.length = 0;
    place.pressed.clear();
  });

  for (const [where, node] of Object.entries(PLACES)) {
    it(`${where}: both whole texts in a new tab, then what "Akzeptieren" means with company and version, then the button`, async () => {
      for (const lang of LANGS) {
        const words = createTranslator({ locale: lang, messages: FILES[lang], namespace: "app" });
        const html = inLang(lang, node(AVV_NEWEST));
        const card = html.slice(html.indexOf("data-dpa"));
        const links = [...card.matchAll(/<a href="([^"]+)" target="_blank" rel="noopener noreferrer"[^>]*>(.*?)<\/a>/g)].map((match) => [match[1], text(match[2] ?? "").trim()]);
        expect(links, lang).toEqual([
          [`/${lang}/avv/${AVV_NEWEST}`, `${words("bookings.options.dpa.readContract")} ${words("newTab")}`],
          [`/${lang}/agb/terminbuchung/${AVV_NEWEST}`, `${words("bookings.options.dpa.readTerms")} ${words("newTab")}`],
        ]);
        const agree = words("bookings.options.dpa.agree", { company: `\u2066${COMPANY.name}\u2069`, version: `\u2066${AVV_NEWEST}\u2069` });
        const order = [words("bookings.options.dpa.readTerms"), agree, words("bookings.options.dpa.save"), words("bookings.options.dpa.german")];
        const at = order.map((words) => text(card).indexOf(words));
        expect(at.every((index) => index > 0), lang).toBe(true);
        expect(at, lang).toEqual(at.toSorted((a, b) => a - b));
        // The button is the last of it, after everything that says what it does.
        expect(card.lastIndexOf("<button"), lang).toBeGreaterThan(card.lastIndexOf("</p>"));
      }
      // Exactly the version that stands there is accepted.
      place.pressed.get(ar.app.bookings.options.dpa.accept)?.();
      await Promise.resolve();
      expect(place.accepted).toEqual([AVV_NEWEST]);
    });

    it(`${where}: a version this build has no text for is not offered, and neither is none at all`, () => {
      for (const newest of ["2026-12-20", "2027-06-01", null]) {
        for (const lang of LANGS) {
          const { dpa } = FILES[lang].app.bookings.options;
          const html = inLang(lang, node(newest));
          expect(text(html), lang).toContain(dpa.unavailable);
          expect(html, lang).not.toContain("<a ");
          for (const word of [dpa.agree.slice(0, 12), dpa.german, dpa.summary]) expect(text(html), lang).not.toContain(word);
          expect(place.pressed.has(dpa.accept), lang).toBe(false);
        }
      }
    });
  }

  it("the setup sheet: accepted, the button says so and takes it back", () => {
    const html = inLang("de", <DpaStep version={AVV_NEWEST} pressed onPress={(version) => void place.accepted.push(String(version))} />);
    expect(html).toContain('aria-pressed="true"');
    place.pressed.get(de.app.bookings.setup.legal.dpaAccepted)?.();
    expect(place.accepted).toEqual(["null"]);
  });

  it("Optionen's row leads to the text that was accepted, as long as this build has it", () => {
    const row = (accepted: string | null) => /<li[^>]*>(?:(?!<\/li>).)*Auftragsverarbeitung.*?<\/li>/.exec(inLang("de", <LegalGroup state={dpaState(AVV_NEWEST, accepted, accepted === AVV_NEWEST)} />))?.[0] ?? "";
    expect(row(AVV_NEWEST)).toContain(`<a href="/de/avv/${AVV_NEWEST}" target="_blank"`);
    for (const accepted of ["2026-12-20", null]) expect(row(accepted), String(accepted)).not.toContain("<a ");
  });
});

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
