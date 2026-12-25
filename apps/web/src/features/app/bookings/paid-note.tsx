"use client";

import { Banner, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { PlaceLink } from "./place-link";
import { textsHref } from "./to-missing";
import type { PaidReason } from "./types";

const SETTINGS_LEGAL_HREF = "/app/settings/legal";

/** The way to what a paid service still waits for (ADR 0143): the legal notice, or Optionen › Texte. */
export function PaidWay({ reason, onClick }: { reason: PaidReason; onClick?: () => void }) {
  const t = useTranslations("app.bookings.options");
  const more = onClick ? { onClick } : {};
  return reason === "phone" ? (
    <PlaceLink href={SETTINGS_LEGAL_HREF} icon={icons.document} {...more}>
      {t("legal.all")}
    </PlaceLink>
  ) : (
    <PlaceLink href={textsHref()} icon={icons.settings} {...more}>
      {t("reasons.toTexts")}
    </PlaceLink>
  );
}

/** Free services can be booked and paid ones not yet: what is missing, on Übersicht and Leistungen. */
export function PaidNote({ reason }: { reason: PaidReason }) {
  const t = useTranslations("app.bookings.gate.paid");
  return (
    <div data-paid-note={reason}>
      <Banner status="info" title={t(reason)} action={<PaidWay reason={reason} />} announce="off" />
    </div>
  );
}
