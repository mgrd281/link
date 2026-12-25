import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { bookingsCancelled, type BookingsCancelledData } from "./bookings-cancelled";
import { emailTranslator, type EmailLocale } from "./render";

/** The e-mail to a creator whose future bookings the team cancelled (ADR 0110 §15). */

const MESSAGES = { de, en, ar } as const;
const LOCALES: readonly EmailLocale[] = ["de", "en", "ar"];
const SITE = "https://linkyo.app";
const REASON = "Verkauft Termine in einem Studio, das es nicht gibt.";

const mail = (locale: EmailLocale, change: Partial<BookingsCancelledData> = {}) =>
  bookingsCancelled(
    {
      to: "mila@example.com",
      locale,
      page: "linkyo.app/mila",
      count: 3,
      // Late in the evening in UTC, the next day in Berlin.
      cancelledAt: new Date("2027-02-03T23:30:00Z"),
      decidedAt: new Date("2027-01-30T10:00:00Z"),
      ground: "terms",
      reason: ` ${REASON}\n`,
      site: SITE,
      contact: "hallo@linkyo.app",
      ...change,
    },
    emailTranslator(locale, MESSAGES[locale]),
  );
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? "");

describe("the e-mail about a mass cancellation", () => {
  it("says what was cancelled and when, who tells the visitors, why, how to get a copy and how to object, in this order", () => {
    const { subject, tag, text, to } = mail("de");
    expect({ subject, tag, to }).toEqual({ subject: "Wir haben 3 künftige Buchungen auf deiner Seite abgesagt", tag: "bookings-cancelled", to: "mila@example.com" });
    const order = [
      "Hallo,",
      "Unser Team hat am 04.02.2027 3 künftige Buchungen auf deiner Seite linkyo.app/mila abgesagt. Das hat ein Mensch entschieden, kein Programm.",
      "Wer schon eine E-Mail zu seinem Termin bekommen hat, bekommt von uns auch die Absage. Allen anderen sag bitte selbst Bescheid.",
      "Warum",
      "Grundlage ist unsere Entscheidung vom 30.01.2027, die deine Buchungen angehalten hat. Das haben wir damals festgestellt:",
      `„${REASON}“`,
      `Grundlage: Der Inhalt verstößt gegen unsere Allgemeinen Geschäftsbedingungen (${SITE}/de/agb).`,
      "Abgesagt haben wir die Termine zum Schutz deiner Besucher.",
      "Brauchst du deine Buchungen als Datei und kannst dich nicht anmelden, schreib uns an hallo@linkyo.app. Wir senden sie dir innerhalb von 30 Tagen.",
      "Wenn du nicht einverstanden bist",
      "Schreib uns an hallo@linkyo.app und erkläre, was aus deiner Sicht falsch ist. Ein Mensch prüft es noch einmal und antwortet dir. Der Weg zu den Gerichten steht dir immer offen.",
      "Dein Linkyo-Team",
    ];
    let from = 0;
    for (const part of order) {
      const at = text.indexOf(part, from);
      expect(at, part).toBeGreaterThanOrEqual(from);
      from = at + part.length;
    }
  });

  it("counts one, two and many as each language does", () => {
    const said = (locale: EmailLocale, count: number) => {
      const { subject, text } = mail(locale, { count });
      return [subject, text.split("\n")[2]];
    };
    expect(said("de", 1)).toEqual(["Wir haben 1 künftige Buchung auf deiner Seite abgesagt", "Unser Team hat am 04.02.2027 1 künftige Buchung auf deiner Seite linkyo.app/mila abgesagt. Das hat ein Mensch entschieden, kein Programm."]);
    expect(said("en", 1)).toEqual(["We cancelled 1 future booking on your page", "On 02/04/2027 our team cancelled 1 future booking on your page linkyo.app/mila. A person decided this, not a program."]);
    expect(said("en", 200)[0]).toBe("We cancelled 200 future bookings on your page");
    expect([1, 2, 3, 11, 100].map((count) => said("ar", count)[0])).toEqual([
      "ألغينا حجزًا قادمًا واحدًا على صفحتك",
      "ألغينا حجزين قادمين على صفحتك",
      "ألغينا 3 حجوزات قادمة على صفحتك",
      "ألغينا 11 حجزًا قادمًا على صفحتك",
      "ألغينا 100 حجز قادم على صفحتك",
    ]);
    for (const count of [1, 2, 3, 11, 100]) expect(said("ar", count)[1], String(count)).toMatch(/^ألغى فريقنا بتاريخ .*2027.* على صفحتك linkyo\.app\/mila\. اتخذ هذا القرار إنسان وليس برنامجًا\.$/);
  });

  it("names the law or the terms, as the decision did", () => {
    for (const locale of LOCALES) {
      const { statement } = MESSAGES[locale].email;
      const illegal = mail(locale, { ground: "illegal" }).text;
      expect(illegal, locale).toContain(statement.groundIllegal);
      expect(illegal, locale).not.toContain("/agb");
      const terms = mail(locale).text;
      expect(terms, locale).toContain(statement.groundTerms.replace("{terms}", `${SITE}/${locale}/agb`));
      expect(terms, locale).not.toContain(statement.groundIllegal);
    }
  });

  it.each(LOCALES)("%s: repeats the team's words as they are, leaves no key or placeholder, links to nothing and loads nothing", (locale) => {
    const { html, text, subject } = mail(locale, { reason: "Preise <b>falsch</b> & {count} „doppelt“" });
    expect(text).toContain("Preise <b>falsch</b> & {count} „doppelt“");
    expect(html).toContain("Preise &lt;b&gt;falsch&lt;/b&gt; &amp; {count} „doppelt“");
    const plain = mail(locale);
    expect(`${subject}\n${plain.text}`).not.toMatch(/[{}#]|email\.\w+\./);
    expect(hrefs(html)).toEqual([]);
    expect(html).not.toMatch(/<img|<link |src=|url\(/i);
    expect(html).toContain(`<html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}">`);
  });

  it("keeps the direction of the team's words inside the Arabic e-mail, and adds no mark to the others", () => {
    expect(mail("ar").text).toContain(`„\u2068${REASON}\u2069“`);
    for (const locale of ["de", "en"] as const) expect(mail(locale).text, locale).not.toMatch(/[\u2068\u2069]/);
  });

  it("names no visitor, and nobody who would have checked the decision but a person", () => {
    // What the e-mail is made of holds no visitor at all; the words speak of "deine Besucher" only.
    for (const locale of LOCALES) {
      const said = Object.values(MESSAGES[locale].email.bookingsCancelled).join(" ");
      expect([...said.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).filter((name) => !["date", "page", "email"].includes(name ?? "")), locale).toEqual([]);
      expect(said, locale).not.toMatch(/Anwalt|lawyer|محام/i);
    }
  });
});
