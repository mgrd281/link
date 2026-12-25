import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { LegalPage, legalMetadata } from "@/features/legal/legal-page";
import { legalOptions } from "@/features/legal/options";
import { datenschutz } from "@/features/legal/texts";

interface Props {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return legalMetadata(locale, "privacy", "/datenschutz");
}

/**
 * Datenschutzerklärung, including creator pages (#creator-pages) and bookings (#terminbuchung). A draft until the owner
 * releases it. It describes
 * the cookie-free counting (#statistik) only while the counting runs (LINKYO_ANALYTICS), and tour dates from
 * Ticketmaster (#ticketmaster) only while they run (TICKETMASTER_API_KEY with real accounts, `eventFeedsEnabled()`);
 * both come from `legalOptions()`. So the page says what the site does: on Vercel an environment change comes with a
 * new build, and with it this text.
 */
export default async function DatenschutzPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <LegalPage locale={locale} title="privacy" doc={datenschutz(legalOptions())} />;
}
