import type { EmailMessage } from "../types";

import { renderEmail, type EmailLocale, type EmailT } from "./render";

export interface FanConfirmData {
  /** The address the visitor typed. */
  to: string;
  /** The creator page's language. */
  locale: EmailLocale;
  /** The page's name as visitors see it (the controller of the list). */
  name: string;
  /** The page's address ("linkyo.app/mila"), for "where you signed up". */
  page: string;
  confirmUrl: string;
  unsubscribeUrl: string;
  /** Days the confirmation link works (FAN_CONFIRM_DAYS). */
  days: number;
}

/**
 * The double opt-in e-mail (ADR 0122): someone signed this address up for a creator's news on their Linkyo page.
 * One button confirms (it opens a page that asks once more, so a mail scanner that follows links confirms nothing);
 * the link works for `days` days, after which the address is deleted. Says who keeps the list (the creator) and that
 * Linkyo sends on their behalf, what to do when it was not you, and carries the unsubscribe link (every e-mail does).
 * Sent from Linkyo's address under the name "<name> via Linkyo". No picture, no tracking.
 */
export function fanConfirm(data: FanConfirmData, t: EmailT): EmailMessage {
  const { locale, name } = data;
  return renderEmail({
    to: data.to,
    subject: t("email.fans.subject", { name }),
    locale,
    tag: "fan-confirm",
    t,
    fromName: t("email.fans.fromName", { name }),
    blocks: [
      { kind: "text", text: t("email.fans.hello") },
      { kind: "text", text: t("email.fans.asked", { name, page: data.page }) },
      { kind: "button", label: t("email.fans.confirm"), href: data.confirmUrl },
      { kind: "text", text: t("email.fans.expires", { days: data.days }) },
      { kind: "text", text: t("email.fans.notYou") },
      { kind: "text", text: t("email.fans.behalf", { name }) },
      { kind: "quietLink", text: t("email.fans.leave"), label: t("email.fans.unsubscribe"), href: data.unsubscribeUrl },
    ],
  });
}
