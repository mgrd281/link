import { isKind } from "@linkyo/blocks/kinds";
import type { ReactNode } from "react";

/**
 * Where a creator page's footer leads (audit items 43 and 44, ADR 0094): Linkyo's privacy notice for
 * creator pages, the report form (DSA Art. 16) with the page's address filled in, the creator's own
 * imprint on the page (only once they filled it in), and "Made with Linkyo", which starts a page of
 * one's own on Linkyo's site. Every one is a real destination: no footer link is an in-page "#…" that
 * leads nowhere. A page whose media kit is public also leads to it (ADR 0095), and one that offers paid
 * appointments to the form "Vertrag widerrufen", before everything else.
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
   * "Vertrag widerrufen" (§ 356a BGB): the form for this creator's visitors, while paid appointments are offered or a time
   * to withdraw still runs (`public_page_extras()`, features/bookings/manage/revoke-link.tsx).
   */
  revoke?: { href: string; label: ReactNode } | undefined;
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
 * `kit` the page's media kit and `revoke` its form "Vertrag widerrufen", passed through as the route found them.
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
  revoke,
}: {
  site?: string | undefined;
  locale: string;
  address?: string | undefined;
  imprint?: string | undefined;
  from?: string | undefined;
  kind?: string | undefined;
  look?: string | undefined;
  kit?: CreatorFooterLink | undefined;
  revoke?: CreatorFooterLinks["revoke"];
}): CreatorFooterLinks {
  return {
    ...(imprint ? { imprint } : {}),
    privacy: `${site}/${locale}/datenschutz#creator-pages`,
    report: `${site}/${locale}/melden${address ? `?url=${encodeURIComponent(address)}` : ""}`,
    credit: creditHref({ site, locale, from, kind, look }),
    ...(kit ? { kit } : {}),
    ...(revoke ? { revoke } : {}),
  };
}
