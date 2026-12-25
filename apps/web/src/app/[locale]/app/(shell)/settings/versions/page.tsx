import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { VersionsScreen } from "@/features/app/versions/versions-screen";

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
  return { title: `${t("versions")} · ${tMeta("settings")}` };
}

/** Settings › Versionen (ADR 0120): the page's earlier versions, one restored into the working copy. */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <VersionsScreen />;
}
