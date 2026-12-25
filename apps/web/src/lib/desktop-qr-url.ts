import { pageUrl } from "./page-url";

/*
 * The addresses desktop QR codes hold (ADR 0101). A module of their own, not part of page-url.ts: page-url is in the
 * dashboard's first load (Home's link card, the share tools), and these are needed only by /u pages, Settings ›
 * Sichtbarkeit and "View my page", so the dashboard's first load stays as it was.
 */

const configured = process.env.NEXT_PUBLIC_CREATOR_DOMAIN?.trim() ?? "";

/**
 * The creator domain was set on purpose (NEXT_PUBLIC_CREATOR_DOMAIN, which Next inlines at build): pages answer
 * there. Until it is, `linkyo.app` is only the name pages will have, and it may not answer yet.
 */
export const creatorDomainConfigured: boolean = configured !== "";

/**
 * The page (or its project) a desktop QR code leads to (ADR 0101): the canonical address once the creator domain is
 * configured; until then the address this deployment serves the page at (`origin`: `siteUrl().origin` on the server,
 * `location.origin` in the dashboard; proxy.ts serves `/<username>` there), so a code on screen never leads to a
 * domain that does not answer yet. Never marked: the dashboard's previews use it as it is, so the owner's own scans
 * are not counted as QR visits.
 */
export function desktopQrBase(origin: string, username: string, slug?: string): string {
  const base = creatorDomainConfigured ? pageUrl(username) : `${origin}/${username}`;
  return slug ? `${base}/${slug}` : base;
}

/**
 * What a public page's desktop QR code holds: its address marked `?src=qr` once, counted as "QR-Code" (ADR 0081). A page
 * with its own domain (ADR 0125: `domain`, active and with Pro, else null) holds that address instead.
 */
export function desktopQrUrl(origin: string, username: string, slug?: string, domain?: string | null): string {
  const base = domain ? `https://${domain}${slug ? `/${slug}` : ""}` : desktopQrBase(origin, username, slug);
  return `${base}?src=qr`;
}
