import type { Ground } from "@/features/moderation/types";

import type { EmailMessage } from "../types";

import { greeting, renderEmail, shortDate, type EmailBlock, type EmailLocale, type EmailT } from "./render";

export interface BookingsCancelledData {
  /** The account's own address. */
  to: string;
  locale: EmailLocale;
  /** The page's address ("linkyo.app/mila"). */
  page: string;
  /** How many future bookings the team cancelled, at least one. */
  count: number;
  cancelledAt: Date;
  /** The decision in force that stopped the bookings, whose reason this repeats. */
  decidedAt: Date;
  ground: Ground;
  /** The facts and circumstances, as the team wrote them in that decision. */
  reason: string;
  /** The website's origin (the terms' address). */
  site: string;
  /** Where to object and to ask for a copy (the company's e-mail address). */
  contact: string;
}

/**
 * To the creator whose future bookings the team cancelled after it had stopped the account, the page or the bookings
 * (ADR 0110 §15): how many and when, that a person decided it, who tells the visitors, the decision it rests on with its
 * reason and its ground, how to get a copy of the bookings and how to object. A suspended creator cannot sign in to see any
 * of it. No visitor is named.
 */
export function bookingsCancelled(data: BookingsCancelledData, t: EmailT): EmailMessage {
  const { count, locale } = data;
  // The team writes in its own language: inside the Arabic e-mail its words keep their direction (FSI … PDI).
  const reason = locale === "ar" ? `\u2068${data.reason.trim()}\u2069` : data.reason.trim();
  const blocks: EmailBlock[] = [
    { kind: "text", text: greeting(t, null) },
    { kind: "text", text: t("email.bookingsCancelled.what", { count, date: shortDate(data.cancelledAt, locale), page: data.page }) },
    { kind: "text", text: t("email.bookingsCancelled.visitors") },
    { kind: "heading", text: t("email.statement.whyTitle") },
    { kind: "text", text: t("email.bookingsCancelled.why", { date: shortDate(data.decidedAt, locale) }) },
    { kind: "quote", text: reason },
    {
      kind: "text",
      text: data.ground === "illegal" ? t("email.statement.groundIllegal") : t("email.statement.groundTerms", { terms: `${data.site.replace(/\/$/, "")}/${locale}/agb` }),
    },
    { kind: "text", text: t("email.bookingsCancelled.protect") },
    { kind: "text", text: t("email.bookingsCancelled.copy", { email: data.contact }) },
    { kind: "heading", text: t("email.statement.objectTitle") },
    { kind: "text", text: t("email.bookingsCancelled.object", { email: data.contact }) },
  ];
  return renderEmail({ to: data.to, subject: t("email.bookingsCancelled.subject", { count }), locale, tag: "bookings-cancelled", t, blocks });
}
