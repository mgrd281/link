import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { fanConfirm } from "./fan-confirm";
import { emailTranslator, renderEmail, senderName, type EmailLocale } from "./render";

const MESSAGES = { de, en, ar } as const;
const data = (locale: EmailLocale, name = "Mila Hart") => ({
  to: "lena@example.de",
  locale,
  name,
  page: "linkyo.app/mila",
  confirmUrl: `https://linkyo.app/${locale}/fans/confirm?t=${"c".repeat(43)}`,
  unsubscribeUrl: `https://linkyo.app/${locale}/fans/unsubscribe?t=${"u".repeat(43)}`,
  days: 7,
});

describe("the fan list's confirmation e-mail (ADR 0122)", () => {
  it("asks once, names the creator as the list's owner and Linkyo as the sender on their behalf, and can be left", () => {
    const mail = fanConfirm(data("de"), emailTranslator("de", de));
    expect(mail.tag).toBe("fan-confirm");
    expect(mail.to).toBe("lena@example.de");
    expect(mail.subject).toBe("Bitte bestätigen: Neuigkeiten von Mila Hart");
    expect(mail.fromName).toBe("Mila Hart über Linkyo");
    for (const body of [mail.text, mail.html]) {
      let from = 0;
      for (const needle of [
        "linkyo.app/mila",
        "Anmeldung bestätigen",
        "Der Link gilt 7 Tage.",
        "Warst du das nicht? Dann musst du nichts tun.",
        "Verantwortlich für die Fan-Liste ist Mila Hart.",
        "Abmelden",
      ]) {
        const at = body.indexOf(needle, from);
        expect(at, needle).toBeGreaterThanOrEqual(from);
        from = at + needle.length;
      }
    }
    expect(mail.text).toContain(`Abmelden: https://linkyo.app/de/fans/unsubscribe?t=${"u".repeat(43)}`);
    expect(mail.html).toContain(`href="https://linkyo.app/de/fans/confirm?t=${"c".repeat(43)}"`);
    expect(mail.html).toContain(`href="https://linkyo.app/de/fans/unsubscribe?t=${"u".repeat(43)}"`);
  });

  it("loads nothing remote, tracks nothing and draws no line under links", () => {
    const mail = fanConfirm(data("de"), emailTranslator("de", de));
    expect(mail.html).not.toMatch(/<img|<link|<script|url\(/i);
    expect(mail.html).not.toMatch(/text-decoration:\s*underline/i);
    expect(mail.html).not.toMatch(/box-shadow|text-shadow/i);
  });

  it("speaks the page's language, Arabic right to left", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const mail = fanConfirm(data(locale), emailTranslator(locale, MESSAGES[locale]));
      expect(mail.locale).toBe(locale);
      expect(mail.subject, locale).toContain("Mila Hart");
      expect(mail.text, locale).toContain(`https://linkyo.app/${locale}/fans/unsubscribe?t=`);
    }
    expect(fanConfirm(data("ar"), emailTranslator("ar", ar)).html).toContain('dir="rtl"');
    expect(fanConfirm(data("en"), emailTranslator("en", en)).subject).not.toBe(fanConfirm(data("de"), emailTranslator("de", de)).subject);
  });

  it("escapes the creator's name in the HTML and keeps it out of the mail headers' syntax", () => {
    const mail = fanConfirm(data("de", 'Mila <b>"Hart"</b>\r\nBcc: x@example.com'), emailTranslator("de", de));
    expect(mail.html).not.toContain("<b>");
    expect(mail.fromName).not.toMatch(/[\r\n"<>]/);
    expect(mail.fromName?.length).toBeLessThanOrEqual(64);
  });
});

describe("senderName", () => {
  it("takes out line breaks, control characters, quotes, angle brackets and backslashes, collapses spaces and stops at 64", () => {
    expect(senderName('  Mila\r\n"Hart" <x>\\ \u0000\u007f über Linkyo ')).toBe("Mila Hart x über Linkyo");
    expect(senderName("a".repeat(80))).toHaveLength(64);
    expect(senderName("مِلا عبر Linkyo")).toBe("مِلا عبر Linkyo");
  });

  it("leaves a message without a display name as it was", () => {
    const t = emailTranslator("de", de);
    const mail = renderEmail({ to: "a@example.de", subject: "S", locale: "de", tag: "fan-confirm", t, blocks: [{ kind: "text", text: "Hallo" }] });
    expect(mail).not.toHaveProperty("fromName");
    const blank = renderEmail({ to: "a@example.de", subject: "S", locale: "de", tag: "fan-confirm", t, fromName: " \n ", blocks: [] });
    expect(blank).not.toHaveProperty("fromName");
  });
});
