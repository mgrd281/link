"use client";

import { useTranslations } from "next-intl";

import { bookingsEnabled } from "@/lib/flags";

/**
 * What the two questions before an address is blocked add, and the form that asks none says: that the block ends by itself
 * after 6 months. The bookings' nightly purge ends it (`booking_purge`, 20270101100000_booking_ready.sql), which the
 * database has before bookings are switched on (docs/SUPABASE_SETUP.md, go-live step 27). Without the switch nobody can
 * tell from here whether it runs, so nothing is said, and the words are not in the page either (`admin.bookings`,
 * i18n/client-messages.ts).
 */
export function useBlockEnds(): string {
  const t = useTranslations("admin");
  return bookingsEnabled ? ` ${t("bookings.blockEnds")}` : "";
}
