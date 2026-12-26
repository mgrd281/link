import { describe, expect, it } from "vitest";

import { holdsLink, LINK_REMOVED, stripLinks } from "./strip-links";

/** ADR 0110 §10: a creator's text in a visitor's e-mail carries no address, whatever way it was written. */
describe("stripLinks", () => {
  const removed = LINK_REMOVED.de;

  it("replaces addresses with a scheme", () => {
    for (const text of ["https://evil.example/login", "http://evil.example", "HTTPS://EVIL.EXAMPLE/x", "ftp://files.example/a", "mailto:help@evil.example", "javascript:alert(1)", "data:text/html,hi"]) {
      expect(stripLinks(`Vorher ${text} nachher`), text).toBe(`Vorher ${removed} nachher`);
    }
  });

  it("replaces www. and bare domains, with their paths", () => {
    expect(stripLinks("Infos auf www.evil.example")).toBe(`Infos auf ${removed}`);
    expect(stripLinks("Infos auf WWW.Evil.Example/x")).toBe(`Infos auf ${removed}`);
    expect(stripLinks("Zahle vorab auf bank-login.de/konto?id=1")).toBe(`Zahle vorab auf ${removed}`);
    expect(stripLinks("sub.domain.co.uk und mehr")).toBe(`${removed} und mehr`);
    expect(stripLinks("Port: evil.example:8080/x")).toBe(`Port: ${removed}`);
  });

  it("replaces punycode, internationalised names and full-width or ideographic dots", () => {
    expect(stripLinks("xn--bcher-kva.de")).toBe(removed);
    expect(stripLinks("bücher.de")).toBe(removed);
    expect(stripLinks("evil．example")).toBe(removed);
    expect(stripLinks("evil。example")).toBe(removed);
    expect(stripLinks("evil｡example")).toBe(removed);
    expect(stripLinks("موقع.example")).toBe(removed);
  });

  it("replaces a domain in capital letters", () => {
    for (const text of [
      "PAYPAL-HILFE.COM/LOGIN",
      "Paypal-Hilfe.Com/login",
      "Paypal-Hilfe.Com",
      "LINKYO-KONTO.DE",
      "Linkyo-Konto.De",
      "PAYPAL.DE",
      "KONTO.SPARKASSE",
      "Paypal.Me/mila",
      "T.ME/MILA",
      "Bit.Ly/x",
      "Evil.Example/x",
      "LINKYO-HILFE.INFO",
      "LINKYO.SUPPORT",
      "LINKYO-HILFE.AT",
      "LINKYO-KONTO.ICU/LOGIN",
      "LINKYO.SECURITY/X",
    ])
      expect(stripLinks(`Jetzt ${text} öffnen`), text).toBe(`Jetzt ${removed} öffnen`);
  });

  it("replaces a domain whose ending has no Latin letters", () => {
    for (const text of ["пример.рф/вход", "ПРИМЕР.РФ", "موقع.شبكة/دخول", "例え.中国/x", "пример.онлайн/вход"]) expect(stripLinks(`Jetzt ${text} öffnen`), text).toBe(`Jetzt ${removed} öffnen`);
  });

  it("replaces a server's number where something of it is to be opened", () => {
    for (const text of ["185.12.14.3/login", "185.12.14.3:8080/login", "185.12.14.3:8080"]) expect(stripLinks(`Jetzt ${text} öffnen`), text).toBe(`Jetzt ${removed} öffnen`);
    for (const text of ["Version 1.2.3.4", "030.12.34.56/57", "10.3.2027/11.3.2027"]) expect(stripLinks(text), text).toBe(text);
  });

  // The receipt of a withdrawal repeats what names the contract (§ 356a (4) BGB); LY is a country's ending, too.
  it("never takes a booking number, whatever stands around it", () => {
    for (const text of [
      "Buchungsnr.LY-7K2M9Q, Farbberatung am 10. März",
      "Buchungs-Nr.LY-7K2M9Q",
      "BUCHUNGSNUMMER.LY-7K2M9Q",
      "Nr.LY 7K2M9Q",
      "nr.ly-7k2m9q",
      "nr.ly 7k2m9q",
      "Nr.LY7K2M9Q",
      "Booking no.LY-ABCDEF",
      "رقم الحجز.LY-7K2M9Q",
      "LY-7K2M9Q",
    ])
      expect(stripLinks(text), text).toBe(text);
    expect(stripLinks("LY-7K2M9Q.am 10. März")).toBe(`LY-7K2M9Q ${removed} 10. März`);
    expect(stripLinks("ly-abcdef.com/login")).toBe(`ly-abcdef ${removed}`);
    expect(stripLinks("evil.ly/abcdef und bit.ly")).toBe(`${removed} und ${removed}`);
  });

  it("never takes a name, a title or an abbreviation written without a space", () => {
    for (const text of [
      "Dr.Li",
      "Dr.Li Wei",
      "Dr.Ng",
      "Hr.Li",
      "Dr.De Vries",
      "DR.DE VRIES",
      "Fr.De Boer",
      "Maria.De Souza",
      "Mrs.De Witt",
      "Dr.Dev Patel",
      "Dr.Ch.Meier",
      "Lena M.Li",
      "Praxis Dr.med.Lena Huber",
      "Dr.med. Lena Huber",
      "Dr.med.dent.Weber",
      "Dr.rer.nat.Weber",
      "Bitte klingeln.Li Studio",
      "Zimmer inkl.TV",
      "ZIMMER INKL.TV",
      "Haus 2.EG",
      "1.St/links",
      "Augen.Li/Re",
      "FARBBERATUNG.AM 10. MÄRZ",
      "د.نور/د.سامي",
      "أ.علي/أ.سمير",
      "موعد.غدا/صباحا",
      "ул.Ленина/5",
      "г.Москва/центр",
    ])
      expect(stripLinks(text), text).toBe(text);
  });

  it("replaces e-mail addresses whole", () => {
    for (const text of ["support@evil.example", "SUPPORT@EVIL.EXAMPLE", "Hilfe@Konto.Sparkasse", "помощь@пример.клуб"]) expect(stripLinks(`Schreib an ${text} bitte`), text).toBe(`Schreib an ${removed} bitte`);
  });

  it("keeps the sentence's own punctuation", () => {
    expect(stripLinks("Mehr unter evil.example.")).toBe(`Mehr unter ${removed}.`);
    expect(stripLinks("(siehe https://evil.example/a)")).toBe(`(siehe ${removed})`);
  });

  it("leaves ordinary words, times, prices and abbreviations alone", () => {
    for (const text of ["z. B. Rücken", "z.B. Rücken", "ca. 30 Min.", "Mo.–Fr. 9.30 Uhr", "ab 39,00 €", "Massage 60 Min. · Studio", "Hausbesuch in Berlin-Mitte", "تدليك لمدة ٦٠ دقيقة", "St.Pauli", "ST.PAULI", "St.Pauli/Altona", "z.Hd. Frau Sol", "Dr.Müller", "Do.Fr. geschlossen", "Bitte pünktlich.Am Eingang klingeln", "60 Min.In der Praxis", "شكرا.أراك غدا", "Спасибо.До встречи"]) {
      expect(stripLinks(text), text).toBe(text);
    }
  });

  it("speaks the e-mail's language", () => {
    expect(stripLinks("evil.example", "en")).toBe("[link removed]");
    expect(stripLinks("evil.example", "ar")).toBe("[تمت إزالة الرابط]");
  });

  it("an owner text that holds a URL comes out without it (the e-mail case)", () => {
    const policy = "Absagen bis 24 h vorher. Bezahlung vorab: https://pay.evil.example/mila oder paypal.me/mila";
    const out = stripLinks(policy);
    expect(out).toBe(`Absagen bis 24 h vorher. Bezahlung vorab: ${removed} oder ${removed}`);
    expect(holdsLink(out)).toBe(false);
    expect(holdsLink(policy)).toBe(true);
  });
});
