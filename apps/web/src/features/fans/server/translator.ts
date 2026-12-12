import "server-only";

import { emailTranslator, type EmailLocale, type EmailT } from "@/features/email/templates/render";

import type { MarkupT } from "../consent";

/** All messages of one language, for the confirmation e-mail and the consent sentence (both drawn on the server). */
export async function fanTranslator(locale: EmailLocale): Promise<EmailT & MarkupT> {
  const messages = (await import(`../../../messages/${locale}.json`)) as { default: Record<string, unknown> };
  // next-intl's translator has `markup` too; EmailT only names what the e-mail templates use.
  return emailTranslator(locale, messages.default) as EmailT & MarkupT;
}
