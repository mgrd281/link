import { sameEmail, type DeliveryState, type EmailLister, type ListedEmail, type SentQuery } from "./lister";
import { assertSafeMessage, EmailSendError, failureOfStatus, type EmailMessage, type EmailSender, type EmailSendResult } from "./types";

/**
 * Scaleway Transactional Email (EU). Not used in phase 1: no e-mail leaves the machine yet. Selected
 * with EMAIL_TRANSPORT=tem; needs SCW_SECRET_KEY, SCW_PROJECT_ID and SCW_REGION. A message's from name, Reply-To,
 * attachments and extra headers map to TEM's `from.name`, `additional_headers` and `attachments` (base64); whether TEM
 * keeps an invite's `method=REQUEST` and the Reply-To is the real-send check of ADR 0110 §11, pending owner step O.3.
 */
export interface TemConfig {
  secretKey: string;
  projectId: string;
  region: string;
  /** "Linkyo <address>" or a bare address. */
  from: string;
}

/** "Name <address>" → { email, name }; a bare address → { email }. */
export function parseSender(from: string): { email: string; name?: string } {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  if (!match) return { email: from.trim() };
  const name = (match[1] ?? "").replace(/^"|"$/g, "").trim();
  return { email: (match[2] ?? "").trim(), ...(name ? { name } : {}) };
}

/** How long a send may take before it counts as failed (transient): the request and its answer together. */
export const TEM_TIMEOUT_MS = 8000;

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

/** TEM's word for a refusal (its error body's `type`, e.g. "quotas_exceeded", "denied_authentication"), if it says. */
async function refusalType(response: Response): Promise<string | undefined> {
  const body = (await response.json().catch(() => null)) as { type?: unknown } | null;
  return typeof body?.type === "string" && /^[a-z0-9_]{1,40}$/.test(body.type) ? body.type : undefined;
}

/** The request body TEM expects (`CreateEmailRequest`); the new fields only when the message has them. */
export function temBody(message: EmailMessage, config: Pick<TemConfig, "from" | "projectId">): Record<string, unknown> {
  const sender = parseSender(config.from);
  const from = message.fromName !== undefined ? { email: sender.email, name: message.fromName } : sender;
  const headers = [...(message.replyTo !== undefined ? [{ key: "Reply-To", value: message.replyTo }] : []), ...Object.entries(message.headers ?? {}).map(([key, value]) => ({ key, value }))];
  return {
    from,
    to: [{ email: message.to }],
    subject: message.subject,
    text: message.text,
    html: message.html,
    project_id: config.projectId,
    ...(message.attachments?.length ? { attachments: message.attachments.map((file) => ({ name: file.name, type: file.type, content: base64(file.content) })) } : {}),
    ...(headers.length > 0 ? { additional_headers: headers } : {}),
  };
}

