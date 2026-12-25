import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { LegalPage, legalMetadata } from "@/features/legal/legal-page";
import { legalOptions } from "@/features/legal/options";
import { agb } from "@/features/legal/texts";

interface Props {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return legalMetadata(locale, "terms", "/agb");
}

/** Allgemeine Geschäftsbedingungen, with this build's options (the contract e-mails carry the same). A draft until the owner releases it. */
export default async function AgbPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <LegalPage locale={locale} title="terms" doc={agb(legalOptions())} />;
}
