import type * as Kit from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { AddBookingSheet } from "./add-sheet";
import { defaultSettings } from "./read";
import type { BookingsState } from "./types";

/*
 * "Buchung eintragen" before the contract for data processing and the health answer (ADR 0110 §17): the sheet says what
 * is missing and leads to Optionen, and has no form that could fail. What a tap does is proven in
 * e2e/bookings-dashboard-app.spec.ts.
 */

const place = vi.hoisted((): { state: unknown; lang: string } => ({ state: null, lang: "de" }));
// The kit's sheet is drawn in a portal, which a static drawing has none of.
vi.mock("@linkyo/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof Kit>()),
  Sheet: ({ title, footer, confirm, children }: { title: ReactNode; footer?: ReactNode; confirm?: { label: string }; children: ReactNode }) => (
    <section>
      <h2>{title}</h2>
      {confirm ? <button type="button">{confirm.label}</button> : null}
      {children}
      {footer}
    </section>
  ),
}));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("./context", () => ({
  useBookings: () => ({ client: null, state: place.state, zone: "Europe/Berlin", lang: place.lang, locale: place.lang, refresh: () => undefined, ownRow: () => undefined }),
}));

const FILES = { de, en, ar } as const;
type Lang = keyof typeof FILES;
const state = (ok: boolean, healthAnswer: "no" | "yes" | null, accepted: string | null = null) =>
  ({ dpa: { accepted, newest: "2026-12", ok, graceUntil: null }, settings: { ...defaultSettings(), healthAnswer } }) as unknown as BookingsState;
function draw(value: BookingsState | null, lang: Lang = "de"): string {
  place.state = value;
  place.lang = lang;
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      <AddBookingSheet open onClose={() => undefined} />
    </NextIntlClientProvider>,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ");

beforeEach(() => {
  place.state = null;
});

describe("the sheet while something is missing", () => {
  it("names what is missing and leads to Optionen, without a form or a button that saves", () => {
    for (const lang of ["de", "en", "ar"] as const) {
      const { agreement, gate } = FILES[lang].app.bookings;
      const html = draw(state(false, null), lang);
      expect(html, lang).toContain('data-agreement="dpa health"');
      for (const word of [agreement.title, agreement.entry, agreement.dpa, agreement.health]) expect(text(html), lang).toContain(word);
      expect(html, lang).toMatch(new RegExp(`<a href="/app/bookings/options#fehlt-dpa">.*${gate.toOptions}`));
      expect(html, lang).not.toMatch(/<form|<input|<button/);
    }
  });

  it("names only what is missing", () => {
    expect(text(draw(state(true, null)))).not.toContain(de.app.bookings.agreement.dpa);
    expect(text(draw(state(false, "no")))).not.toContain(de.app.bookings.agreement.health);
  });

  it("asks for the new version by its name when an earlier one was accepted", () => {
    for (const lang of ["de", "en", "ar"] as const) {
      const { agreement } = FILES[lang].app.bookings;
      const html = draw(state(false, "no", "2026-11"), lang);
      expect(html, lang).toContain('data-agreement="dpaNew"');
      expect(text(html), lang).toContain(agreement.dpaNew);
      expect(text(html), lang).not.toContain(` ${agreement.dpa} `);
    }
  });

  it("says after a yes for whom bookings are not there, and asks for nothing", () => {
    const html = draw(state(false, "yes"));
    expect(text(html)).toContain("Für Gesundheitsdaten, andere besonders geschützte Angaben und Berufe mit Schweigepflicht sind Buchungen zurzeit nicht verfügbar.");
    expect(text(html)).not.toContain(de.app.bookings.agreement.dpa);
    expect(text(html)).not.toContain(de.app.bookings.agreement.health);
    expect(html).not.toContain("<form");
  });

  it("leads to the card it names first: the question's when only that is open, or answered with yes", () => {
    for (const value of [state(true, null), state(false, "yes"), state(true, "yes")]) expect(draw(value)).toContain('<a href="/app/bookings/options#fehlt-health">');
    for (const value of [state(false, null), state(false, "no"), state(false, null, "2026-11")]) expect(draw(value)).toContain('<a href="/app/bookings/options#fehlt-dpa">');
  });
});

describe("the sheet otherwise", () => {
  it("is the form, with both given and while the state is not read yet (the database decides then)", () => {
    for (const value of [state(true, "no"), null]) {
      const html = draw(value);
      expect(html).toContain("data-add-booking");
      expect(html).not.toContain("data-agreement");
      expect(text(html)).toContain(de.app.bookings.add.save);
    }
  });
});
