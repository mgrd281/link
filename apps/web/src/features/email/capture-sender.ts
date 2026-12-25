import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { sameEmail, type DeliveryState, type EmailLister, type ListedEmail, type SentQuery } from "./lister";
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
    // Under its own name only once it is whole: a test reads the folder while others still send.
    const target = path.join(this.dir, `${base}.json`);
    await writeFile(`${target}.part`, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    await rename(`${target}.part`, target);
    return { id };
  }
}

/** A capture file's time back as an instant: `2026-12-21T10-00-00-000Z-…` → 2026-12-21T10:00:00.000Z. */
export function captureTime(file: string): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z-/.exec(file);
  if (!match) return null;
  const at = new Date(`${match[1] ?? ""}T${match[2] ?? ""}:${match[3] ?? ""}:${match[4] ?? ""}.${match[5] ?? ""}Z`);
  return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * Tests only: the capture folder as the transport's list (MAIL-1's search, against what tests "sent"), so the outbox's
 * settling runs end to end without TEM. Every captured e-mail counts as delivered.
 */
export class CaptureEmailLister implements EmailLister {
  constructor(private readonly dir: string) {}

  async find(query: SentQuery): Promise<ListedEmail[]> {
    if (process.env.VERCEL) throw new Error("The capture e-mail transport is for local tests only");
    let files: string[];
    try {
      files = await readdir(this.dir);
    } catch {
      return [];
    }
    const found: ListedEmail[] = [];
    for (const file of files) {
      const at = file.endsWith(".json") ? captureTime(file) : null;
      if (at === null || at < query.since || at > query.until) continue;
      const record = JSON.parse(await readFile(path.join(this.dir, file), "utf8")) as { id?: unknown; to?: unknown; subject?: unknown };
      const listed = { id: typeof record.id === "string" ? record.id : "", to: typeof record.to === "string" ? record.to : "", subject: typeof record.subject === "string" ? record.subject : "" };
      if (listed.id !== "" && sameEmail(listed, query)) found.push(listed);
    }
    return found;
  }

  delivery(): Promise<DeliveryState> {
    return Promise.resolve("delivered");
  }
}
