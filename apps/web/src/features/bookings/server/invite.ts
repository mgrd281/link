import "server-only";

import { createTranslator } from "next-intl";

import { bookingInvite } from "@/lib/ics";
import { siteUrl } from "@/lib/site-url";

import type { ManageRow } from "./view";

/**
 * The visitor's copy of a confirmed booking as an `.ics` file (ADR 0110 §9, §13), for the download form on the success
 * view and the manage page (`POST /api/bookings/ics`, the token in the body; no GET address, so the file and its manage
 * link never sit behind a URL in a log or a history). The same invite the confirmation carries in B5: UID the bare
 * booking id, METHOD:REQUEST with the booking's SEQUENCE, the organizer the booking sender named "<Name> über Linkyo",
 * the visitor as the one attendee, the manage link and the reference in the description; never the creator's address.
 */

export interface InviteWords {
  /** "{name} über Linkyo" */
  organizer: (name: string) => string;
  /** "Termin ändern oder absagen: {link}" */
  manage: (link: string) => string;
  /** "Buchungsnummer: {reference}" */
  reference: (reference: string) => string;
  video: string;
  phone: string;
}

const MESSAGES = {
  de: () => import("@/messages/de.json"),
  en: () => import("@/messages/en.json"),
  ar: () => import("@/messages/ar.json"),
} as const;

export type InviteLocale = keyof typeof MESSAGES;

/** The invite's words in the visitor's language (messages `booking.ics`), read without a request. */
export async function inviteWords(locale: InviteLocale): Promise<InviteWords> {
  const messages = (await MESSAGES[locale]()).default;
  const t = createTranslator({ locale, messages, namespace: "booking.ics" });
  return {
    organizer: (name) => t("organizer", { name }),
    manage: (link) => t("manage", { link }),
    reference: (reference) => t("reference", { reference }),
    video: t("video"),
    phone: t("phone"),
  };
}

/** The manage link of a token: Linkyo's own origin, never a custom domain (§1), in the visitor's language. */
export const manageLink = (locale: string, token: string): string => new URL(`/${locale}/termin#${token}`, siteUrl()).toString();

/** Where the appointment happens, as the file's LOCATION. */
function locationOf(row: ManageRow, words: InviteWords): string {
  switch (row.place.kind) {
    case "studio":
      return [row.place.label, row.place.detail].filter((part): part is string => !!part).join(", ");
    case "visit":
      return row.visitor.address ?? row.place.label;
    case "video":
      return words.video;
    default:
      return words.phone;
  }
}

export function visitorInvite(input: { row: ManageRow; token: string; sender: string; words: InviteWords; now: Date }): string {
  const { row, token, sender, words, now } = input;
  const shown = row.account.display_name?.trim() ?? "";
  const name = shown === "" ? row.account.username : shown;
  const link = manageLink(row.visitor.locale, token);
  return bookingInvite({
    method: "REQUEST",
    uid: row.id,
    sequence: row.sequence,
    stamp: now,
    start: new Date(row.starts_at),
    end: new Date(row.ends_at),
    summary: `${row.service_title} · ${name}`,
    location: locationOf(row, words),
    description: [words.manage(link), words.reference(row.reference)].join("\n"),
    organizer: { name: words.organizer(name), email: sender },
    attendee: { ...(row.visitor.name ? { name: row.visitor.name } : {}), email: row.visitor.email ?? "" },
  });
}
