import "server-only";

import { createHash } from "node:crypto";

/**
 * What a visitor agrees to (ADR 0122): the sentence under the sign-up field, `creator.fans.consent`, with the
 * creator's name. Each row keeps the sentence's version and the sha256 of the sentence exactly as the page showed it,
 * in its language, so the creator can show what was agreed to (Art. 7(1) DSGVO) without Linkyo keeping a copy per row.
 *
 * Changing the sentence's words in any language means a new version: consent.test.ts pins the hash of every
 * language's sentence and fails until CONSENT_VERSION and the pinned hashes are updated together. Old versions stay
 * readable in git history (messages/*.json at the commit that set them).
 */
export const CONSENT_VERSION = "2026-12-12";

/** Reads one message as plain text (next-intl's `t.markup` with every tag dropped to its content). */
export interface MarkupT {
  markup(key: string, values: Record<string, string | ((chunks: string) => string)>): string;
}

/** The sentence as plain text, as the page shows it (the name inside a <bdi>, which carries no text of its own). */
export function consentSentence(t: MarkupT, name: string): string {
  return t.markup("creator.fans.consent", { creator: name, name: (chunks) => chunks });
}

/** What a row keeps of the consent: the version, and the sha256 (hex) of version, language and sentence. */
export function consentRecord(locale: string, sentence: string): { version: string; hash: string } {
  const hash = createHash("sha256").update(`${CONSENT_VERSION}\n${locale}\n${sentence}`, "utf8").digest("hex");
  return { version: CONSENT_VERSION, hash };
}
