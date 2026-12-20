import type { Page } from "@linkyo/blocks";

import { findProject } from "@/features/directions/poster/find-project";
import type { Locale } from "@/i18n/routing";
import { readCreatorKey } from "@/lib/creator-language";
import type { BookingSegment } from "@/lib/creator-path";

/**
 * The booking flow's root, `/b/<key>`, reached as `/<username>/termin` (and `/<username>/termine`) through the proxy
 * (ADR 0110 §1, §2). Pure: the routes in `app/b/[key]` read the page and the flag and ask here what to answer.
 */

/**
 * The key read back: the name and the language a `?lang=` named (null: the page's own). Null for anything the proxy
 * never makes for this route: an invalid name, an unknown language, and a visitor's ranking (`~~`, ADR 0124's form for
 * `/u`): one booking address is one language, chosen by the visitor or the page, never by a header.
 */
export function readBookingKey(param: string): { username: string; language: Locale | null } | null {
  const read = readCreatorKey(param);
  if (!read) return null;
  if (read.ask.kind === "fixed") return { username: read.username, language: read.ask.language };
  return read.ask.ranking.length === 0 ? { username: read.username, language: null } : null;
}

/** The project that held this word as its address before the bookings migration reserved it (its `was`), or null. */
export function movedProject(page: Page, segment: BookingSegment, now: Date = new Date()): string | null {
  const lookup = findProject(page, segment, now);
  return lookup?.kind === "moved" ? lookup.slug : null;
}

/** What the address answers: a permanent redirect to the renamed project, the creator page's 404, or the flow. */
export type BookingAddressAnswer = { kind: "moved"; slug: string } | { kind: "missing" } | { kind: "flow" };

/**
 * ADR 0110 §1, "The old project address", for a public page (an unknown or non-public one is a 404 before this):
 * - bookings switched off: a project renamed from the word answers 308 to its new address, else the 404;
 * - bookings on, "termine": the same (the flow lives at "termin" only);
 * - bookings on, "termin": a renamed project answers 308 only while the account has no offer; otherwise the flow wins
 *   (with no offer it shows that bookings are not possible right now).
 */
export function bookingAddressAnswer({ bookings, segment, moved, offer }: { bookings: boolean; segment: BookingSegment; moved: string | null; offer: boolean }): BookingAddressAnswer {
  if (bookings && segment === "termin" && (offer || moved === null)) return { kind: "flow" };
  return moved === null ? { kind: "missing" } : { kind: "moved", slug: moved };
}

/**
 * The public address of the flow in a language, with the rest of the query kept: `/<username>/termin?…&lang=<lang>`.
 * A key without a language is shown in the page's language; when that is not the root's default, the route leads here
 * once, so `<html lang dir>` (set by the root layout from the key alone) and the text agree (WCAG 3.1.1).
 */
export function flowAddress(username: string, language: Locale, query: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (name === "lang" || value === undefined) continue;
    for (const one of Array.isArray(value) ? value : [value]) params.append(name, one);
  }
  params.set("lang", language);
  return `/${username}/termin?${params.toString()}`;
}
