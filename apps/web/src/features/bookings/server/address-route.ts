import "server-only";

import { loadPublicPage, type PublicPage } from "@/features/creator/public-page";
import type { Locale } from "@/i18n/routing";
import type { BookingSegment } from "@/lib/creator-path";
import { bookingsEnabled } from "@/lib/flags";

import { bookingAddressAnswer, movedProject, readBookingKey } from "../address";

/** What `/b/<key>` (or `/b/<key>/termine`) answers, with what the flow needs when it is the flow. */
export type BookingRoute =
  | { kind: "missing" }
  | { kind: "moved"; username: string; slug: string }
  | { kind: "flow"; username: string; language: Locale | null; found: PublicPage };

/**
 * The route's answer (ADR 0110 §1): an unknown key or a page that is not public is the 404; otherwise the page's
 * renamed project and its offer decide (`bookingAddressAnswer`). One page read per request (`loadPublicPage` is cached
 * per request and, with bookings on, brings the offer in the same call as the tour dates).
 */
export async function bookingRoute(param: string, segment: BookingSegment): Promise<BookingRoute> {
  const read = readBookingKey(param);
  if (!read) return { kind: "missing" };
  const found = await loadPublicPage(read.username);
  if (!found) return { kind: "missing" };
  const answer = bookingAddressAnswer({ bookings: bookingsEnabled, segment, moved: movedProject(found.page, segment), offer: (found.booking?.offer ?? null) !== null });
  if (answer.kind === "moved") return { kind: "moved", username: read.username, slug: answer.slug };
  if (answer.kind === "missing") return { kind: "missing" };
  return { kind: "flow", username: read.username, language: read.language, found };
}
