// Relative imports only: next.config.ts loads this through features/legal/live-guard.ts.
import { REVIEW } from "../../legal/texts";

/**
 * Sentences of the informational pages that the owner must release before launch: legal promises, and every
 * sentence whose counterpart in the privacy policy (features/legal/texts.ts) is not released yet.
 * Each one shows the mark (`REVIEW.check`, "[noch nicht freigegeben]") right after
 * it, as the legal texts do, and the launch guard counts them (`infoPageMarkers` in
 * features/legal/live-guard.ts): a `LAUNCH=1` build fails while one is left. A key names the item
 * under `sitePages.<page>.sections`; remove it here once the owner has released the sentence.
 *
 * Security & privacy: hosting and the transfer to Vercel (the policy's "Hosting", REVIEW.transfer);
 * that no data is sold; what the counting script sends and that it sends nothing with Do Not Track or
 * Global Privacy Control (the policy's objection paragraph, REVIEW.check); how long check values and
 * keys are kept and when they are deleted; that the counting needs no consent banner; what the AI
 * provider gets (the policy's "KI-Funktionen", REVIEW.transfer and REVIEW.dpa); how long sign-ins are
 * kept; what an account deletion removes. Help, features, about and pricing describe the product and
 * carry no markers.
 *
 * Reporting content (/melden and its e-mails, features/moderation; DSA Art. 16 and 17): what the form
 * keeps and for how long, and that the creator does not learn who reported (`form.privacy`); how a
 * report is handled, by a person, with a decision sent to both sides (`form.process`); and the
 * paragraphs of the e-mails that name the legal ground and the ways to object (`email.receipt`,
 * `email.decision`, `email.statement`). The e-mails show the marker too while it is here.
 *
 * The contact form (/kontakt, features/contact): that the website does not store a message (`form.privacy`).
 */
export const LEGAL_PROMISES = {
  security: ["hosting.vercel", "hosting.noSale", "statistics.script", "statistics.how", "statistics.noBanner", "ai.photos", "account.signIns", "account.delete"],
  report: ["form.privacy", "form.process", "email.receipt", "email.decision", "email.statement"],
  contact: ["form.privacy"],
} as const satisfies Record<string, readonly string[]>;

export type InfoPage = keyof typeof LEGAL_PROMISES;

export const isLegalPromise = (page: InfoPage, key: string): boolean => (LEGAL_PROMISES[page] as readonly string[]).includes(key);

/** The mark shown after a legal promise that is not released yet (German, like the legal texts it belongs with). */
export const LEGAL_PROMISE_MARKER = REVIEW.check;

/**
 * Sentences the owner must release as well, whose page shows no mark: a bracketed note in the one sentence under the
 * sign-up button would read as a broken form. The launch guard counts them the same; a key is the whole message key.
 */
export const UNMARKED_PROMISES: readonly string[] = ["auth.signup.terms"];

/** The marks still open: one per legal promise that is not released yet, shown (`LEGAL_PROMISES`) or not (`UNMARKED_PROMISES`). */
export function infoPageMarkers(): string[] {
  return [...Object.values(LEGAL_PROMISES).flat(), ...UNMARKED_PROMISES].map(() => LEGAL_PROMISE_MARKER);
}
