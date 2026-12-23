import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { contactMessage } from "@/features/email/templates/contact-message";
import { emailTranslator } from "@/features/email/templates/render";
import { datenschutz, type LegalDoc } from "@/features/legal/texts";
import de from "@/messages/de.json";

import { CONTACT_LIMITS, contactProblems } from "./form";
import { contactFormOpen, policyCoversContact } from "./open";

const COVERED: LegalDoc = [{ kind: "h2", text: "Kontaktformular und E-Mails an uns" }];

describe("when /kontakt offers its form (D3.9)", () => {
  it("stays shut without a transport, with the console stand-in and with a placeholder address", () => {
    for (const transport of [undefined, "", "console"]) expect(contactFormOpen({ transport, policy: COVERED }), String(transport)).toBe(false);
    expect(contactFormOpen({ transport: "tem", email: "[E-Mail]", policy: COVERED })).toBe(false);
  });

  it("opens with real e-mail only once the privacy policy says what happens with a message", () => {
    expect(contactFormOpen({ transport: "tem", email: "hallo@linkyo.app", policy: COVERED })).toBe(true);
    expect(contactFormOpen({ transport: "tem", email: "hallo@linkyo.app", policy: datenschutz() })).toBe(policyCoversContact());
    expect(contactFormOpen({ transport: "capture", email: "hallo@linkyo.app", policy: [] })).toBe(true);
  });

  it("today's policy does not, so turning e-mail on for bookings does not turn the form on", () => {
    expect(policyCoversContact()).toBe(false);
  });
});

describe("the form's rules", () => {
  it("wants one plain address and a message of 10 to 4,000 characters, in the form's order", () => {
    const message = "Eine Frage zu meinem Konto.";
    for (const email of [" mila@example.com ", "o'neil+linkyo@mail.example.co.uk", "jörg@bücher.example"]) expect(contactProblems({ email, message }), email).toEqual([]);
    for (const email of ["", "mila", "mila@example", "a b@example.com", "mila@example.com, x@y.de", "Mila <mila@example.com>", "mila@example.com\r\nBcc: x@y.de", `${"a".repeat(250)}@example.com`, "mila@example..com", "mila\u0000@example.com", "mila\u202e@example.com", "mi\u200bla@example.com"])
      expect(contactProblems({ email, message }), JSON.stringify(email)).toEqual(["email"]);
    for (const words of ["", "   kurz   ", "x".repeat(CONTACT_LIMITS.message.max + 1)]) expect(contactProblems({ email: "mila@example.com", message: words })).toEqual(["message"]);
    expect(contactProblems({ email: "", message: "" })).toEqual(["email", "message"]);
  });
});

describe("the e-mail to Linkyo", () => {
  const mail = contactMessage(
    { to: "hallo@linkyo.app", name: "Mila <b>Aurel</b>", email: "mila@example.com", message: "Zeile eins\n\nZeile <script>drei</script>", language: "ar", reference: "K7M2PQ" },
    emailTranslator("de", de),
  );

  it("answers to the sender, and puts nothing a visitor typed into the subject", () => {
    expect([mail.to, mail.replyTo, mail.tag, mail.subject]).toEqual(["hallo@linkyo.app", "mila@example.com", "contact-message", "Nachricht über das Kontaktformular (K7M2PQ)"]);
  });

  it("carries the message line by line, escaped in the HTML part", () => {
    expect(mail.text).toContain("Zeile eins\n\nZeile <script>drei</script>");
    expect(mail.text).toContain("Sprache der Seite: Arabisch");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain("<b>Aurel");
  });
});
