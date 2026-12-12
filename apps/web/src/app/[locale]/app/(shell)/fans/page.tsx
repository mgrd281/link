import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { FansScreen } from "@/features/app/fans/fans-screen";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app.meta" });
  return { title: t("fans") };
}

/** The fan list (ADR 0122): its own route, so the dashboard's first load carries none of it. */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <FansScreen />;
}
