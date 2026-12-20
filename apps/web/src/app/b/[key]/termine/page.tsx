import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { bookingRoute } from "@/features/bookings/server/address-route";
import { NOINDEX } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: NOINDEX };

/**
 * `/<username>/termine` (rewritten here by proxy.ts): the word never opens the booking flow (ADR 0110 §1). A project
 * renamed from it by the bookings migration answers its old address with a permanent redirect (the word is reserved
 * for good, so it cannot be taken back); anything else is the creator page's 404.
 */
export default async function OldBookingWordRoute({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const route = await bookingRoute(key, "termine");
  if (route.kind === "moved") permanentRedirect(`/${route.username}/${route.slug}`);
  notFound();
}
