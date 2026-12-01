import { cn } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";

import { displayStyle } from "@/features/directions/poster/styles";

import { ageBand, countryName, percent, type KitLocale } from "./format";
import type { AudienceView } from "./view";

/**
 * Audience (ADR 0095): the creator's figures from their platform's analytics, in up to three groups: top
 * countries (largest first), age (youngest first), and gender with the engagement rate. Each row leads with its
 * percentage as text; the bar under it is decoration (`aria-hidden`), in the accent on a hairline, at the page's
 * own corners, and stays on paper (`print-exact`). On paper a row never splits, but the groups may continue on the
 * next page, side by side as they stand, so the audience never leaves half a page empty.
 */
export function KitAudience({ audience, locale }: { audience: AudienceView; locale: KitLocale }) {
  const t = useTranslations("mediaKit.audience");
  const rtl = locale === "ar";
  const groups: { key: string; title: string; body: ReactNode }[] = [];
  if (audience.countries.length > 0) {
    groups.push({ key: "countries", title: t("countries"), body: audience.countries.map((row) => <Share key={row.code} share={row.share} locale={locale} label={countryName(row.code, locale)} />) });
  }
  if (audience.ages.length > 0) {
    groups.push({
      key: "ages",
      title: t("ages"),
      // An age range reads in the page's own direction ("18–24" stays "18–24" inside Arabic).
      body: audience.ages.map((row) => <Share key={row.band} share={row.share} locale={locale} label={<bdi dir={rtl ? "rtl" : "ltr"}>{ageBand(row.band)}</bdi>} />),
    });
  }
  const gender = audience.gender.length > 0 ? audience.gender.map((row) => <Share key={row.key} share={row.share} locale={locale} label={t(row.key)} />) : null;
  // A figure under its heading, as large as the reach's on a phone: one number says the most here.
  const engagement =
    audience.engagement === null ? null : (
      <p className="font-creator-display text-h1 leading-none @work:text-display-sm print:text-h2" style={displayStyle}>
        <bdi dir="ltr">{percent(audience.engagement, locale)}</bdi>
      </p>
    );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-10 @prose:grid-cols-2 @work:grid-cols-3 print:grid-cols-3 print:gap-y-6">
      {groups.map((group) => (
        <Group key={group.key} title={group.title}>
          {group.body}
        </Group>
      ))}
      {gender || engagement ? (
        // The third column: gender over the engagement rate.
        <div className="grid min-w-0 content-start gap-8 print:gap-6">
          {gender ? <Group title={t("gender")}>{gender}</Group> : null}
          {engagement ? (
            <div className="grid min-w-0 content-start gap-3 print:break-inside-avoid">
              <h3 className="text-small font-semibold text-creator-fg-muted">{t("engagement")}</h3>
              {engagement}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-4 print:gap-3">
      <h3 className="text-small font-semibold text-creator-fg-muted">{title}</h3>
      {children}
    </div>
  );
}

/** One row: the share as text first, its label, then the bar on a hairline. */
function Share({ share, label, locale }: { share: number; label: ReactNode; locale: KitLocale }) {
  return (
    <div className="grid gap-2 print:break-inside-avoid print:gap-1">
      <p className="flex items-baseline gap-3">
        <bdi dir="ltr" className="text-title font-semibold tabular-nums print:text-body">
          {percent(share, locale)}
        </bdi>
        <span dir="auto" className="min-w-0 text-small text-creator-fg-muted">
          {label}
        </span>
      </p>
      <span aria-hidden className="relative block h-1">
        <span className="absolute inset-x-0 top-1/2 block h-px -translate-y-1/2 bg-creator-line" />
        <span className={cn("relative block h-1 w-(--w) rounded-creator-button bg-creator-accent print-exact")} style={{ "--w": `${String(share)}%` } as CSSProperties} />
      </span>
    </div>
  );
}
