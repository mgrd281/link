import type { Metadata } from "next";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";

import type { CreatorMessages } from "@/features/app/languages/language-preview";
import { LanguagesScreen } from "@/features/app/languages/languages-screen";
import { pickMessages } from "@/i18n/client-messages";
import { routing } from "@/i18n/routing";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app.meta" });
  return { title: t("languages") };
}

/**
 * The page's languages (ADR 0124): its own route, so the dashboard's first load carries none of it. The preview shows
 * the page in the language being translated, with the page's own words in that language: the route passes them in all
 * three.
 */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const entries = await Promise.all(routing.locales.map(async (language) => [language, pickMessages(await getMessages({ locale: language }), ["creator", "common"])] as const));
  return <LanguagesScreen creatorMessages={Object.fromEntries(entries) as CreatorMessages} />;
}
