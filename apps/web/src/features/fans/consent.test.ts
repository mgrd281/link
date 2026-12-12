import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { emailTranslator } from "@/features/email/templates/render";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { CONSENT_VERSION, consentRecord, consentSentence, type MarkupT } from "./consent";

const MESSAGES = { de, en, ar } as const;

/**
 * The consent sentence's words, per language, as of CONSENT_VERSION. A row keeps the version and a hash of the sentence
 * as shown (ADR 0122), so changing the words without a new version would make old rows point at words nobody saw.
 * When this fails: set a new CONSENT_VERSION (the date of the change) and pin the new hashes here, together.
 */
const PINNED: Record<keyof typeof MESSAGES, string> = {
  de: "9bac4edb04134c8538790a4f405271f448ffbe9a5010d49d464bfa1041e2f8bb",
  en: "a4728d90b1b83915779cdf298b85d71d41edf75a94c2a8db4045f6528154eed6",
  ar: "edaa5fd2ea5bf8eb64e11ea5e14868262e3d04e96f90fe35a78c33645290d653",
};

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

describe("the consent sentence (ADR 0122)", () => {
  it("keeps its words for this version in every language", () => {
    expect(CONSENT_VERSION).toBe("2026-12-12");
    for (const [locale, messages] of Object.entries(MESSAGES)) {
      expect(sha(messages.creator.fans.consent), locale).toBe(PINNED[locale as keyof typeof MESSAGES]);
    }
  });

  it("is the sentence the page shows, with the creator's name and no markup", () => {
    for (const [locale, messages] of Object.entries(MESSAGES)) {
      const t = emailTranslator(locale as keyof typeof MESSAGES, messages) as unknown as MarkupT;
      const sentence = consentSentence(t, "Mila Hart");
      expect(sentence, locale).toContain("Mila Hart");
      expect(sentence, locale).not.toMatch(/[<>{}]/);
    }
    const t = emailTranslator("de", de) as unknown as MarkupT;
    expect(consentSentence(t, "Mila")).toBe(
      "Deine Adresse geht an Mila, für Neuigkeiten per E-Mail, sobald du sie über den Link in der Bestätigungs-E-Mail bestätigt hast. Abmelden geht jederzeit.",
    );
  });

  it("records the version and a hash of version, language and sentence", () => {
    const record = consentRecord("de", "Satz");
    expect(record).toEqual({ version: CONSENT_VERSION, hash: sha(`${CONSENT_VERSION}\nde\nSatz`) });
    expect(record.version).toMatch(/^[0-9a-z.-]{1,32}$/);
    expect(record.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(consentRecord("en", "Satz").hash).not.toBe(record.hash);
    expect(consentRecord("de", "Satz.").hash).not.toBe(record.hash);
  });
});
