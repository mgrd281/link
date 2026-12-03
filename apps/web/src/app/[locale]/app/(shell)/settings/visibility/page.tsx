import type { Metadata } from "next";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";

import { loadDesktopQrMessages } from "@/features/app/desktop-qr-messages";
import { VisibilityScreen } from "@/features/app/settings/visibility-screen";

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
  return { title: `${t("visibility")} · ${tMeta("settings")}` };
}

/**
 * Settings › Sichtbarkeit. Its preview of the page's QR code on computers (ADR 0101) speaks the page's language, not
 * the dashboard's: the box's words come in all three.
 */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const qrMessages = await loadDesktopQrMessages((language) => getMessages({ locale: language }));
  return <VisibilityScreen qrMessages={qrMessages} />;
}
