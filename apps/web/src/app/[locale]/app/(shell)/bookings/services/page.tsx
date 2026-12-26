import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ServicesPane } from "@/features/app/bookings/services-pane";
import { EXCEPTION_LAW } from "@/features/legal/visitor-withdrawal";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const [t, tMeta] = await Promise.all([getTranslations({ locale, namespace: "app.bookings.panes" }), getTranslations({ locale, namespace: "app.meta" })]);
  return { title: `${t("services")} · ${tMeta("bookings")}` };
}

/** Leistungen: the services with their options, and the places (ADR 0110 §14). The law's words stay on the server. */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ServicesPane law={EXCEPTION_LAW} />;
}
