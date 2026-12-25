"use client";

import { useTranslations } from "next-intl";
import { useCallback, useMemo } from "react";

import { formatMinutes } from "@/features/bookings/format";
import { formatRangeIn } from "@/lib/time/zoned";

import { useBookings } from "./context";
import { errorCode, type BookingEvent, type BookingRow, type Currency, type OwnerWarning, type PlaceKind, type PriceMode } from "./types";
import { priceText } from "./ui";

/** What `app.bookings.history.actions` and `app.bookings.mail.kinds` have words for; anything newer reads "other". */
const HISTORY_ACTIONS: readonly string[] = ["created", "code_confirmed", "accepted", "declined", "expired", "cancelled", "withdrawn", "no_show", "completed", "email_corrected", "forgotten", "resent"];
const MAIL_KINDS: readonly string[] = [
  "confirmation",
  "request_received",
  "code",
  "updated",
  "cancelled",
  "declined",
  "reminder",
  "link_resend",
  "owner_new",
  "owner_request",
  "owner_changed",
  "owner_cancelled",
  "withdrawal",
  "owner_withdrawal",
];

/*
 * The words every pane of Buchungen shares (ADR 0110 §14): a refusal in plain words, the owner's warnings, a price, a
 * place's kind, a booking's time in the account's zone, and the name a booking goes by.
 */

export interface BookingWords {
  /** A refusal of the database, the route or the network, in words. */
  errorText: (error: unknown) => string;
  /** "Außerhalb deiner Zeiten · An einem Feiertag": the warnings a save came back with. */
  warningsText: (warnings: readonly OwnerWarning[]) => string;
  price: (row: Pick<BookingRow, "priceMode" | "priceCents" | "currency">) => string;
  /** An option's price: "90,00 €", "ab 120,00 €", "kostenlos", "Preis auf Anfrage". */
  priceOf: (mode: PriceMode, cents: number | null, currency: Currency) => string;
  placeKind: (kind: PlaceKind) => string;
  minutes: (minutes: number) => string;
  /** "Di., 22. Dez., 10:00–11:00" in the account's zone. */
  when: (row: Pick<BookingRow, "startsAt" | "endsAt">) => string;
  /** The visitor's name, or "Ohne Namen" once it was deleted. */
  name: (row: Pick<BookingRow, "visitorName">) => string;
  /** One line of the history: what happened ("Verschoben: 10:00 → 11:00", its times by `time`) and who did it. */
  history: (event: BookingEvent, time: (at: string | null) => string, visitor: string) => { what: string; actor: string };
  mailKind: (kind: string) => string;
}

export function useBookingWords(): BookingWords {
  const t = useTranslations("app.bookings");
  const tPlace = useTranslations("booking.block.places");
  const tBlock = useTranslations("booking.block");
  const { locale, zone, state } = useBookings();
  const healthAnswer = state?.settings.healthAnswer ?? null;

  const errorText = useCallback(
    (error: unknown) => {
      const code = errorCode(error);
      const detail = error instanceof Error && "detail" in error ? (error as { detail: string | null }).detail : null;
      if (code === "limit") return t(detail === "resend" ? "errors.limitResend" : detail === "email" ? "errors.limitEmail" : detail === "notify_code" ? "errors.limitCode" : "errors.limit");
      // The database says "health" for a question not answered and for "yes" alike; nobody is asked again who has answered.
      if (code === "agreement") return t(detail !== "health" ? "errors.agreement" : healthAnswer === "yes" ? "errors.agreementHealthYes" : "errors.agreementHealth");
      // Only a service saved before prices had to be fixed still has another one.
      if (code === "invalid" && detail === "price") return t("errors.price");
      return t(`errors.${code}`);
    },
    [t, healthAnswer],
  );

  // Each warning is a fragment of its own ("Außerhalb deiner Zeiten · An einem Feiertag"), as the status lines join.
  const warningsText = useCallback((warnings: readonly OwnerWarning[]) => warnings.map((warning) => t(`warnings.${warning}`)).join(" · "), [t]);

  return useMemo<BookingWords>(
    () => ({
      errorText,
      warningsText,
      price: (row) => priceText(locale, row.priceMode, row.priceCents, row.currency, { free: tBlock("free"), onRequest: tBlock("onRequest"), from: (price) => tBlock("from", { price }) }),
      priceOf: (mode, cents, currency) => priceText(locale, mode, cents, currency, { free: tBlock("free"), onRequest: tBlock("onRequest"), from: (price) => tBlock("from", { price }) }),
      placeKind: (kind) => tPlace(kind),
      minutes: (minutes) => formatMinutes(locale, minutes),
      when: (row) => formatRangeIn(locale, zone, new Date(row.startsAt), new Date(row.endsAt)),
      name: (row) => row.visitorName ?? t("detail.noName"),
      history: (event, time, visitor) => ({
        what:
          event.action === "moved"
            ? t("history.moved", { from: time(event.oldStartsAt), to: time(event.newStartsAt) })
            : t(`history.actions.${HISTORY_ACTIONS.includes(event.action) ? event.action : "other"}`),
        actor: event.actor === "visitor" ? visitor : t(`history.actors.${event.actor}`),
      }),
      mailKind: (kind) => t(`mail.kinds.${MAIL_KINDS.includes(kind) ? kind : "other"}`),
    }),
    [errorText, warningsText, locale, zone, t, tBlock, tPlace],
  );
}
