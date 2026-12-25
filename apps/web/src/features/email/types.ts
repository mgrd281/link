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
  // The contact form (/kontakt), to Linkyo itself.
  | "contact-message"
  // Bookings (ADR 0110 §11; features/email/templates/booking-mail.ts).
  | "booking-confirmation"
  | "booking-request"
  | "booking-code"
  | "booking-updated"
  | "booking-cancelled"
  | "booking-declined"
  | "booking-reminder"
  | "booking-link"
  | "booking-owner-new"
  | "booking-owner-request"
  | "booking-owner-changed"
  | "booking-owner-cancelled"
  | "booking-notify-code"
  | "booking-calendar-stale"
  | "booking-withdrawal"
  | "booking-owner-withdrawal"
  // To a creator whose future bookings the team cancelled (features/admin/bookings/creator-mail.ts).
  | "bookings-cancelled";

/** A file sent with an e-mail (a booking's calendar invite). */
export interface EmailAttachment {
  /** The file name the recipient sees, e.g. "termin.ics". */
  name: string;
  /** Its media type, with parameters, e.g. "text/calendar; method=REQUEST; charset=UTF-8". */
  type: string;
  content: Uint8Array;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  locale: "de" | "en" | "ar";
  tag: EmailTag;
  /** The sender's display name for this e-mail ("Mila Sol über Linkyo"); the address stays the transport's. */
  fromName?: string | undefined;
  /** Where replies go (a creator's verified address), as a bare address. */
  replyTo?: string | undefined;
  attachments?: readonly EmailAttachment[] | undefined;
  /** Extra header fields, e.g. `{ "Auto-Submitted": "auto-generated" }`. */
  headers?: Readonly<Record<string, string>> | undefined;
}

export interface EmailSendResult {
  /** The transport's id of the e-mail. */
  id: string;
  /** The Message-ID the transport gave it, when it says. */
  messageId?: string;
}

/**
 * Why an e-mail did not go out. "permanent": sending it again changes nothing (a refused message, a 4xx answer other
 * than 408 and 429); "transient": try again later (5xx, 408, 429, a timeout, no connection).
 */
export type EmailFailure = "permanent" | "transient";

export class EmailSendError extends Error {
  /** The transport's own word for a refusal, when its answer says (TEM's `type`, e.g. "quotas_exceeded"). */
  readonly providerCode: string | undefined;

  constructor(
    message: string,
    readonly failure: EmailFailure,
    readonly status?: number,
    options?: { cause?: unknown; providerCode?: string | undefined },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "EmailSendError";
    this.providerCode = options?.providerCode;
  }
}

/** A transport's HTTP answer as a failure: 4xx other than 408 and 429 is permanent, everything else transient. */
export function failureOfStatus(status: number): EmailFailure {
  return status >= 400 && status < 500 && status !== 408 && status !== 429 ? "permanent" : "transient";
}

/** Answers that say the transport did not take the e-mail. */
const NOT_TAKEN = new Set([429, 503]);

/**
 * Whether an e-mail may have gone out although `send` failed: no answer (a timeout, a lost connection), a 2xx whose body
 * could not be read, or a 408 or a 5xx other than 503, after which the backend may already have stored it.
 */
export function mayHaveGone(error: unknown): boolean {
  if (!(error instanceof EmailSendError)) return false;
  const { failure, status } = error;
  if (failure === "permanent") return status !== undefined && status >= 200 && status < 300;
  return status === undefined || !NOT_TAKEN.has(status);
}

// eslint-disable-next-line no-control-regex -- a header line must not hold a control character.
const CONTROL = /[\u0000-\u001f\u007f]/;
const HEADER_NAME = /^[!-9;-~]+$/;
/** Fields the message's own properties set: a header may not set them a second time. */
const RESERVED_HEADERS = new Set(["from", "to", "cc", "bcc", "subject", "reply-to", "sender", "date", "message-id", "mime-version", "content-type", "content-transfer-encoding", "return-path"]);

/**
 * Refuses a message whose header fields could break out of their line: a CR, LF or other control character in the from
 * name, the reply address or a header value, a header name that is no field name, or a header that would set a field
 * the message sets itself. Every sender calls it before anything else (header injection, ADR 0110 §11).
 */
export function assertSafeMessage(message: EmailMessage): void {
  const refuse = (what: string) => {
    throw new EmailSendError(`E-mail refused: ${what}`, "permanent");
  };
  if (message.fromName !== undefined && (CONTROL.test(message.fromName) || message.fromName.trim() === "")) refuse("the from name holds a line break or is empty");
  if (message.replyTo !== undefined && (CONTROL.test(message.replyTo) || !/^[^\s@<>]+@[^\s@<>]+$/.test(message.replyTo))) refuse("the reply address is not one address");
  for (const [name, value] of Object.entries(message.headers ?? {})) {
    if (!HEADER_NAME.test(name)) refuse("a header name is not a field name");
    if (RESERVED_HEADERS.has(name.toLowerCase())) refuse(`the header ${name} is set by the message itself`);
    if (CONTROL.test(value)) refuse(`the header ${name} holds a line break`);
  }
  for (const attachment of message.attachments ?? []) {
    if (CONTROL.test(attachment.name) || CONTROL.test(attachment.type) || attachment.name.trim() === "") refuse("an attachment's name or type holds a line break");
  }
}

export interface EmailSender {
  send(message: EmailMessage): Promise<EmailSendResult>;
}
