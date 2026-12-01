import type { Metadata } from "next";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";

import { loadKitMessages } from "@/features/app/media-kit/kit-messages";
import { OwnerKitScreen } from "@/features/app/media-kit/owner-kit-screen";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app.meta" });
  return { title: t("mediaKit") };
}

/** The owner's full view of the media kit, exactly as brands see it (ADR 0095), outside the shell like "View my page". */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const kitMessages = await loadKitMessages((language) => getMessages({ locale: language }));
  return <OwnerKitScreen kitMessages={kitMessages} />;
}
