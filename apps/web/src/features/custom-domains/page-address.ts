import type { Locale } from "@/i18n/routing";
import { creatorPath } from "@/lib/creator-language";
import { creatorOrigin, kitAddress, kitUrl, pageAddress, pageUrl, projectUrl } from "@/lib/page-url";

/**
 * Custom domains (ADR 0125): a creator page's addresses once it has its own domain. `domain` is public_domain()'s
 * answer (loadPublicPage's `domain`): the hostname while the domain is active and its owner has Pro, else null, and
 * then every address is the Linkyo one (lib/page-url.ts). Used by the creator routes for their canonical link, link
 * preview and printed address (the QR code: desktopQrUrl in lib/desktop-qr-url.ts); the page's HTML is otherwise the same on both hosts (one cached copy).
 * A module of its own, not part of page-url.ts, which is in the dashboard's first load.
 */

/** The page: "https://www.mila-musik.de", else "https://linkyo.app/mila". */
export const canonicalPageUrl = (username: string, domain?: string | null): string => (domain ? `https://${domain}` : pageUrl(username));

/** A project: "https://www.mila-musik.de/hafenlicht". */
export const canonicalProjectUrl = (username: string, slug: string, domain?: string | null): string => (domain ? `https://${domain}/${slug}` : projectUrl(username, slug));

/** The media kit (MEDIA_KIT_SEGMENT, written out as in page-url.ts): "https://www.mila-musik.de/media-kit". */
export const canonicalKitUrl = (username: string, domain?: string | null): string => (domain ? `https://${domain}/media-kit` : kitUrl(username));

/**
 * An address of the page in one of its languages (ADR 0124; `language` null: the plain address, which picks the
 * visitor's), on the origin its canonical names: "https://www.mila-musik.de/en" and
 * "https://www.mila-musik.de/en/hafenlicht" while the domain is its address, else "https://linkyo.app/en/mila" and
 * "https://linkyo.app/en/mila/hafenlicht". `suffix`: what follows the page ("/hafenlicht", "/media-kit"). The plain
 * address is the one canonicalPageUrl, canonicalProjectUrl and canonicalKitUrl name.
 */
export const canonicalLanguageUrl = (username: string, language: Locale | null, suffix = "", domain?: string | null): string =>
  domain ? `https://${domain}${language ? `/${language}` : ""}${suffix}` : `${creatorOrigin()}${creatorPath(username, language)}${suffix}`;

/** Shown to people and printed: "www.mila-musik.de", else "linkyo.app/mila". */
export const shownPageAddress = (username: string, domain?: string | null): string => domain ?? pageAddress(username);

/** The media kit, shown and printed: "www.mila-musik.de/media-kit". */
export const shownKitAddress = (username: string, domain?: string | null): string => (domain ? `${domain}/media-kit` : kitAddress(username));
