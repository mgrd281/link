"use client";

import { Badge, cn, Icon } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { MAIL_LOOK, STATUS_LOOK } from "./look-icons";
import type { BookingMail, BookingStatus } from "./types";
import { mailWord, statusWord } from "./ui";

/**
 * A booking's status as a `Badge` with a glyph and a word (ADR 0110 §14, DG3): the fill only repeats what the glyph and
 * the word say, so it reads the same in forced colours and to a screen reader.
 */
export function StatusChip({ status, className }: { status: BookingStatus; className?: string | undefined }) {
  const t = useTranslations("booking.status");
  const look = STATUS_LOOK[status];
  return (
    <Badge tone={look.tone} size="sm" data-status={status} className={cn("shrink-0", className)}>
      <Icon icon={look.icon} size="xs" />
      {t(statusWord(status))}
    </Badge>
  );
}

/** An e-mail's state (`mailWord`): "Wartet", "Unterwegs", "Zugestellt", "Nicht zustellbar", "Nicht gesendet (zu spät)", "Unklar", … */
export function MailChip({ mail, now }: { mail: Pick<BookingMail, "state" | "delivery" | "sentAt">; now: number }) {
  const t = useTranslations("app.bookings.mail.state");
  const word = mailWord(mail, now);
  const look = MAIL_LOOK[word];
  return (
    <Badge tone={look.tone} size="sm" data-mail-state={word} className="shrink-0">
      <Icon icon={look.icon} size="xs" />
      {t(word)}
    </Badge>
  );
}

/** "Neu": a booking that arrived while the place was open. */
export function FreshChip() {
  const t = useTranslations("app.bookings");
  return (
    <Badge tone="primary" size="sm" className="shrink-0">
      {t("fresh.badge")}
    </Badge>
  );
}
