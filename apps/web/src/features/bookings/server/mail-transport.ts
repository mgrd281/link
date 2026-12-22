import "server-only";

import path from "node:path";

import { CaptureEmailLister, CaptureEmailSender } from "@/features/email/capture-sender";
import { ConsoleEmailSender } from "@/features/email/console-sender";
import type { EmailLister } from "@/features/email/lister";
import { readEmailTransport, type EmailTransport } from "@/features/email/send";
import { TemEmailLister, TemEmailSender } from "@/features/email/tem-sender";
import type { EmailSender } from "@/features/email/types";

/**
 * The booking e-mails' transport (ADR 0110 §11): the same EMAIL_TRANSPORT as every other e-mail, but sent from
 * BOOKING_EMAIL_FROM (a bare address on the booking subdomain; each message names itself through `fromName`), and with
 * the transport's list beside it for MAIL-1's settling and the delivery polling. "console" sends nothing and lists
 * nothing: a row that would need settling there becomes 'unknown'. Null when the configuration is incomplete (the
 * build guard refuses such a production build; at run time the rows wait).
 */
export interface BookingTransport {
  transport: EmailTransport;
  sender: EmailSender;
  lister: EmailLister | null;
  /** BOOKING_EMAIL_FROM: the invites' ORGANIZER. */
  from: string;
}

export function bookingTransport(env: Readonly<Record<string, string | undefined>> = process.env): BookingTransport | null {
  let transport: EmailTransport;
  try {
    transport = readEmailTransport(env.EMAIL_TRANSPORT);
  } catch {
    return null;
  }
  const from = env.BOOKING_EMAIL_FROM?.trim() ?? "";
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(from)) return null;
  if (transport === "capture") {
    const configured = env.EMAIL_CAPTURE_DIR?.trim() ?? "";
    const dir = configured === "" ? path.join(process.cwd(), ".mail") : configured;
    return { transport, sender: new CaptureEmailSender(dir), lister: new CaptureEmailLister(dir), from };
  }
  if (transport === "tem") {
    const secretKey = env.SCW_SECRET_KEY ?? "";
    const projectId = env.SCW_PROJECT_ID ?? "";
    const region = env.SCW_REGION ?? "";
    if (!secretKey || !projectId || !region) return null;
    return { transport, sender: new TemEmailSender({ secretKey, projectId, region, from }), lister: new TemEmailLister({ secretKey, projectId, region }), from };
  }
  return { transport, sender: new ConsoleEmailSender(), lister: null, from };
}
