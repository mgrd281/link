import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { ReactNode } from "react";

import { BookingsPlace } from "@/features/app/bookings/place";
import { siteState } from "@/features/marketing/site-state";
import { bookingsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

/**
 * Buchungen (ADR 0110 §14): the place's frame around its four panes, so the title, the tabs and the open sheets stay
 * while a pane changes. Off until live: without bookings in this build there is no such place (the dashboard layout's
 * `GatedRouteCheck` answers the address with a real 404 first; this is the second line).
 *
 * Reminders (ADR 0110 §12, "Honest reminders"): `siteState().bookingReminders` depends on LINKYO_BOOKING_REMINDERS and
 * the job's heartbeat, both known only while the site runs, so with real accounts the place is drawn when it is asked
 * for (`connection()`); the probe is kept a minute per server. The demo has no job: its reminders are always off and
 * the place stays prerendered.
 */
export default async function BookingsLayout({ children }: { children: ReactNode }) {
  if (!bookingsEnabled) notFound();
  if (supabaseEnabled) await connection();
  const { bookings, bookingReminders } = await siteState();
  return (
    <BookingsPlace reminders={bookingReminders === true} help={bookings}>
      {children}
    </BookingsPlace>
  );
}
