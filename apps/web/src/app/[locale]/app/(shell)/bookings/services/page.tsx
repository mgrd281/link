import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ServicesPane } from "@/features/app/bookings/services-pane";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const [t, tMeta] = await Promise.all([getTranslations({ locale, namespace: "app.bookings.panes" }), getTranslations({ locale, namespace: "app.meta" })]);
  return { title: `${t("services")} · ${tMeta("bookings")}` };
}

/** Leistungen: the services with their options, and the places (ADR 0110 §14). */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ServicesPane />;
}
