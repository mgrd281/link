import {
  BOOKING_SEGMENTS,
  isDocumentSegment,
  isMediaKitSegment,
  isProjectSlug,
  isUsernameFormat,
  MEDIA_KIT_ALIASES,
  MEDIA_KIT_SEGMENT,
  RESERVED_USERNAMES,
} from "@linkyo/blocks/rules";

import { routing } from "@/i18n/routing";

import { creatorKey, languageOf } from "./creator-language";

/**
 * Creator pages live at the root: `/<username>`, and their projects one level down at
 * `/<username>/<slug>`. The proxy rewrites those addresses to the internal routes `/u/<username>`
 * and `/u/<username>/<slug>` (their own root layout, in the page's language) before next-intl sees
 * them, so the addresses people share stay short and no language prefix or cookie is involved. Pure:
 * the proxy passes whether real accounts are on. The booking flow (`/<username>/termin`, ADR 0110 §1) is rewritten to
 * its own root, `/b/<key>`.
 */

const LOCALES: readonly string[] = routing.locales;

/** The one segment of a path like "/mila" or "/mila/", or null for "/", "/a/b" and the like. */
function singleSegment(pathname: string): string | null {
  const match = /^\/([^/]+)\/?$/.exec(pathname);
  return match?.[1] ?? null;
}

/** The two segments of a path like "/mila/hafenlicht" or "/mila/hafenlicht/", or null for any other depth. */
export function twoSegments(pathname: string): [string, string] | null {
  const match = /^\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  return match?.[1] && match[2] ? [match[1], match[2]] : null;
}

/** A segment that could be someone's page: a valid address, not a language and not a product route. */
function isCreatorName(segment: string): boolean {
  return isUsernameFormat(segment) && !LOCALES.includes(segment) && !RESERVED_USERNAMES.has(segment);
}

/**
 * What may follow a creator's name: a project's address, one of the application's PDFs (cv, letter,
 * application), or the media kit (ADR 0095).
 */
const isSecondPart = (segment: string): boolean => isProjectSlug(segment) || isDocumentSegment(segment) || isMediaKitSegment(segment);

/** "termin" and "termine": the booking flow's words under a creator's name (ADR 0110 §1), both reserved project addresses. */
export type BookingSegment = (typeof BOOKING_SEGMENTS)[number];
export const isBookingSegment = (segment: string): segment is BookingSegment => (BOOKING_SEGMENTS as readonly string[]).includes(segment);

/**
 * "/mila/termin?lang=en&service=s1" → "/b/mila~en?service=s1": the booking flow's own root (ADR 0110 §1, §2), whose key
 * carries the language a `?lang=` names (one of the site's; any other value is dropped, and the flow then speaks the
 * page's language). The rest of the query is kept as it came: a rewrite to a new URL would drop it, and the flow keeps
 * its state there (`?service=&place=&minutes=&day=&start=`). "/mila/termine" → "/b/mila/termine": that word never opens
 * the flow, only an old project's address (`app/b/[key]/termine/page.tsx`).
 */
export function bookingRewrite(name: string, segment: BookingSegment, search: string): string {
  const query = new URLSearchParams(search);
  const language = languageOf(query.get("lang"));
  query.delete("lang");
  const key = creatorKey(name, language ? { kind: "fixed", language } : { kind: "accept", ranking: [] });
  const path = segment === "termin" ? `/b/${key}` : `/b/${key}/termine`;
  const rest = query.toString();
  return rest ? `${path}?${rest}` : path;
}

/** Whether an internal path (`creatorRewrite`) is the booking flow's, whose language is in its key already. */
export const isBookingPath = (internal: string): boolean => internal.startsWith("/b/");

/**
 * "/de/p/jonas-brandt/cv", "…/letter" and "…/application": a PDF of a prepared page (ADR 0089), an
 * attachment in one language rather than a page in three. The proxy drops the hreflang alternates
 * next-intl lists for every localized address from these answers (Arabic pages offer no PDFs, so
 * "/ar/p/<slug>/cv" is a 404).
 */
export function isPreparedDocument(pathname: string): boolean {
  const match = /^\/([^/]+)\/p\/[^/]+\/([^/]+)\/?$/.exec(pathname);
  return match !== null && LOCALES.includes(match[1] ?? "") && isDocumentSegment(match[2] ?? "");
}

/**
 * "/mila" → "/u/mila" and "/mila/hafenlicht" → "/u/mila/hafenlicht" when real accounts are on, the
 * first part could be someone's page and the second a project's address, a document of the page
 * ("/mila/cv" → "/u/mila/cv", its Lebenslauf as a PDF) or its media kit ("/mila/media-kit" →
 * "/u/mila/media-kit"); otherwise null. Every first-level route of
 * the app is a reserved name (and "p" and "i" are too short for one), so a product route is never
 * taken for a project. The documents' words are reserved project addresses, so the two never meet.
 *
 * "/mila/termin" and "/mila/termine" go to the booking flow's root (`bookingRewrite`, with `search`, the request's
 * query), whatever the bookings flag says: both are reserved project addresses, which `isSecondPart` refuses, so
 * without this a project renamed from either (`was`) could never answer its old address. Only that route reads the
 * flag and the renamed projects (ADR 0110 §1, "The old project address").
 */
export function creatorRewrite(pathname: string, enabled: boolean, search = ""): string | null {
  if (!enabled) return null;
  const segment = singleSegment(pathname);
  if (segment !== null) return isCreatorName(segment) ? `/u/${segment}` : null;
  const pair = twoSegments(pathname);
  if (pair === null) return null;
  const [name, project] = pair;
  if (!isCreatorName(name)) return null;
  if (isBookingSegment(project)) return bookingRewrite(name, project, search);
  return isSecondPart(project) ? `/u/${name}/${project}` : null;
}

/**
 * "/Mila" → "/mila", "/Mila/Hafenlicht" → "/mila/hafenlicht", "/Mila/CV" → "/mila/cv" and "/Mila/Termin" →
 * "/mila/termin" (a permanent redirect; the proxy keeps the query): addresses are lowercase, people type them as they
 * like. The words people type
 * for a media kit lead to its one address, whatever their case: "/mila/kit", "/mila/presse" and
 * "/Mila/MediaKit" → "/mila/media-kit" (ADR 0095).
 */
export function creatorRedirect(pathname: string): string | null {
  const segment = singleSegment(pathname);
  if (segment !== null) {
    if (segment === segment.toLowerCase()) return null;
    const lower = segment.toLowerCase();
    return isCreatorName(lower) ? `/${lower}` : null;
  }
  const pair = twoSegments(pathname);
  if (pair === null) return null;
  const [name, project] = pair;
  const lowerName = name.toLowerCase();
  const lowerProject = project.toLowerCase();
  // Before the lowercase check below: "/mila/kit" is all lowercase and still moves on.
  if (isCreatorName(lowerName) && MEDIA_KIT_ALIASES.has(lowerProject)) return `/${lowerName}/${MEDIA_KIT_SEGMENT}`;
  if (name === lowerName && project === lowerProject) return null;
  return isCreatorName(lowerName) && (isSecondPart(lowerProject) || isBookingSegment(lowerProject)) ? `/${lowerName}/${lowerProject}` : null;
}
