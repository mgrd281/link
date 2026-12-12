import { isKind } from "@linkyo/blocks/kinds";

/**
 * Where a creator page's footer leads (audit items 43 and 44, ADR 0094): Linkyo's privacy notice for
 * creator pages, the report form (DSA Art. 16) with the page's address filled in, the creator's own
 * imprint on the page (only once they filled it in), and "Made with Linkyo", which starts a page of
 * one's own on Linkyo's site. Every one is a real destination: no footer link is an in-page "#…" that
 * leads nowhere. A page whose media kit is public also leads to it, first (ADR 0095); a page in several languages
 * leads to each of them (ADR 0124).
 */
export interface CreatorFooterLinks {
  imprint?: string | undefined;
  privacy: string;
  report: string;
  /** "Made with Linkyo": the sign-up on Linkyo's own site, in the page's language. */
  credit: string;
  /**
   * The page's media kit ("Media kit for brands"), only while it is public and its owner keeps the link
   * (`kitFooterLink`, features/media-kit/entry.ts). Its words come from the server, so no kit message
   * reaches a client bundle.
   */
  kit?: CreatorFooterLink | undefined;
  /**
   * The page's languages (ADR 0124), only for a page with a second one (`languageLinks`, features/creator/page-language.ts):
   * plain links to each language's own address, drawn on the server with their words, so no script and no message
   * reaches the page for them.
   */
  languages?: CreatorLanguageLinks | undefined;
}

/** The footer's language links: the list's name, and each language by its own name ("English", "العربية"). */
export interface CreatorLanguageLinks {
  label: string;
  items: readonly CreatorLanguageLink[];
}

export interface CreatorLanguageLink {
  language: "de" | "en" | "ar";
  href: string;
  name: string;
  /** The language shown: "page" at its own address, "true" at the plain address (the same text, another address). */
  current?: "page" | "true" | undefined;
}

/** A footer link with its own words. */
export interface CreatorFooterLink {
  href: string;
  label: string;
}

/**
 * The sign-up behind "Made with Linkyo": `/{locale}/signup?kind=…&from=…&look=…` on Linkyo's own site
 * (`site`, its origin; "" for a path on the origin the page is served from), never the creator domain.
 * `kind` only when it is one of the welcome flow's kinds; `from` names the page the visitor came from;
 * `look` is passed only by a caller that found it in the gallery (features/previews/credit.ts), so the
 * sign-up starts with that look. All of it is in the address: no cookie, nothing stored.
 */
export function creditHref({ site = "", locale, from, kind, look }: { site?: string | undefined; locale: string; from?: string | undefined; kind?: string | undefined; look?: string | undefined }): string {
  const query = new URLSearchParams();
  if (isKind(kind)) query.set("kind", kind);
  if (from) query.set("from", from);
  if (look) query.set("look", look);
  const search = query.toString();
  return `${site}/${locale}/signup${search ? `?${search}` : ""}`;
}

/**
 * A creator page's footer links. `site` is Linkyo's own origin (`siteUrl().origin` on the server; ""
 * for paths on the origin the page is served from, as in the dashboard's previews and the samples);
 * `address` the page's own address, which the report form takes (without one the form starts empty);
 * `kit` the page's media kit, passed through as the route found it.
 */
export function creatorFooterLinks({
  site = "",
  locale,
  address,
  imprint,
  from,
  kind,
  look,
  kit,
  languages,
}: {
  site?: string | undefined;
  locale: string;
  address?: string | undefined;
  imprint?: string | undefined;
  from?: string | undefined;
  kind?: string | undefined;
  look?: string | undefined;
  kit?: CreatorFooterLink | undefined;
  languages?: CreatorLanguageLinks | undefined;
}): CreatorFooterLinks {
  return {
    ...(imprint ? { imprint } : {}),
    privacy: `${site}/${locale}/datenschutz#creator-pages`,
    report: `${site}/${locale}/melden${address ? `?url=${encodeURIComponent(address)}` : ""}`,
    credit: creditHref({ site, locale, from, kind, look }),
    ...(kit ? { kit } : {}),
    ...(languages ? { languages } : {}),
  };
}

/**
 * Whether the footer shows "Made with Linkyo" (ADR 0121):
 * - never under a Linkyo bar (`dock`: the bar carries Linkyo already, one is enough);
 * - on a public page, as the route was told (`credit`: false only when public_page() answered `hideCredit`, which it does
 *   only while the owner's switch is off and the account has Pro at the read);
 * - in a preview (the dashboard), as the owner switched it (`profile.visibility.credit`): the dashboard does not hold the
 *   plan there, and only a Pro owner can switch it off. A public page never reads that switch itself.
 */
export function creditShown({
  credit,
  dock,
  preview,
  profile,
}: {
  credit: boolean;
  dock?: unknown;
  preview?: boolean | undefined;
  profile: { visibility?: { credit?: boolean | undefined } | undefined };
}): boolean {
  if (dock || !credit) return false;
  return !(preview === true && profile.visibility?.credit === false);
}
