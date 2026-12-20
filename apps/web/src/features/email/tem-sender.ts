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
    if (!response.ok) throw new EmailSendError(`Transactional e-mail failed with status ${String(response.status)}`, failureOfStatus(response.status), response.status);
    const body = (await response.json().catch(() => ({}))) as { emails?: { id?: string; message_id?: string }[] };
    const sent = body.emails?.[0];
    if (!sent?.id) throw new EmailSendError("Transactional e-mail answered without an id", "permanent", response.status);
    return sent.message_id ? { id: sent.id, messageId: sent.message_id } : { id: sent.id };
  }
}
