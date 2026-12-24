import "server-only";

import { fromOwnPage } from "@/features/analytics/filter";

/**
 * Whether a browser says that a page of another website sent this request. Asked before a limit counts: a hidden form or a
 * `fetch` without a preflight reaches our routes from any page, and one that somebody else runs must not use up what its
 * visitors may ask for here. A request that names no page is let through: Linkyo's iPhone app signs in through the same
 * routes and sends neither header, and no browser leaves both out when a page posts to another website.
 */
export function fromAnotherSite(request: Request): boolean {
  const { headers } = request;
  // "none": the person did it themselves (an address typed, a bookmark), no page.
  if ((headers.get("sec-fetch-site") ?? "none") === "none" && !headers.has("origin")) return false;
  return !fromOwnPage(headers, headers.get("x-forwarded-host") ?? headers.get("host") ?? new URL(request.url).host);
}
