import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { BookingScreen } from "@/features/admin/bookings/booking-screen";
import { normaliseReference } from "@/features/bookings/reference";
import { bookingsEnabled } from "@/lib/flags";

interface Props {
  params: Promise<{ locale: string; ref: string }>;
}

/** The reference as the database spells it, or null: an address that cannot exist. */
const referenceOf = (typed: string) => (bookingsEnabled ? normaliseReference(typed) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, ref } = await params;
  if (referenceOf(ref) === null) return { title: (await getTranslations({ locale, namespace: "errors.meta" }))("notFound") };
  // Never the reference: a tab's title stands in the browser's history and in a shared screen.
  const t = await getTranslations({ locale, namespace: "admin.meta" });
  return { title: t("booking") };
}

/** One booking for the team. */
export default async function Page({ params }: Props) {
  const { locale, ref } = await params;
  // The layout answers these addresses with a 404 first (features/errors/gated-routes.ts); this stays as the second line.
  const reference = referenceOf(ref);
  if (reference === null) notFound();
  setRequestLocale(locale);
  return <BookingScreen reference={reference} />;
}
