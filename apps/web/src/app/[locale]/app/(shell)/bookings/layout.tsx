import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { BookingsPlace } from "@/features/app/bookings/place";
import { bookingsEnabled } from "@/lib/flags";

/**
 * Buchungen (ADR 0110 §14): the place's frame around its four panes, so the title, the tabs and the open sheets stay
 * while a pane changes. Off until live: without bookings in this build there is no such place (the dashboard layout's
 * `GatedRouteCheck` answers the address with a real 404 first; this is the second line).
 */
export default function BookingsLayout({ children }: { children: ReactNode }) {
  if (!bookingsEnabled) notFound();
  return <BookingsPlace>{children}</BookingsPlace>;
}
