import { isDocumentSegment, isMediaKitSegment, isProjectSlug, isUsernameFormat, MEDIA_KIT_ALIASES, MEDIA_KIT_SEGMENT, RESERVED_USERNAMES } from "@linkyo/blocks/rules";

import { routing } from "@/i18n/routing";

/**
 * Creator pages live at the root: `/<username>`, and their projects one level down at
 * `/<username>/<slug>`. The proxy rewrites those addresses to the internal routes `/u/<username>`
 * and `/u/<username>/<slug>` (their own root layout, in the page's language) before next-intl sees
 * them, so the addresses people share stay short and no language prefix or cookie is involved. Pure:
 * the proxy passes whether real accounts are on.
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
 */
export function creatorRewrite(pathname: string, enabled: boolean): string | null {
  if (!enabled) return null;
  const segment = singleSegment(pathname);
  if (segment !== null) return isCreatorName(segment) ? `/u/${segment}` : null;
  const pair = twoSegments(pathname);
  if (pair === null) return null;
  const [name, project] = pair;
  return isCreatorName(name) && isSecondPart(project) ? `/u/${name}/${project}` : null;
}

/**
 * "/Mila" → "/mila", "/Mila/Hafenlicht" → "/mila/hafenlicht" and "/Mila/CV" → "/mila/cv" (a
 * permanent redirect): addresses are lowercase, people type them as they like. The words people type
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
  return isCreatorName(lowerName) && isSecondPart(lowerProject) ? `/${lowerName}/${lowerProject}` : null;
}