export class TemEmailSender implements EmailSender {
  constructor(
    private readonly config: TemConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  /**
   * One POST, aborted after TEM_TIMEOUT_MS. Resolves with TEM's id and Message-ID; rejects with an `EmailSendError`
   * that says whether trying again can help (`failureOfStatus`; a timeout or a lost connection is transient). An answer
   * without an id is permanent: the e-mail may have gone out, and a second try could send it twice.
   */
  async send(message: EmailMessage): Promise<EmailSendResult> {
    assertSafeMessage(message);
    const { secretKey, projectId, region, from } = this.config;
    let response: Response;
    try {
      response = await this.fetcher(`https://api.scaleway.com/transactional-email/v1alpha1/regions/${encodeURIComponent(region)}/emails`, {
        method: "POST",
        headers: { "X-Auth-Token": secretKey, "Content-Type": "application/json" },
        body: JSON.stringify(temBody(message, { from, projectId })),
        signal: AbortSignal.timeout(TEM_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new EmailSendError(timedOut ? `Transactional e-mail timed out after ${String(TEM_TIMEOUT_MS)} ms` : "Transactional e-mail could not be reached", "transient", undefined, { cause: error });
    }
    if (!response.ok) {
      throw new EmailSendError(`Transactional e-mail failed with status ${String(response.status)}`, failureOfStatus(response.status), response.status, { providerCode: await refusalType(response) });
    }
    const body = (await response.json().catch(() => ({}))) as { emails?: { id?: string; message_id?: string }[] };
    const sent = body.emails?.[0];
    if (!sent?.id) throw new EmailSendError("Transactional e-mail answered without an id", "permanent", response.status);
    return sent.message_id ? { id: sent.id, messageId: sent.message_id } : { id: sent.id };
  }
}

/** TEM's states (`Email.status`): `sent` is handed to the receiving server, `failed` and `canceled` will never arrive. */
export function deliveryOfStatus(status: unknown): DeliveryState {
  if (status === "sent") return "delivered";
  if (status === "failed" || status === "canceled") return "undeliverable";
  return "accepted";
}

/** The most e-mails one look asks for: a recipient gets few booking e-mails with one subject within minutes. */
const LIST_PAGE_SIZE = 20;

/**
 * TEM's "List emails" and "Get an email" (MAIL-1): `GET …/regions/{region}/emails` with `project_id`, `mail_rcpt`,
 * `since` and `until`, then the match on recipient and subject here (`sameEmail`). The subject is not sent as a filter
 * (B5-R6): TEM's filter may match loosely, or not at all when it stored the subject without its bidi marks; one
 * recipient's e-mails within a few minutes fit one page. Each call aborts after TEM_TIMEOUT_MS; any failure (no answer, a non-2xx status, a body that is not a
 * list) throws, and the outbox then marks the row 'unknown' instead of guessing.
 */
export class TemEmailLister implements EmailLister {
  constructor(
    private readonly config: Pick<TemConfig, "secretKey" | "projectId" | "region">,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async get(path: string, query: Record<string, string>): Promise<unknown> {
    const { secretKey, region } = this.config;
    const url = new URL(`https://api.scaleway.com/transactional-email/v1alpha1/regions/${encodeURIComponent(region)}/${path}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const response = await this.fetcher(url, { method: "GET", headers: { "X-Auth-Token": secretKey }, signal: AbortSignal.timeout(TEM_TIMEOUT_MS) });
    if (!response.ok) {
      throw new EmailSendError(`Transactional e-mail list failed with status ${String(response.status)}`, failureOfStatus(response.status), response.status, { providerCode: await refusalType(response) });
    }
    return response.json();
  }

  async find(query: SentQuery): Promise<ListedEmail[]> {
    const body = (await this.get("emails", {
      project_id: this.config.projectId,
      mail_rcpt: query.to,
      since: query.since.toISOString(),
      until: query.until.toISOString(),
      page_size: String(LIST_PAGE_SIZE),
    })) as { emails?: unknown; total_count?: unknown };
    if (!Array.isArray(body.emails)) throw new EmailSendError("Transactional e-mail list answered without a list", "transient");
    if (typeof body.total_count === "number" && body.total_count > LIST_PAGE_SIZE) throw new EmailSendError("Transactional e-mail list too long to tell", "transient");
    return (body.emails as { id?: unknown; mail_rcpt?: unknown; rcpt_to?: unknown; subject?: unknown }[])
      .map((email) => ({
        id: typeof email.id === "string" ? email.id : "",
        to: typeof email.mail_rcpt === "string" ? email.mail_rcpt : typeof email.rcpt_to === "string" ? email.rcpt_to : "",
        subject: typeof email.subject === "string" ? email.subject : "",
      }))
      .filter((email) => email.id !== "" && sameEmail(email, query));
  }

  async delivery(id: string): Promise<DeliveryState> {
    const body = (await this.get(`emails/${encodeURIComponent(id)}`, {})) as { status?: unknown };
    return deliveryOfStatus(body.status);
  }
}
