import type { Metadata } from "next";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";

import { loadDesktopQrMessages } from "@/features/app/desktop-qr-messages";
import { OwnPageScreen } from "@/features/app/own-page-screen";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app.meta" });
  return { title: t("preview") };
}

/**
 * "View my page". The page's QR code on computers (ADR 0101) speaks the page's language, not the dashboard's: the box's
 * words come in all three.
 */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const qrMessages = await loadDesktopQrMessages((language) => getMessages({ locale: language }));
  return <OwnPageScreen qrMessages={qrMessages} />;
}
