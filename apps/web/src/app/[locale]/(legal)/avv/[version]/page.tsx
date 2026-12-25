import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { avv, AVV_NOT_OPEN } from "@/features/legal/avv";
import { AVV_VERSIONS, avvHref, isAvvVersion } from "@/features/legal/avv-versions";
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
  return legalMetadata(locale, "avv", avvHref(version));
}

/** The contract for data processing in one version, as a creator accepted it: this address keeps its text for good. */
export default async function AvvVersionPage({ params }: Props) {
  const { locale, version } = await params;
  setRequestLocale(locale);
  if (!isAvvVersion(version)) notFound();
  return <LegalPage locale={locale} title="avv" doc={avv(version)} lead={legalOptions().bookings ? undefined : AVV_NOT_OPEN} released print />;
}
