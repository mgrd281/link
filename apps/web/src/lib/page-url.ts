/**
 * Where creator pages live: `linkyo.app/<username>` unless NEXT_PUBLIC_CREATOR_DOMAIN says otherwise
 * (a preview deployment, or `localhost:3100` in tests). Every page address in the app comes from here.
 */
const configured = process.env.NEXT_PUBLIC_CREATOR_DOMAIN?.trim() ?? "";
export const CREATOR_DOMAIN: string = configured === "" ? "linkyo.app" : configured;

/**
 * The creator domain was set on purpose (NEXT_PUBLIC_CREATOR_DOMAIN, which Next inlines at build): pages answer
 * there. Until it is, `linkyo.app` is only the name pages will have, and it may not answer yet.
 */
export const creatorDomainConfigured: boolean = configured !== "";

/** The origin creator pages are served from: plain http only for a local address. */
export const creatorOrigin = (): string => `${/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(CREATOR_DOMAIN) ? "http" : "https"}://${CREATOR_DOMAIN}`;

/** Shown to people: "linkyo.app/mila". */
export const pageAddress = (username: string): string => `${CREATOR_DOMAIN}/${username}`;

/** For links, QR codes and sharing: "https://linkyo.app/mila". */
export const pageUrl = (username: string): string => `${creatorOrigin()}/${username}`;

/**
 * What a page's QR code holds: the address marked `?src=qr`, so a scan is counted as "QR-Code" by the
 * page's statistics (ADR 0081). People read the plain address beside the code (`pageAddress`).
 */
export const qrPageUrl = (username: string): string => `${pageUrl(username)}?src=qr`;

/** A project's own address, for canonical links and sharing: "https://linkyo.app/mila/hafenlicht". */
export const projectUrl = (username: string, slug: string): string => `${pageUrl(username)}/${slug}`;

/**
 * A creator's media kit, for links, QR codes and sharing: "https://linkyo.app/mila/media-kit" (ADR 0095). The
 * segment is `MEDIA_KIT_SEGMENT` (@linkyo/blocks/rules), written out: this file ships in the site's own pages,
 * which need none of the rules (page-url.test.ts keeps the two the same).
 */
export const kitUrl = (username: string): string => `${pageUrl(username)}/media-kit`;

/** A creator's media kit, shown to people and printed on its PDF: "linkyo.app/mila/media-kit". */
export const kitAddress = (username: string): string => `${pageAddress(username)}/media-kit`;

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

/** What a public page's desktop QR code holds: its address marked `?src=qr` once, counted as "QR-Code" (ADR 0081). */
export function desktopQrUrl(origin: string, username: string, slug?: string): string {
  return `${desktopQrBase(origin, username, slug)}?src=qr`;
}
