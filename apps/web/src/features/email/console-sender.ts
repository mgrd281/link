import { randomUUID } from "node:crypto";

import { assertSafeMessage, type EmailMessage, type EmailSender, type EmailSendResult } from "./types";

/**
 * The default in development: sends nothing and logs one line without the address or the body
 * (only the kind of e-mail and the recipient's domain), so logs never hold personal data. Logged as
 * a warning: wherever this runs, the e-mail did not go out. Of a message's from name and Reply-To it
 * logs only that they were set, of its attachments only their types, of its headers only their names.
 */
export class ConsoleEmailSender implements EmailSender {
  send(message: EmailMessage): Promise<EmailSendResult> {
    try {
      assertSafeMessage(message);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    const id = randomUUID();
    const toDomain = message.to.includes("@") ? (message.to.split("@").pop() ?? "").toLowerCase() : "";
    const extra = {
      ...(message.fromName !== undefined ? { fromName: true } : {}),
      ...(message.replyTo !== undefined ? { replyTo: true } : {}),
      ...(message.attachments?.length ? { attachments: message.attachments.map((attachment) => attachment.type.split(";")[0]?.trim() ?? "") } : {}),
      ...(message.headers && Object.keys(message.headers).length > 0 ? { headers: Object.keys(message.headers) } : {}),
    };
    console.warn(JSON.stringify({ evt: "email", tag: message.tag, toDomain, ...extra }));
    return Promise.resolve({ id });
  }
}
