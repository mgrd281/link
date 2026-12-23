import type { EmailMessage } from "../types";

import { renderEmail, type EmailT } from "./render";

export interface ContactMessageData {
  /** Where Linkyo reads its mail (`COMPANY.email`). */
  to: string;
  name: string | null;
  /** The sender's address: the reply goes there. */
  email: string;
  message: string;
  /** The page's language the message came from: the language to answer in. */
  language: "de" | "en" | "ar";
  /** Six characters, only so that two messages are two conversations in a mail program. */
  reference: string;
}

/**
 * A message from the contact form (/kontakt), to Linkyo itself: German, plain, the message line by line as it was typed.
 * Nothing goes to the address that was typed: anyone could type anyone's.
 */
export function contactMessage(data: ContactMessageData, t: EmailT): EmailMessage {
  const message = renderEmail({
    to: data.to,
    subject: t("email.contact.subject", { reference: data.reference }),
    locale: "de",
    tag: "contact-message",
    t,
    signature: t("email.contact.reply"),
    blocks: [
      { kind: "lines", lines: [t("email.contact.name", { name: data.name ?? t("email.contact.noName") }), t("email.contact.email", { email: data.email }), t(`email.contact.languages.${data.language}`)] },
      { kind: "lines", lines: data.message.split("\n") },
    ],
  });
  return { ...message, replyTo: data.email };
}
