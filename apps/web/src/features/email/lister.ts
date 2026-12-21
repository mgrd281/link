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

/** Whether a listed e-mail is the one asked for (transports may match the subject loosely). */
export function sameEmail(listed: Pick<ListedEmail, "to" | "subject">, query: Pick<SentQuery, "to" | "subject">): boolean {
  return listed.to.trim().toLowerCase() === query.to.trim().toLowerCase() && listed.subject === query.subject;
}
