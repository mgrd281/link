import { icons } from "@linkyo/ui";
import { Ban, CheckCheck, CircleCheck, CircleHelp, Clock, Hourglass, MailCheck, MailQuestion, MailWarning, MailX, Send, TimerOff, UserX, type LucideIcon } from "lucide-react";

import { bridgeAvailable } from "@/features/app-mode/bridge";
import { appDownload } from "@/features/app-mode/bridge-files";
import { formatterIn, type Day } from "@/lib/time/zoned";

import type { BookingDetail, BookingMail, BookingStatus, Currency, PriceMode } from "./types";

/*
 * Buchungen's small shared pieces (ADR 0110 §14): how a status and an e-mail state look (a glyph and a word, never a
 * colour alone, DG3), the weekday names the kit's Calendar reads, a price in words, a file the browser saves.
 */

export type ChipTone = "neutral" | "success" | "warning" | "danger" | "outline";

/** A status's glyph and fill; its word is `booking.status.<statusWord>`. */
export const STATUS_LOOK: Readonly<Record<BookingStatus, { icon: LucideIcon; tone: ChipTone }>> = {
  pending_code: { icon: Hourglass, tone: "outline" },
  requested: { icon: CircleHelp, tone: "warning" },
  confirmed: { icon: CircleCheck, tone: "success" },
  cancelled_visitor: { icon: icons.cancelBooking, tone: "neutral" },
  cancelled_owner: { icon: icons.cancelBooking, tone: "neutral" },
  declined: { icon: Ban, tone: "neutral" },
  expired: { icon: TimerOff, tone: "neutral" },
  completed: { icon: CheckCheck, tone: "neutral" },
  no_show: { icon: UserX, tone: "danger" },
};

/** The status's word in `booking.status` (both kinds of cancellation read "Abgesagt"). */
export const statusWord = (status: BookingStatus) => (status === "cancelled_visitor" || status === "cancelled_owner" ? "cancelled" : status);

/** A booking that holds its time. */
export const isLive = (status: BookingStatus) => status === "pending_code" || status === "requested" || status === "confirmed";

/** Every word an e-mail's state can take, in the order of its life: `app.bookings.mail.state.<word>`. */
export const MAIL_WORDS = ["queued", "sent", "accepted", "delivered", "undeliverable", "failed", "expired", "superseded", "unknown"] as const;
export type MailWord = (typeof MAIL_WORDS)[number];

/**
 * How long the job asks the mail service what became of a sent e-mail (`booking_notifications_polling` reads rows sent
 * in the last 48 hours). After that no final word comes any more.
 */
export const POLLING_WINDOW_MS = 48 * 60 * 60 * 1000;

/**
 * An e-mail's state as one word (ADR 0110 §12): "Wartet" until the sender took it; "Unterwegs" once the mail service
 * accepted it, and "Gesendet" once the window for its final word has closed without one (B5 review F9: never "on its
 * way" for good); "Zugestellt" or "Nicht zustellbar" only when the mail service says so; "Nicht gesendet (zu spät)" past
 * its time; "Unklar" when nobody can tell whether it went out (MAIL-1): it is not sent again, the owner is asked to check.
 */
export function mailWord(mail: Pick<BookingMail, "state" | "delivery"> & Partial<Pick<BookingMail, "sentAt">>, now?: number): MailWord {
  if (mail.state !== "sent") return mail.state;
  if (mail.delivery === "accepted") {
    const sentAt = mail.sentAt ? Date.parse(mail.sentAt) : Number.NaN;
    return now !== undefined && now - sentAt > POLLING_WINDOW_MS ? "sent" : "accepted";
  }
  return mail.delivery === "delivered" ? "delivered" : mail.delivery === "undeliverable" ? "undeliverable" : "sent";
}

/**
 * The time an e-mail's row shows (B5 review F10): a waiting one's due time ("geht am … raus", a reminder's weeks ahead),
 * a sent one's send time, else when it was written.
 */
export function mailStamp(mail: Pick<BookingMail, "state" | "createdAt" | "dueAt" | "sentAt">): { word: "due" | "sent" | "created"; at: string } {
  if (mail.state === "queued" && mail.dueAt) return { word: "due", at: mail.dueAt };
  if (mail.sentAt) return { word: "sent", at: mail.sentAt };
  return { word: "created", at: mail.createdAt };
}

