import { icons } from "@linkyo/ui";
import { Ban, CheckCheck, CircleCheck, CircleHelp, Clock, Hourglass, MailCheck, MailQuestion, MailWarning, MailX, Send, TimerOff, UserX, type LucideIcon } from "lucide-react";

import type { BookingStatus } from "./types";
import type { ChipTone, MailWord } from "./ui";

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
