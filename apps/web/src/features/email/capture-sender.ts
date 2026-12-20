import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { assertSafeMessage, type EmailMessage, type EmailSender, type EmailSendResult } from "./types";

/** An attachment as the capture file names it: the file beside the JSON, relative to the capture folder. */
export interface CapturedAttachment {
  name: string;
  type: string;
  file: string;
  size: number;
}

/** A file name that is safe everywhere: letters, digits, dot, dash and underscore. */
const safeName = (name: string) => name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80) || "file";

/**
 * Tests only: writes each message as one JSON file instead of sending it, so end-to-end tests can
 * read what a customer would get. Refuses to run on Vercel, where nothing may be "sent" this way.
 * File name: `<time>-<tag>-<id>.json`, the time as ISO 8601 with `:` and `.` replaced by `-` (safe on
 * every file system and in CI artifacts). Attachments are written as files of their own into
 * `<time>-<tag>-<id>.files/` (`<n>-<name>`), and the JSON lists them by name, type, file and size, so a
 * test reads an invite as the recipient's calendar would (`readCapturedMail` in e2e/real.ts).
 */
export class CaptureEmailSender implements EmailSender {
  constructor(private readonly dir: string) {}

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (process.env.VERCEL) throw new Error("The capture e-mail transport is for local tests only");
    assertSafeMessage(message);
    const id = randomUUID();
    const time = new Date().toISOString().replace(/[:.]/g, "-");
    const base = `${time}-${message.tag}-${id}`;
    await mkdir(this.dir, { recursive: true });
    const { attachments, ...rest } = message;
    let files: CapturedAttachment[] | undefined;
    if (attachments?.length) {
      const folder = `${base}.files`;
      await mkdir(path.join(this.dir, folder), { recursive: true });
      files = await Promise.all(
        attachments.map(async (attachment, index) => {
          const file = path.join(folder, `${String(index + 1)}-${safeName(attachment.name)}`);
          await writeFile(path.join(this.dir, file), attachment.content);
          return { name: attachment.name, type: attachment.type, file, size: attachment.content.byteLength };
        }),
      );
    }
    const record = { id, ...rest, ...(files ? { attachments: files } : {}) };
    await writeFile(path.join(this.dir, `${base}.json`), `${JSON.stringify(record, null, 2)}\n`, "utf8");
    return { id };
  }
}
