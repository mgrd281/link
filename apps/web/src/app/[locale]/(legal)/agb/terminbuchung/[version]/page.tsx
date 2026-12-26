import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AVV_VERSIONS, isAvvVersion } from "@/features/legal/avv-versions";
import { BOOKING_TERMS_NOT_OPEN, bookingTerms } from "@/features/legal/booking-terms";
import { LegalPage, legalMetadata } from "@/features/legal/legal-page";
import { legalOptions } from "@/features/legal/options";

interface Props {
  params: Promise<{ locale: string; version: string }>;
}

/** Only versions there are; any other address is not found. */
export const dynamicParams = false;

export function generateStaticParams() {
  return AVV_VERSIONS.map((version) => ({ version }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, version } = await params;
  if (!isAvvVersion(version)) notFound();
  return legalMetadata(locale, "bookingTerms", `/agb/terminbuchung/${version}`);
}

/** The part "Terminbuchung" of the AGB in one version, as a creator accepted it with the contract: this address keeps its text for good. */
export default async function BookingTermsVersionPage({ params }: Props) {
  const { locale, version } = await params;
  setRequestLocale(locale);
  if (!isAvvVersion(version)) notFound();
  const t = await getTranslations({ locale, namespace: "legal" });
  return (
    <LegalPage
      locale={locale}
      title="bookingTerms"
      doc={bookingTerms(version)}
      lead={legalOptions().bookings ? undefined : BOOKING_TERMS_NOT_OPEN}
      whole={{ href: `/${locale}/agb`, label: t("wholeTerms") }}
      released
      print
    />
  );
}
