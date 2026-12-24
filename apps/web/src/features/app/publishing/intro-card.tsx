"use client";

import { icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { OfferCard } from "../home/offer-card";

/**
 * The card of Home's offer (ADR 0098), without what it does: "Änderungen erst zeigen, wenn sie fertig sind", the text,
 * "Einschalten" and the X. publishing-intro.tsx gives it its handlers. Without them (`onTurnOn` absent) it is the
 * placeholder Home shows while that chunk loads: the same card, so nothing below moves when the real one arrives,
 * with both buttons `aria-disabled` for that moment.
 */
export function IntroCard({ onTurnOn, onDismiss, turning = false, busy = false }: { onTurnOn?: () => void; onDismiss?: () => void; turning?: boolean; busy?: boolean }) {
  const t = useTranslations("app.publishing.intro");
  return <OfferCard icon={icons.live} title={t("title")} text={t("body")} action={t("on")} onAction={onTurnOn} loading={turning} blocked={busy} dismiss={t("dismiss")} onDismiss={onDismiss} />;
}
