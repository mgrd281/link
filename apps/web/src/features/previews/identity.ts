import type { Page } from "@linkyo/blocks";

/**
 * The address and the badge a visitor sees are the prepared page's, not the document's (H3.4). Pure: the browser and the
 * server use the same function.
 */
type Pages = Partial<Record<"de" | "en" | "ar", Page>>;

/** The pages with the prepared page's own address and badge in every language's profile. */
export function withIdentity(pages: Pages, own: { username: string; verified: boolean }): Pages {
  return Object.fromEntries(
    Object.entries(pages).map(([locale, page]) => [locale, { ...page, profile: { ...page.profile, username: own.username, verified: own.verified } }]),
  );
}
