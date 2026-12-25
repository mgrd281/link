import { icons, mailSentIcon, removePersonIcon, thanksIcon } from "@linkyo/ui";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { bdi, FanAction, FanLink, FanNotice, FanPage, fanPageMetadata, FanText } from "@/features/fans/fan-page";
import { FAN_CONFIRM_DAYS } from "@/features/fans/limits";
import { pageWait } from "@/features/fans/server/link-button";
import { readLink } from "@/features/fans/server/links";
import { unsubscribeToken } from "@/features/fans/tokens";

interface Props {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return fanPageMetadata(locale);
}

/**
 * /<locale>/fans/confirm?t=…: the confirmation e-mail's link (ADR 0122). Opening it changes nothing (a mail scanner
 * that follows links confirms nobody); the button posts to /api/fans/confirm, which leads back here. Confirmed, the
 * page names the creator and shows the way to unsubscribe (the unsubscribe token follows from this link's token).
 * After too many tries from one place the button's route leads back here with `wait` (minutes): the button stays,
 * with a note saying how long to wait.
 */
export default async function Page({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const query = await searchParams;
  const token = query.t;
  const wait = pageWait(query.wait);
  const view = await readLink("confirm", token);
  const t = await getTranslations({ locale, namespace: "fans" });
  const creator = view.name ?? "";
  const pageLink = view.username ? (
    <FanLink href={`/${view.username}`} icon={icons.back}>
      {t.rich("toPage", { creator, name: bdi })}
    </FanLink>
  ) : null;
  const leave = typeof token === "string" && view.state !== "unknown" && view.state !== "unavailable" ? `/${locale}/fans/unsubscribe?t=${unsubscribeToken(token)}` : null;

  switch (view.state) {
    case "pending":
      return (
        <FanPage locale={locale} icon={mailSentIcon} title={t("confirm.pending.title")}>
          <FanText>{t.rich("confirm.pending.body", { creator, name: bdi })}</FanText>
          {wait ? (
            <FanNotice icon={icons.time} state="limited">
              {t("wait", { minutes: wait })}
            </FanNotice>
          ) : null}
          <FanAction action="/api/fans/confirm" token={String(token)} locale={locale} label={t("confirm.pending.action")} icon={thanksIcon} />
          <FanText>{t("confirm.pending.notYou")}</FanText>
          {leave ? (
            <FanLink href={leave} icon={removePersonIcon}>
              {t("confirm.pending.remove")}
            </FanLink>
          ) : null}
        </FanPage>
      );
    case "confirmed":
      return (
        <FanPage locale={locale} icon={thanksIcon} title={t("confirm.confirmed.title")}>
          <div role="status" className="grid gap-3" data-fan-state="confirmed">
            <FanText>{t.rich("confirm.confirmed.body", { creator, name: bdi })}</FanText>
          </div>
          {pageLink}
          {leave ? (
            <FanLink href={leave} icon={removePersonIcon}>
              {t("unsubscribeLink")}
            </FanLink>
          ) : null}
        </FanPage>
      );
    case "expired":
      return (
        <FanPage locale={locale} icon={icons.time} title={t("confirm.expired.title")}>
          <FanText>{t.rich("confirm.expired.body", { creator, name: bdi, days: FAN_CONFIRM_DAYS })}</FanText>
          {pageLink}
        </FanPage>
      );
    case "unavailable":
      return (
        <FanPage locale={locale} icon={icons.error} title={t("unavailable.title")}>
          <FanText>{t("unavailable.body")}</FanText>
        </FanPage>
      );
    default:
      return (
        <FanPage locale={locale} icon={icons.error} title={t("confirm.unknown.title")}>
          <FanText>{t("confirm.unknown.body")}</FanText>
        </FanPage>
      );
  }
}
