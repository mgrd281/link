import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { BookingsScreen } from "@/features/admin/bookings/bookings-screen";
import { bookingsEnabled } from "@/lib/flags";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  // Without bookings the place does not exist: a 404, and its tab says so.
  if (!bookingsEnabled) return { title: (await getTranslations({ locale, namespace: "errors.meta" }))("notFound") };
  const t = await getTranslations({ locale, namespace: "admin.meta" });
  return { title: t("bookings") };
}

/** Looking bookings up, and whether their e-mails, job and calendars run (only where bookings exist: NEXT_PUBLIC_BOOKINGS). */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  if (!bookingsEnabled) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  return <BookingsScreen />;
}
