import { ArrowLeft, CircleAlert, Clock, Eye, MailCheck } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { FanLink, FanPage, fanPageMetadata, FanText } from "@/features/fans/fan-page";
import { FAN_CONFIRM_DAYS } from "@/features/fans/limits";
import { backPath, isSignUpState, type SignUpState } from "@/features/fans/states";

interface Props {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return fanPageMetadata(locale);
}

const ICONS: Record<SignUpState, typeof MailCheck> = {
  sent: MailCheck,
  sample: Eye,
  invalid: CircleAlert,
  full: CircleAlert,
  busy: Clock,
  limited: Clock,
  unavailable: CircleAlert,
  failed: CircleAlert,
};

/**
 * /<locale>/fans/sent: what a sign-up did, when the form went without JavaScript (POST /api/fans/subscribe answers
 * with a 303 here). The state comes from the address, so this page knows nothing of the visitor; "back" leads to the
 * page the form was on (a path on this site only, `backPath`).
 */
export default async function Page({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const query = await searchParams;
  const state: SignUpState = isSignUpState(query.state) ? query.state : "unavailable";
  const back = backPath(query.back);
  const t = await getTranslations({ locale, namespace: "fans" });
  return (
    <FanPage locale={locale} icon={ICONS[state]} title={t(`sent.${state}.title`)}>
      <div className="grid gap-3" role="status" data-fan-state={state}>
        <FanText>{t(`sent.${state}.body`, { days: FAN_CONFIRM_DAYS })}</FanText>
      </div>
      {back ? (
        <FanLink href={back} icon={ArrowLeft}>
          {t("back")}
        </FanLink>
      ) : null}
    </FanPage>
  );
}
