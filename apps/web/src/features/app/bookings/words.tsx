"use client";

import { useTranslations } from "next-intl";
import { useCallback, useMemo } from "react";

import { formatMinutes } from "@/features/bookings/format";
import { formatRangeIn } from "@/lib/time/zoned";

import { useBookings } from "./context";
import { errorCode, type BookingRow, type Currency, type OwnerWarning, type PlaceKind, type PriceMode } from "./types";
import { priceText } from "./ui";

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
}

export function useBookingWords(): BookingWords {
  const t = useTranslations("app.bookings");
  const tPlace = useTranslations("booking.block.places");
  const tBlock = useTranslations("booking.block");
  const { locale, zone } = useBookings();

  const errorText = useCallback(
    (error: unknown) => {
      const code = errorCode(error);
      const detail = error instanceof Error && "detail" in error ? (error as { detail: string | null }).detail : null;
      if (code === "limit") return t(detail === "resend" ? "errors.limitResend" : detail === "email" ? "errors.limitEmail" : detail === "notify_code" ? "errors.limitCode" : "errors.limit");
      return t(`errors.${code}`);
    },
    [t],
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
    }),
    [errorText, warningsText, locale, zone, t, tBlock, tPlace],
  );
}
