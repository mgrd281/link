import { CircleAlert, CircleCheck, Clock, UserMinus } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { bdi, FanAction, FanNotice, FanPage, fanPageMetadata, FanText } from "@/features/fans/fan-page";
import { pageWait } from "@/features/fans/server/link-button";
import { readLink } from "@/features/fans/server/links";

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
 * /<locale>/fans/unsubscribe?t=…: every fan e-mail's unsubscribe link (ADR 0122). No sign-in: the token is the key.
 * Opening it changes nothing; the button posts to /api/fans/unsubscribe, which deletes the address at once and leads
 * back here. Works whether or not the fan list is switched on. After too many tries from one place the button's route
 * leads back here with `wait` (minutes): the button stays, with a note saying how long to wait.
 */
export default async function Page({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const query = await searchParams;
  const token = query.t;
  const wait = pageWait(query.wait);
  const view = await readLink("unsubscribe", token);
  const t = await getTranslations({ locale, namespace: "fans" });
  const creator = view.name ?? "";

  switch (view.state) {
    case "listed":
      return (
        <FanPage locale={locale} icon={UserMinus} title={t("unsubscribe.listed.title")}>
          <FanText>{t.rich("unsubscribe.listed.body", { creator, name: bdi })}</FanText>
          {wait ? (
            <FanNotice icon={Clock} state="limited">
              {t("wait", { minutes: wait })}
            </FanNotice>
          ) : null}
          <FanAction action="/api/fans/unsubscribe" token={String(token)} locale={locale} label={t("unsubscribe.listed.action")} icon={UserMinus} />
        </FanPage>
      );
    case "unsubscribed":
      return (
        <FanPage locale={locale} icon={CircleCheck} title={t("unsubscribe.done.title")}>
          <div role="status" className="grid gap-3" data-fan-state="unsubscribed">
            <FanText>{t.rich("unsubscribe.done.body", { creator, name: bdi })}</FanText>
          </div>
        </FanPage>
      );
    case "unavailable":
      return (
        <FanPage locale={locale} icon={CircleAlert} title={t("unavailable.title")}>
          <FanText>{t("unavailable.body")}</FanText>
        </FanPage>
      );
    default:
      return (
        <FanPage locale={locale} icon={CircleAlert} title={t("unsubscribe.unknown.title")}>
          <FanText>{t("unsubscribe.unknown.body")}</FanText>
        </FanPage>
      );
  }
}
