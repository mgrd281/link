import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { avv, AVV_NOT_OPEN } from "@/features/legal/avv";
import { AVV_NEWEST } from "@/features/legal/avv-versions";
import { LegalPage, legalMetadata } from "@/features/legal/legal-page";
import { legalOptions } from "@/features/legal/options";

interface Props {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return legalMetadata(locale, "avv", "/avv");
}

/** The contract for data processing between a creator who takes bookings and Linkyo (Art. 28 DSGVO), in its newest version. */
export default async function AvvPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <LegalPage locale={locale} title="avv" doc={avv(AVV_NEWEST)} lead={legalOptions().bookings ? undefined : AVV_NOT_OPEN} released print />;
}
