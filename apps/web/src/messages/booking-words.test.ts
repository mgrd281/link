import { describe, expect, it } from "vitest";

import ar from "./ar.json";
import de from "./de.json";
import en from "./en.json";

/*
 * ADR 0110 §1, "One spelling, one meaning" (plan B6 item 9): Arabic writes the tanween "ًا" and never "اً" (a codemod
 * turned the 113 old ones round), the tour dates' feeds say "عرض/عروض" so "موعد" only ever means a booked time, no
 * booking string reads like a checkout string (the § 312j labels must never be mistaken for each other), no sentence
 * names the person who booked by a role noun ("Kund:in"), and the old words the plan names are reworded.
 */

type Messages = Record<string, unknown>;
const FILES = { de, en, ar } as Record<"de" | "en" | "ar", Messages>;
const LOCALES = ["de", "en", "ar"] as const;

function leaves(node: unknown, prefix: string, out = new Map<string, string>()): Map<string, string> {
  if (typeof node === "string") out.set(prefix, node);
  else if (Array.isArray(node)) node.forEach((value, index) => leaves(value, `${prefix}.${String(index)}`, out));
  else if (node && typeof node === "object") for (const [key, value] of Object.entries(node)) leaves(value, prefix ? `${prefix}.${key}` : key, out);
  return out;
}

const flat = Object.fromEntries(LOCALES.map((locale) => [locale, leaves(FILES[locale], "")])) as Record<(typeof LOCALES)[number], Map<string, string>>;

/** The booking strings: the visitor's (`booking.*`), the dashboard's (`app.bookings.*`), the ones B6 adds elsewhere and the team's (`admin.bookings.*`). */
const BOOKING_PREFIXES = ["booking.", "app.bookings.", "app.home.bookings.", "app.welcome.bookings.", "app.edit.booking.", "app.palette.words.bookings", "admin.bookings."];
const isBooking = (key: string) => BOOKING_PREFIXES.some((prefix) => key.startsWith(prefix));

describe("one spelling, one meaning (ADR 0110 §1)", () => {
  it("writes the Arabic tanween as ًا, never اً, in the whole of ar.json", () => {
    const old = [...flat.ar].filter(([, text]) => text.includes("\u0627\u064B")).map(([key]) => key);
    expect(old).toEqual([]);
    expect([...flat.ar.values()].join("\n")).toContain("\u064B\u0627");
  });

  it("calls the tour dates عرض/عروض in Arabic, so موعد only means a booked time", () => {
    const feeds = [...flat.ar].filter(([key]) => key.startsWith("app.feeds."));
    expect(feeds.length).toBeGreaterThan(20);
    for (const [key, text] of feeds) expect(text, key).not.toMatch(/موعد|مواعيد/);
    expect(flat.ar.get("app.feeds.ownTitle")).toBe("عروضك الخاصة");
  });

  it("never lets a booking string equal a checkout string", () => {
    for (const locale of LOCALES) {
      const checkout = new Set([...flat[locale]].filter(([key]) => key.startsWith("checkout.")).map(([, text]) => text.trim()));
      const booking = [...flat[locale]].filter(([key]) => isBooking(key));
      expect(booking.length, locale).toBeGreaterThan(400);
      const same = booking.filter(([, text]) => checkout.has(text.trim())).map(([key]) => key);
      expect(same, locale).toEqual([]);
    }
  });

  it("names the person who booked by their name, never as Kund:in", () => {
    for (const locale of LOCALES)
      for (const [key, text] of flat[locale]) if (isBooking(key)) expect(text, `${locale} ${key}`).not.toMatch(/Kund(?::|\*|_|\/)?in|Kunde\b|Kunden\b/);
  });

  it("holds the reworded words of plan B6 items 8 and 9", () => {
    expect(LOCALES.map((locale) => flat[locale].get("creator.portfolio.contactCalendar"))).toEqual(["Termin buchen", "Book an appointment", "احجز موعدًا"]);
    expect(flat.de.get("app.welcome.kinds.business.description")).toBe("Leistungen, Terminbuchung, Kontakt");
    expect(flat.de.get("app.welcome.kinds.lawyer.description")).toBe("Kanzlei, Beratung, Terminbuchung");
    expect(flat.ar.get("app.welcome.blocks.booking")).toBe("احجز موعدًا");
  });

  it("calls the question about health and secrecy the same everywhere, and says the same after a yes", () => {
    for (const locale of LOCALES) {
      const say = (key: string) => flat[locale].get(`app.bookings.${key}`);
      expect(new Set(["options.health.label", "options.health.short", "setup.legal.health"].map(say)).size, locale).toBe(1);
      expect(say("setup.health.why"), locale).toBe(say("options.health.closed"));
      expect(say("home.healthTask.title"), locale).toBe(say("gate.reasons.health"));
    }
  });

  it("names both texts before they are accepted: the contract and the booking rules in the terms", () => {
    const both = { de: ["Regeln zur Terminbuchung in den AGB", "Vertrag zur Auftragsverarbeitung"], en: ["booking rules in the terms and conditions", "data processing agreement"], ar: ["قواعد حجز المواعيد في الشروط والأحكام", "اتفاقية معالجة البيانات"] } as const;
    for (const locale of LOCALES) {
      const agree = flat[locale].get("app.bookings.options.dpa.agree") ?? "";
      for (const text of both[locale]) expect(agree, locale).toContain(text);
      // The word on the button is the word in the sentence.
      expect(agree, locale).toContain(flat[locale].get("app.bookings.options.dpa.accept") ?? "-");
    }
  });
});