export const MAIL_LOOK: Readonly<Record<MailWord, { icon: LucideIcon; tone: ChipTone }>> = {
  queued: { icon: Clock, tone: "outline" },
  sent: { icon: Send, tone: "neutral" },
  accepted: { icon: Send, tone: "neutral" },
  delivered: { icon: MailCheck, tone: "success" },
  undeliverable: { icon: MailX, tone: "danger" },
  failed: { icon: MailWarning, tone: "danger" },
  expired: { icon: TimerOff, tone: "neutral" },
  superseded: { icon: icons.unchanged, tone: "neutral" },
  unknown: { icon: MailQuestion, tone: "warning" },
};

/** The kinds of a visitor's e-mail that "Erneut senden" can send again (booking_owner_resend). */
export const RESENDABLE: readonly string[] = ["confirmation", "request_received", "updated", "cancelled", "declined"];

/**
 * Whether "Erneut senden" is offered: a visitor's e-mail of this booking's current state that failed, came too late or
 * bounced, while its time has not passed and the person has an address. Never for one that is unclear: it may have gone
 * out, and sending it again could reach the person twice (MAIL-1).
 */
export function canResend(mail: BookingMail, detail: Pick<BookingDetail, "sequence" | "visitorEmail">, now: number): boolean {
  return (
    mail.recipient === "visitor" &&
    RESENDABLE.includes(mail.kind) &&
    mail.sequence === detail.sequence &&
    detail.visitorEmail !== null &&
    (mail.state === "failed" || mail.state === "expired" || (mail.state === "sent" && mail.delivery === "undeliverable")) &&
    Date.parse(mail.expiresAt) > now
  );
}

/** A day's local noon, so a calendar day never moves with the zone it is formatted in. */
const noon = (day: Day) => new Date(`${day}T12:00:00Z`);

/** Monday first, as the kit's Calendar takes them: short ("Mo", narrow "ن" in Arabic) and long names. */
export function weekdayWords(locale: string): { short: string[]; long: string[] } {
  const arabic = new Intl.Locale(locale).language === "ar";
  // 2026-12-21 is a Monday.
  const days = Array.from({ length: 7 }, (_, index) => noon(`2026-12-${String(21 + index)}`));
  return {
    short: days.map((day) => formatterIn(locale, "UTC", { weekday: arabic ? "narrow" : "short" }).format(day)),
    long: days.map((day) => formatterIn(locale, "UTC", { weekday: "long" }).format(day)),
  };
}

/** "24. Dezember", "Donnerstag, 24. Dezember": a calendar day in words. */
export const dayWords = (locale: string, day: Day, weekday = false) =>
  formatterIn(locale, "UTC", weekday ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "long" }).format(noon(day));

export interface PriceWords {
  free: string;
  onRequest: string;
  from: (price: string) => string;
}

/** "90,00 €", "ab 120,00 €", "kostenlos", "Preis auf Anfrage". */
export function priceText(locale: string, mode: PriceMode, cents: number | null, currency: Currency, words: PriceWords): string {
  if (mode === "free") return words.free;
  if (mode === "on_request" || cents === null) return words.onRequest;
  const amount = new Intl.NumberFormat(locale, { style: "currency", currency, numberingSystem: "latn" }).format(cents / 100);
  return mode === "from" ? words.from(amount) : amount;
}

/** An idempotency key: one per action, sent again with a retry or "Trotzdem …". */
export const newKey = () => crypto.randomUUID();

/**
 * Saves text as a file. A byte order mark first for CSV, so a spreadsheet reads umlauts and Arabic as UTF-8. The address
 * is let go after the click. In the iPhone app the file goes through the app (ADR 0087): its web view downloads nothing
 * from a link.
 */
export function saveFile(text: string, name: string, type: string) {
  const bom = type.startsWith("text/csv") ? String.fromCharCode(0xfeff) : "";
  const file = new Blob([bom, text], { type });
  if (bridgeAvailable()) {
    void appDownload(file, name);
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Minutes of the day as "09:00" (24 hours; the dashboard's own times). */
export const clockText = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** "09:30" → 570, or null. */
export function minutesOf(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;
  return hours * 60 + minutes;
}
