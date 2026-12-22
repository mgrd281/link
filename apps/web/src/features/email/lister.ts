/**
 * Asking the transport what became of e-mails it was given (ADR 0110 §12; plan B5 items 7 and 9, MAIL-1 and MAIL-1b).
 * TEM takes no idempotency key, so an attempt nobody heard back from (a timeout, a lost connection, a sender that
 * stopped before it marked the row) is settled by listing what TEM accepted for that recipient and subject around the
 * attempt, never by sending again blind. The same interface reads the delivery state of a sent e-mail.
 */

/** One e-mail the transport lists. */
export interface ListedEmail {
  id: string;
  /** The recipient, as the transport stored it. */
  to: string;
  subject: string;
}

/** What to look for: one recipient, one exact subject, accepted between `since` and `until`. */
export interface SentQuery {
  to: string;
  subject: string;
  since: Date;
  until: Date;
}

/** What the transport says about a sent e-mail. */
export type DeliveryState = "accepted" | "delivered" | "undeliverable";

export interface EmailLister {
  /** The e-mails that match exactly (recipient and subject, case-insensitive recipient); throws when the list fails. */
  find(query: SentQuery): Promise<ListedEmail[]>;
  /** The delivery state of one e-mail by the transport's id; throws when it cannot be read. */
  delivery(id: string): Promise<DeliveryState>;
}

/** Bidi marks and isolates: the Arabic subjects wrap Latin values in U+2068 … U+2069, which a transport may drop. */
const BIDI_CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * Whether a listed e-mail is the one asked for: the same recipient (case-insensitive) and the same subject, compared
 * without bidi controls (B5-R6: whether TEM keeps the isolate marks is not known, and they never tell two e-mails
 * apart). Transports may match the subject loosely, so this is the match that counts.
 */
export function sameEmail(listed: Pick<ListedEmail, "to" | "subject">, query: Pick<SentQuery, "to" | "subject">): boolean {
  return listed.to.trim().toLowerCase() === query.to.trim().toLowerCase() && listed.subject.replace(BIDI_CONTROLS, "") === query.subject.replace(BIDI_CONTROLS, "");
}
