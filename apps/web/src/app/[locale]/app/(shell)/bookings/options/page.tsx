import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { OptionsPane } from "@/features/app/bookings/options-pane";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const [t, tMeta] = await Promise.all([getTranslations({ locale, namespace: "app.bookings.panes" }), getTranslations({ locale, namespace: "app.meta" })]);
  return { title: `${t("options")} · ${tMeta("bookings")}` };
}

/** Optionen: the switch with its gate, the rules, fields, texts, messages, legal, retention and the page action (ADR 0110 §14). */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <OptionsPane />;
}
