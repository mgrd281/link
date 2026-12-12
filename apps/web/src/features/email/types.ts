/**
 * Transactional e-mails (orders, Pro, withdrawals, cancellations, proposals, refunds, reports). Templates are
 * pure `(data, t) => EmailMessage`; a sender delivers them. Server only: senders read secrets and
 * write files.
 */

export type EmailTag =
  | "order-confirmation"
  | "pro-confirmation"
  | "withdrawal-receipt"
  | "cancellation-receipt"
  | "cancellation-confirmation"
  | "contract-decision"
  | "proposal-delivered"
  | "revision-received"
  | "refund-issued"
  // Notice and action (DSA Art. 16 and 17; features/moderation).
  | "report-receipt"
  | "report-decision"
  | "statement-of-reasons"
  | "report-digest"
  // Fan lists (ADR 0122; features/fans): the double opt-in e-mail a visitor of a creator page gets.
  | "fan-confirm";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  locale: "de" | "en" | "ar";
  tag: EmailTag;
  /**
   * The sender's display name, when not Linkyo's own ("Mila Sommer via Linkyo" for a fan list's e-mail): the address
   * stays Linkyo's (EMAIL_FROM). Plain text, at most 64 characters (`senderName`).
   */
  fromName?: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<{ id: string }>;
}
