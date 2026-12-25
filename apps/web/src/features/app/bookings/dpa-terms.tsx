"use client";

import { icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { avvHref, bookingTermsHref, isAvvVersion, type AvvVersion } from "@/features/legal/avv-versions";
import { COMPANY } from "@/features/legal/company";

import { PlaceLink } from "./place-link";

/** A version or the company's name keeps its own order in a right-to-left line ("2026-12-25"). */
export const ltr = (text: string) => `\u2066${text}\u2069`;

/**
 * What an owner accepts before anybody can book (ADR 0110 §17, ADR 0142), the same in Optionen and in the setup sheet: the
 * contract for data processing in short and in the dashboard's language, the way to both whole texts, and what "Akzeptieren"
 * means. The button is the caller's and gets the version that is shown, so exactly that one is accepted. A version this
 * build has no text for is not offered: nobody accepts what cannot be read.
 */
export function DpaTerms({ version, children }: { version: string | null; children: (version: AvvVersion) => ReactNode }) {
  const t = useTranslations("app.bookings.options.dpa");
  const locale = useLocale();
  if (!isAvvVersion(version))
    return (
      <p className="text-small text-pretty text-fg-secondary" data-dpa-unavailable="">
        {t("unavailable")}
      </p>
    );
  const shown = ltr(version);
  const [before, after] = t("agree", { company: ltr(COMPANY.name), version: shown }).split(shown);
  return (
    <>
      <p className="text-small text-pretty text-fg-secondary">{t("summary")}</p>
      <ul className="grid list-disc gap-1 ps-5 text-small text-fg-secondary">
        <li>{t("points.role")}</li>
        <li>{t("points.purpose")}</li>
        <li>{t("points.processors")}</li>
        <li>{t("points.deletion")}</li>
      </ul>
      {/* In a new tab: what is typed here stays. */}
      <div className="grid justify-items-start" data-dpa-texts="">
        <PlaceLink href={avvHref(version)} icon={icons.external} external>
          {t("readContract")}
        </PlaceLink>
        {/* The rules of exactly this version, as the contract above; the link puts the language in front itself. */}
        <PlaceLink href={bookingTermsHref(locale, version).slice(`/${locale}`.length)} icon={icons.external} external>
          {t("readTerms")}
        </PlaceLink>
      </div>
      <p className="text-small text-pretty" data-dpa-agree="">
        {before}
        {/* The version stays on one line: it breaks after a hyphen otherwise. */}
        <span className="whitespace-nowrap">{shown}</span>
        {after}
      </p>
      <p className="text-caption text-pretty text-fg-secondary">{t("save")}</p>
      <p className="text-caption text-pretty text-fg-secondary">
        {`${t("german")}\u00a0· `}
        <span className="whitespace-nowrap">{t("version", { version: shown })}</span>
      </p>
      {children(version)}
    </>
  );
}
