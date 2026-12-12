import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { DomainScreen } from "@/features/app/settings/domain-screen";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const [t, tMeta] = await Promise.all([
    getTranslations({ locale, namespace: "app.settings.panes" }),
    getTranslations({ locale, namespace: "app.meta" }),
  ]);
  return { title: `${t("domain")} · ${tMeta("settings")}` };
}

/** Settings › Eigene Domain (ADR 0125): the page under the creator's own domain. A route of its own: none of it loads with the dashboard. */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <DomainScreen />;
}
