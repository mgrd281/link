import type { Metadata } from "next";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";

import { loadKitMessages } from "@/features/app/media-kit/kit-messages";
import { OwnerKitScreen } from "@/features/app/media-kit/owner-kit-screen";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  // Its own title, apart from the editor's ("Media kit"): the words of the kit's preview.
  const t = await getTranslations({ locale, namespace: "app.mediaKit.preview" });
  return { title: t("label") };
}

/** The owner's full view of the media kit, exactly as brands see it (ADR 0095), outside the shell like "View my page". */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const kitMessages = await loadKitMessages((language) => getMessages({ locale: language }));
  return <OwnerKitScreen kitMessages={kitMessages} />;
}
