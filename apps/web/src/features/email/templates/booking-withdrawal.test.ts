import { afterEach, describe, expect, it, vi } from "vitest";

import { COMPANY } from "@/features/legal/company";
import { earlyEndHint, withdrawalForm, withdrawalNotice, type NoticeLine, type Trader } from "@/features/legal/visitor-withdrawal";
import { parseCalendar } from "@/lib/ics";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { EmailMessage } from "../types";

import { BookingMailError, bookingEmail, type BookingMailInput, type BookingMailKind } from "./booking-mail";
import { emailTranslator, type EmailLocale } from "./render";

/**
 * A paid appointment's e-mails (ADR 0143): the confirmation as the confirmation of the contract, the way to withdraw in
 * the later ones, and the two e-mails of a declaration of withdrawal.
 */

const MESSAGES = { de, en, ar } as const;
const SITE = "https://linkyo.app";
const ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const MANAGE = { link: `${SITE}/de/termin#tok.en`, code: "ABCD2345EF" };
const LOCALES = ["de", "en", "ar"] as const;
const t = (locale: EmailLocale) => emailTranslator(locale, MESSAGES[locale]);
const bare = (text: string) => text.replace(/[\u2066-\u2069]/g, "");
const TRADER: Trader = { name: "Mila Sol", address: "Lange Reihe 5\n20099 Hamburg", phone: "+49 40 1234567", email: "hallo@mila.example" };

const booking = (extra: Record<string, unknown> = {}) => ({
  id: ID,
  reference: "LY-7K2M9Q",
  status: "confirmed",
  sequence: 0,
  tokenVersion: 1,
  startsAt: "2027-03-10T09:00:00+00:00",
  endsAt: "2027-03-10T10:00:00+00:00",
  minutes: 60,
  serviceTitle: "Farbberatung",
  priceMode: "fixed",
  priceCents: 9900,
  currency: "EUR",
  placeKind: "studio",
  placeLabel: "Studio Neustadt",
  placeDetail: "Lange Reihe 5, 20099 Hamburg",
  source: "visitor",
  ...extra,
});
const owner = (locale: EmailLocale, extra: Record<string, unknown> = {}) => ({
  username: "mila",
  displayName: "Mila",
  email: "konto@mila.example",
  locale,
  timeZone: "Europe/Berlin",
  discreet: false,
  replyTo: null,
  policy: "Neue Bedingungen von heute.",
  paymentNote: "Neuer Zahlungsweg",
  cancelUntilMinutes: 1440,
  legal: { name: "Mila Sol", address: "Neue Straße 1, 20099 Hamburg", email: "neu@mila.example" },
  ...extra,
});
const agreement = (extra: Record<string, unknown> = {}) => ({
  username: "mila",
  description: "Typ und Farben, mit Mappe.\nBitte ungeschminkt kommen.",
  withdrawal: "standard",
  priceCents: 6900,
  currency: "EUR",
  trader: TRADER,
  terms: { policy: "Absage bis 24 h vorher kostenlos.", paymentNote: "Bar oder Karte im Studio", cancelUntilMinutes: 1440 },
  earlyText: "Ich verlange ausdrücklich, dass Mila am Termin beginnt.",
  earlyAt: "2027-03-01T07:30:00+00:00",
  contractAt: "2027-03-01T07:30:00+00:00",
  withdrawUntil: "2027-03-15T23:00:00+00:00",
  withdrawnAt: null,
  ...extra,
});

function mailOf(kind: BookingMailKind, locale: EmailLocale, snapshot: Record<string, unknown>, extra: Partial<BookingMailInput> = {}) {
  return bookingEmail(
    { kind, recipient: kind.startsWith("owner_") ? "owner" : "visitor", snapshot: { kind, ...snapshot }, site: SITE, sender: "termine@mail.linkyo.app", ownHosts: ["linkyo.app"], now: new Date("2027-03-01T08:00:00Z"), ...extra },
    t(locale),
  );
}
const paid = (kind: BookingMailKind, locale: EmailLocale, agreed: Record<string, unknown> = {}, extra: Partial<BookingMailInput> = { manage: { ...MANAGE, link: `${SITE}/${locale}/termin#tok.en` } }) =>
  mailOf(kind, locale, { booking: booking(), visitor: { name: "Ana Lima", email: "ana@example.com", locale, timeZone: "Europe/Berlin" }, owner: owner(locale), agreement: agreement(agreed) }, extra);

const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((match) => (match[1] ?? "").replaceAll("&amp;", "&"));
const unescaped = (html: string) => html.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");
/** What somebody gets who copies the e-mail's words. */
const copied = (html: string) => unescaped(html.replace(/<br>|<\/p>/g, "\n").replace(/<[^>]*>/g, ""));
const withdrawHref = (locale: string) => `${SITE}/${locale}/termin?widerruf=mila#tok.en`;
const attached = (mail: EmailMessage) => {
  const content = mail.attachments?.[0]?.content;
  return content === undefined ? null : parseCalendar(new TextDecoder().decode(content));
};

describe("the confirmation of a paid appointment is the confirmation of the contract", () => {
  it("names the price, the terms and the trader as agreed, not as they are today", () => {
    const { text } = paid("confirmation", "de");
    expect(text).toMatch(/Gesamtpreis: 69\s€, alle Steuern und Kosten enthalten/);
    expect(text).not.toMatch(/99\s€/);
    expect(text).toContain("Bezahlung: Bar oder Karte im Studio");
    expect(text).toContain("Absage bis 24 h vorher kostenlos.");
    expect(text).not.toMatch(/Neuer Zahlungsweg|Neue Bedingungen/);
    expect(text).toContain("Dein Vertragspartner, nach eigener Angabe Unternehmer: Mila Sol, Lange Reihe 5, 20099 Hamburg, Telefon +49 40 1234567, E-Mail hallo@mila.example");
    expect(text).toContain("Diese E-Mail ist deine Vertragsbestätigung. Bewahre sie auf.");
  });

  it("says what the service is in the creator's words, in full and in every language", () => {
    for (const locale of LOCALES) expect(bare(paid("confirmation", locale).text), locale).toContain(": Typ und Farben, mit Mappe. Bitte ungeschminkt kommen.\n");
    expect(paid("confirmation", "de").text).toContain("Was: Farbberatung\nBeschreibung: Typ und Farben, mit Mappe. Bitte ungeschminkt kommen.\n");
    expect(paid("confirmation", "de", { description: null }).text).not.toContain("Beschreibung");
    // A discreet e-mail keeps it out of the preview, like the service itself.
    const discreet = mailOf("confirmation", "de", { booking: booking(), visitor: { name: "Ana", email: "ana@example.com", locale: "de", timeZone: "Europe/Berlin" }, owner: owner("de", { discreet: true }), agreement: agreement() }, { manage: MANAGE });
    expect(discreet.text.indexOf("Beschreibung:")).toBeGreaterThan(discreet.text.indexOf("Gesamtpreis"));
  });

  it("keeps what was agreed to the letter where it holds an address: to be copied as it is, and never a link", () => {
    const agreed = { description: "Mehr auf https://mila.example/farben", terms: { policy: "Alle Bedingungen: www.mila.example/agb", paymentNote: "PayPal an mila@paypal.example oder Karte über sumup.link/mila", cancelUntilMinutes: 1440 } };
    for (const kind of ["confirmation", "reminder"] as const) {
      const mail = paid(kind, "de", agreed);
      for (const words of [mail.text, copied(mail.html)]) {
        expect(words, kind).toContain("Bezahlung: PayPal an mila@paypal.example oder Karte über sumup.link/mila");
        expect(words, kind).toContain("Alle Bedingungen: www.mila.example/agb");
        if (kind === "confirmation") expect(words).toContain("Beschreibung: Mehr auf https://mila.example/farben");
        expect(words, kind).not.toMatch(/Link entfernt|[\u200b-\u200d\ufdd0]/);
      }
      // In the HTML, which mail clients show, no address stands in one piece.
      expect(mail.html, kind).not.toMatch(/paypal\.example|www\.mila|sumup\.link|https:\/\/mila\.example/);
      expect(mail.html, kind).toContain("sumup<span>.</span>link/mila");
    }
  });

  it("names the service and the place as they were agreed; only the subject and the calendar have no address", () => {
    const place = "Lange Reihe 5, Eingang: www.mila.example/anfahrt";
    const about = { booking: booking({ serviceTitle: "Kurs Canva.com für Anfänger", placeDetail: place }), visitor: { name: "Ana", email: "ana@example.com", locale: "de", timeZone: "Europe/Berlin" }, owner: owner("de") };
    for (const kind of ["confirmation", "updated", "cancelled"] as const) {
      const mail = mailOf(kind, "de", { ...about, agreement: agreement({ description: null }) }, { manage: MANAGE });
      for (const words of [mail.text, copied(mail.html)]) {
        expect(words, kind).toContain("Was: Kurs Canva.com für Anfänger");
        expect(words, kind).toContain(place);
      }
      expect(mail.html, kind).not.toMatch(/>[^<]*(Canva\.com|www\.mila)/);
      expect(mail.subject, kind).toContain("Kurs [Link entfernt] für Anfänger");
      expect(hrefs(mail.html).join(" "), kind).not.toMatch(/canva|mila\.example/i);
      const event = attached(mail)?.components.find((part) => part.name === "VEVENT");
      expect(JSON.stringify(event), kind).not.toMatch(/Canva\.com|mila\.example/);
    }
    // A home visit's address is typed by whoever books, for any mailbox: no address of a website in it, agreed or not.
    const visit = { ...about, booking: booking({ placeKind: "visit", placeLabel: "Hausbesuch", placeDetail: null }), visitor: { ...about.visitor, address: "Weg 1, evil.example/login" } };
    for (const kind of ["confirmation", "cancelled"] as const) expect(mailOf(kind, "de", { ...visit, agreement: agreement() }, { manage: MANAGE }).text, kind).toContain("Weg 1, [Link entfernt]");
    // Nothing was agreed for a price: as ever.
    expect(mailOf("confirmation", "de", about, { manage: MANAGE }).text).toContain("Was: Kurs [Link entfernt] für Anfänger");
  });

  it("still takes every address out of the texts of a free appointment", () => {
    const free = mailOf("confirmation", "de", { booking: booking(), visitor: { name: "Ana", email: "ana@example.com", locale: "de", timeZone: "Europe/Berlin" }, owner: owner("de", { policy: "Siehe www.mila.example/agb", paymentNote: "sumup.link/mila" }) }, { manage: MANAGE });
    expect(free.text).toContain("Bezahlung: [Link entfernt]");
    expect(free.text).toContain("Siehe [Link entfernt]");
  });

  it("says the last day of the right in Berlin, not the day after it, and what the visitor declared and when", () => {
    const { text } = paid("confirmation", "de");
    expect(text).toContain("Die Widerrufsfrist läuft bis Montag, 15. März 2027.");
    expect(text).toContain("Das hast du am Montag, 1. März 2027 um 08:30 Uhr erklärt: „Ich verlange ausdrücklich, dass Mila am Termin beginnt.“");
  });

  it("carries the law's notice, the hint and the form word for word, in German in every language, in both parts", () => {
    const url = `${SITE}/de/termin?widerruf=mila`;
    const words = [...withdrawalNotice(TRADER, url), { kind: "text", text: earlyEndHint(TRADER.name) } satisfies NoticeLine, ...withdrawalForm(TRADER)].map((line) => line.text);
    for (const locale of LOCALES) {
      const mail = paid("confirmation", locale);
      const german = [...mail.html.matchAll(/<div lang="de" dir="ltr">\n([\s\S]*?)\n<\/div>/g)].map((match) => match[1] ?? "");
      expect(german).toHaveLength(3);
      const shown = german.flatMap((part) => [...part.matchAll(/<(?:h3|p|li)[^>]*>(?:<strong>)?([\s\S]*?)(?:<\/strong>)?<\/(?:h3|p|li)>/g)].map((match) => unescaped(match[1] ?? "")));
      expect(shown, locale).toEqual(words);
      // The text part has the same lines in the same order.
      const from = mail.text.indexOf("Widerrufsbelehrung\n\nWiderrufsrecht");
      const lines = mail.text.slice(from).split("\n").filter(Boolean).map((line) => line.replace(/^- /, ""));
      expect(lines.slice(0, words.length), locale).toEqual(words);
      expect(mail.html).toContain(MESSAGES[locale].email.booking.agreement.noticeIntro);
    }
  });

  it("stays under 100 KB, fetches nothing, and is the same again when it is sent again", () => {
    const fetched = vi.spyOn(globalThis, "fetch");
    for (const locale of LOCALES) {
      const mail = paid("confirmation", locale);
      expect(new TextEncoder().encode(mail.html).length, locale).toBeLessThan(100_000);
      expect(mail.html).not.toMatch(/<img|<link |src=|url\(|underline/i);
      expect(paid("confirmation", locale)).toEqual(mail);
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it("says why there is no right for the two exceptions, without a link, a period or a notice", () => {
    for (const [withdrawal, words] of [["leisure", "§ 312g Abs. 2 Nr. 9 BGB"], ["urgent", "§ 312g Abs. 2 Nr. 11 BGB"]] as const) {
      const mail = paid("confirmation", "de", { withdrawal, earlyText: null, earlyAt: null, withdrawUntil: null });
      expect(mail.text).toContain("Diesen Vertrag kannst du nicht widerrufen");
      expect(mail.text).toContain(words);
      expect(mail.text).not.toMatch(/Vertrag widerrufen|Widerrufsbelehrung|Widerrufsfrist/);
      expect(mail.text).toContain("Dein Vertragspartner");
      expect(hrefs(mail.html).some((href) => href.includes("widerruf"))).toBe(false);
    }
  });

  it("keeps a trader's name to the letter, but no mail client makes a link of it", () => {
    const { text, html } = paid("confirmation", "de", { trader: { ...TRADER, name: "Dr.med. Sol https://evil.example/x" } });
    for (const words of [text, copied(html)]) expect(words).toContain("nach eigener Angabe Unternehmer: Dr.med. Sol https://evil.example/x, Lange Reihe 5");
    expect(html).not.toMatch(/https:\/\/evil|evil\.example/);
  });

  it("leaves a free appointment and one the creator entered as they were", () => {
    const mail = mailOf("confirmation", "de", { booking: booking(), visitor: { name: "Ana", email: "ana@example.com", locale: "de", timeZone: "Europe/Berlin" }, owner: owner("de") }, { manage: MANAGE });
    expect(mail.text).toMatch(/Preis: 99\s€/);
    expect(mail.text).not.toMatch(/widerruf|Vertrag/i);
  });

  it("fails the row when the agreement cannot be read, instead of confirming without the contract", () => {
    expect(() => paid("confirmation", "de", { username: null })).toThrow(BookingMailError);
  });
});

describe("the way to withdraw in the later e-mails", () => {
  it("is in each of them as a link of its own, with the booking's token after the #", () => {
    for (const locale of LOCALES) {
      for (const kind of ["confirmation", "request_received", "updated", "reminder", "cancelled"] as const) {
        const mail = paid(kind, locale);
        expect(hrefs(mail.html).filter((href) => href.includes("widerruf")), `${kind} ${locale}`).toEqual([withdrawHref(locale)]);
        expect(mail.text, `${kind} ${locale}`).toContain(`${MESSAGES[locale].email.booking.agreement.withdrawLink} (${withdrawHref(locale)})`);
        if (kind !== "confirmation") expect(mail.text, kind).not.toMatch(/Widerrufsbelehrung|Vertragsbestätigung|confirmation of the contract/);
      }
    }
  });

  it("is never in a declined request, for an exception, or once the withdrawal has arrived", () => {
    expect(paid("declined", "de").text).not.toContain("widerruf");
    expect(paid("reminder", "de", { withdrawal: "leisure" }).text).not.toContain("widerruf");
    expect(paid("cancelled", "de", { withdrawnAt: "2027-03-02T08:00:00+00:00" }).text).not.toContain("widerruf");
  });

  it("comes back while the appointment stands: the withdrawal came too late, and the creator moved it to a new day", () => {
    for (const kind of ["updated", "reminder"] as const) expect(hrefs(paid(kind, "de", { withdrawnAt: "2027-03-02T08:00:00+00:00" }).html), kind).toContain(withdrawHref("de"));
  });

  it("goes without the token once there is no manage link any more", () => {
    expect(hrefs(paid("cancelled", "de", {}, {}).html)).toContain(`${SITE}/de/termin?widerruf=mila`);
  });
});

const DECLARED = { id: "77777777-2222-4333-8444-555555555555", receivedAt: "2027-03-01T07:59:00+00:00", name: "Ana Lima", contract: "LY-7K2M9Q", creator: null, email: "ana@example.com", locale: "de", named: true, sure: true, outcome: "cancelled", stays: false };
const CONTACT = { name: "Mila Sol", email: "hallo@mila.example", phone: "+49 40 1234567" };
const receipt = (locale: EmailLocale, declared: Record<string, unknown> = {}, snapshot: Record<string, unknown> = {}) =>
  mailOf("withdrawal", locale, {
    recipient: "visitor",
    locale,
    withdrawal: { ...DECLARED, locale, ...declared },
    owner: owner(locale),
    contact: CONTACT,
    visitor: { name: "Ana Lima", email: "ana@example.com", locale, timeZone: "Europe/Berlin" },
    booking: booking({ status: "cancelled_visitor", sequence: 1 }),
    ...snapshot,
  });

describe("the receipt of a withdrawal (§ 356a (4) BGB)", () => {
  it("names the date, the time and what was declared, and what became of the appointment and the money", () => {
    const mail = receipt("de");
    expect(mail).toMatchObject({ to: "ana@example.com", subject: "Dein Widerruf ist eingegangen", tag: "booking-withdrawal", fromName: "Mila über Linkyo" });
    expect(mail.text).toContain("Eingangsbestätigung: Dein Widerruf ist am Montag, 1. März 2027 um 08:59 Uhr (Mitteleuropäische Zeit, UTC+1) angekommen. Wir geben ihn sofort weiter.");
    expect(mail.text).toContain("- „Hiermit widerrufe ich den Vertrag über diesen Termin.“\n- Name: Ana Lima\n- Termin: LY-7K2M9Q\n- E-Mail: ana@example.com");
    expect(mail.text).toContain("Ob und wie weit der Widerruf wirksam ist, ist damit noch nicht geprüft.");
    expect(mail.text).toContain("Dein Termin am Mittwoch, 10. März 2027 um 10:00 Uhr ist abgesagt.");
    expect(mail.text).toContain("bekommst du dein Geld von Mila zurück, spätestens 14 Tage nach Eingang des Widerrufs.");
    expect(mail.text).toContain("Kontakt zu Mila: Mila Sol · +49 40 1234567 · hallo@mila.example");
    const calendar = attached(mail);
    expect(calendar?.properties.find((property) => property.name === "METHOD")?.value).toBe("CANCEL");
    expect(calendar?.components.find((part) => part.name === "VEVENT")?.properties.find((property) => property.name === "SEQUENCE")?.value).toBe("1");
  });

  it("never carries a manage link, a code or the creator's account address", () => {
    for (const locale of LOCALES) {
      const mail = receipt(locale);
      expect(mail.text + mail.html).not.toMatch(/termin#|ABCD2345EF|konto@mila/);
      expect(hrefs(mail.html)).toEqual([`${SITE}/${locale}/datenschutz#terminbuchung`]);
    }
  });

  it("says when the appointment still stands, and nothing about it when nobody is sure", () => {
    const stands = receipt("de", { outcome: "recorded", stays: true }, { booking: booking() });
    expect(stands.text).toContain("Dein Termin steht noch. Willst du nicht kommen, sag ihn auch ab.");
    expect(stands.text).not.toMatch(/ist abgesagt|Geld/);
    expect(stands.attachments).toBeUndefined();
    const unsure = receipt("de", { sure: false, outcome: null }, { booking: undefined });
    expect(unsure.text).toContain("Wir geben ihn sofort weiter.");
    expect(unsure.text).not.toMatch(/abgesagt|steht noch|Geld/);
    expect(unsure.replyTo).toBeUndefined();
    // Whatever a row held, only a sure one speaks of a booking.
    expect(receipt("de", { sure: false, outcome: "cancelled", stays: true }).text).not.toMatch(/ist abgesagt|steht noch/);
  });

  it("is from Linkyo alone while nobody can be named, in the declaration's language", () => {
    const mail = receipt("en", { sure: false, outcome: null, named: false, creator: "mila sommer studio" }, { owner: null, contact: null, booking: undefined, unknownCreator: true });
    expect(mail).toMatchObject({ fromName: "Linkyo", subject: "We have received your withdrawal" });
    expect(mail.text).toContain("We will pass it on as soon as it is clear who is meant.");
    expect(mail.text).toContain("- Booked with: mila sommer studio");
    expect(mail.text).toContain("\nLinkyo\n\n--");
    expect(mail.text).not.toMatch(/Contact |on behalf of/);
  });

  it("repeats what was typed without its links, on one line", () => {
    const mail = receipt("de", { name: "Ana\nwww.evil.example", contract: "Schau https://evil.example/x\nMassage am Montag", creator: "mila.example" }, {});
    expect(mail.text + mail.html).not.toMatch(/evil\.example|mila\.example(?!["\s<])/);
    expect(mail.text).toContain("- Termin: Schau [Link entfernt] Massage am Montag");
    expect(mail.text).toContain("- Gebucht bei: [Link entfernt]");
  });

  it("keeps the address of a page of ours, which says whom the withdrawal is for", () => {
    for (const creator of ["linkyo.app/mila", "https://linkyo.app/de/mila", "www.linkyo.app/@mila/"]) {
      for (const mail of [receipt("de", { creator }), told("de", { creator })]) {
        expect(mail.text, creator).toContain(`- Gebucht bei: ${creator}\n`);
        expect(hrefs(mail.html).join(" "), creator).not.toContain("mila");
      }
    }
    for (const creator of ["linkyo.app.evil.example/mila", "evil.example/linkyo.app/mila", "linkyo.app/mila?to=evil.example", "linkyo.app/mila evil.example/x", "https://mila@evil.example"])
      expect(receipt("de", { creator }).text, creator).not.toMatch(/evil\.example/);
  });

  it("goes out even where the address that was typed is none a mail server takes", () => {
    const typed = { email: "<vera@example.org>" };
    expect(receipt("de", typed).text).toContain("- E-Mail: <vera@example.org>");
    const owners = told("de", typed);
    expect(owners.to).toBe("konto@mila.example");
    expect(owners.replyTo).toBeUndefined();
    expect(() => receipt("de", typed, { visitor: { name: "Vera", email: "<vera@example.org>", locale: "de" } })).toThrow(BookingMailError);
  });

  it("answers where the creator answers, only when it is surely their booking", () => {
    const replying = owner("de", { replyTo: "post@mila.example" });
    expect(receipt("de", {}, { owner: replying }).replyTo).toBe("post@mila.example");
    expect(receipt("de", { sure: false, outcome: null }, { owner: replying, booking: undefined }).replyTo).toBeUndefined();
  });
});

const told = (locale: EmailLocale, declared: Record<string, unknown> = {}, snapshot: Record<string, unknown> = {}) =>
  mailOf("owner_withdrawal", locale, {
    recipient: "owner",
    locale,
    owner: owner(locale),
    dashboard: true,
    withdrawal: { ...DECLARED, reference: "LY-7K2M9Q", refundBy: "2027-03-15", ...declared },
    visitor: { name: "Ana Lima", email: "ana@example.com", locale: "de", timeZone: "Europe/Berlin" },
    booking: booking({ status: "cancelled_visitor", sequence: 1 }),
    ...snapshot,
  });

describe("the creator's e-mail about a withdrawal", () => {
  it("says who, when, what became of it and until when money goes back; an answer reaches the visitor", () => {
    const mail = told("de");
    expect(mail).toMatchObject({ to: "konto@mila.example", replyTo: "ana@example.com", fromName: "Linkyo", subject: "Ein Widerruf ist eingegangen", tag: "booking-owner-withdrawal" });
    expect(mail.text).toContain("Ein Widerruf von Ana Lima ist eingegangen, am Montag, 1. März 2027 um 08:59 Uhr (Mitteleuropäische Zeit, UTC+1).");
    expect(mail.text).toContain("Der Termin am Mittwoch, 10. März 2027 um 10:00 Uhr ist abgesagt, die Zeit ist wieder frei. Hast du schon Geld bekommen, zahle es bis zum 15. März 2027 zurück, auf demselben Weg.");
    expect(mail.text).toContain("Ist der Widerruf wirksam, darfst du keine Absagegebühr verlangen.");
    expect(mail.text).toContain("Buchungsnummer: LY-7K2M9Q");
    expect(hrefs(mail.html)).toEqual([`${SITE}/de/app/bookings`]);
    expect(attached(mail)?.properties.find((property) => property.name === "METHOD")?.value).toBe("CANCEL");
  });

  it("has its own words for a booking that was over, one that still stands, and none that surely matches", () => {
    const already = told("de", { outcome: "already" });
    expect(already.text).toContain("Der Termin war schon vorher abgesagt");
    expect(already.text).toContain("bis zum 15. März 2027 zurück");
    expect(told("de", { outcome: "recorded" }, { booking: booking() }).text).toContain("Der Termin steht weiter in deinen Buchungen");
    const unsure = told("de", { sure: false, outcome: null }, { booking: undefined, last: true });
    expect(unsure.text).toContain("Eine sicher passende Buchung haben wir nicht gefunden.");
    expect(unsure.text).toContain("ist das heute die letzte E-Mail");
    expect(unsure.text).not.toContain("Buchungsnummer:");
    for (const mail of [already, unsure]) expect(mail.attachments).toBeUndefined();
  });

  it("quotes the sentence in the language it was declared in", () => {
    expect(told("en").text).toContain("“Hiermit widerrufe ich den Vertrag über diesen Termin.”");
    expect(told("de", { locale: "ar" }).text).toContain("„\u2068أعلن بهذا انسحابي من العقد الخاص بهذا الموعد.\u2069“");
    expect(bare(told("ar", { locale: "en" }).text)).toContain("«I hereby withdraw from the contract for this appointment.»");
  });

  it("goes without a way into the dashboard where there is none", () => {
    const mail = told("de", {}, { dashboard: false });
    expect(hrefs(mail.html)).toEqual([]);
    expect(mail.text).not.toContain("/app/");
  });

  it("comes to Linkyo, in German, when nobody can be named", () => {
    const mail = told("de", { sure: false, outcome: null, creator: "Studio Sommer", reference: null }, { owner: null, dashboard: false, booking: undefined, unknownCreator: true });
    expect(mail.to).toBe(COMPANY.email);
    expect(mail.replyTo).toBe("ana@example.com");
    expect(mail.text).toContain("Ein Widerruf ohne erkennbaren Creator, eingegangen am Montag, 1. März 2027 um 08:59 Uhr");
    expect(mail.text).toContain("- Gebucht bei: Studio Sommer");
    expect(mail.text).not.toMatch(/deinen Buchungen|passende Buchung|\/app\//);
    // Whoever passes it on needs every word, and may click none.
    const typed = told("de", { sure: false, outcome: null, creator: "www.salon-mila.example", contract: "Haarschnitt, siehe salon-mila.example/termine", reference: null }, { owner: null, dashboard: false, booking: undefined, unknownCreator: true });
    for (const words of [typed.text, copied(typed.html)]) {
      expect(words).toContain("Gebucht bei: www.salon-mila.example");
      expect(words).toContain("Termin: Haarschnitt, siehe salon-mila.example/termine");
    }
    expect(typed.html).not.toMatch(/www\.salon|mila\.example/);
    expect(hrefs(typed.html)).toEqual([]);
  });

  it("reaches a legal notice's address in brackets, the only one left of a deleted account", () => {
    expect(told("de", {}, { owner: owner("de", { email: "<lena@legal.example>" }) }).to).toBe("lena@legal.example");
    expect(told("de", {}, { owner: owner("de", { email: "Lena<lena@legal.example>" }) }).to).toBe("lena@legal.example");
    expect(() => told("de", {}, { owner: owner("de", { email: "<lena at legal>" }) })).toThrow(BookingMailError);
  });

  it("keeps the service and the name out of both subjects, and out of a discreet preview", () => {
    for (const locale of LOCALES) {
      const words = MESSAGES[locale].email.booking;
      for (const kind of ["withdrawal", "owner_withdrawal"] as const) expect(words.subjectDiscreet[kind]).toBe(words.subject[kind]);
      const mail = told(locale, {}, { owner: owner(locale, { discreet: true }) });
      expect(mail.subject).toBe(told(locale).subject);
      expect(mail.html).toMatch(/display:none/);
    }
  });
});

describe("the sentence of the declaration", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is the same in all three files, and the one the form shows", () => {
    expect(en.email.booking.withdrawal.statementWords).toEqual(de.email.booking.withdrawal.statementWords);
    expect(ar.email.booking.withdrawal.statementWords).toEqual(de.email.booking.withdrawal.statementWords);
    for (const locale of LOCALES) {
      // The form's words are `booking.revoke.*`.
      const form = (MESSAGES[locale].booking as { revoke?: { statement?: string; stays?: string } }).revoke;
      if (form === undefined) continue;
      expect(form.statement).toBe(de.email.booking.withdrawal.statementWords[locale]);
      expect(form.stays).toBe(MESSAGES[locale].email.booking.withdrawal.stays);
    }
  });
});
