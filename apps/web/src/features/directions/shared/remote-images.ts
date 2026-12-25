import type { StaticImageData } from "next/image";

import { onAnotherServer } from "./foreign-address";

/**
 * Pictures that come from a creator's platforms (video thumbnails, release covers, app icons). They are served
 * through our own image optimizer, so a visitor's browser only ever talks to Linkyo: no request to
 * YouTube or Spotify before consent, and no referrer telling them which page shows the picture.
 * Exact hosts only (next.config.ts builds `images.remotePatterns` from this list).
 */
export const PROXIED_IMAGE_HOSTS = [
  "i.ytimg.com",
  // Channel avatars (a creator's YouTube profile picture).
  "yt3.googleusercontent.com",
  "i.scdn.co",
  "image-cdn-ak.spotifycdn.com",
  "image-cdn-fa.spotifycdn.com",
  "mosaic.scdn.co",
  "i.vimeocdn.com",
  "i1.sndcdn.com",
  // Release covers from Deezer's public API (the smart music link, ADR 0123).
  "cdn-images.dzcdn.net",
  "e-cdns-images.dzcdn.net",
  // App icons and release covers from Apple's lookup.
  "is1-ssl.mzstatic.com",
  "is2-ssl.mzstatic.com",
  "is3-ssl.mzstatic.com",
  "is4-ssl.mzstatic.com",
  "is5-ssl.mzstatic.com",
] as const;

/**
 * Folders on a shared host whose pictures our optimizer re-serves, one per creator who asked for it:
 * cdn.shopify.com holds every Shopify shop's files, so only a named shop's folder is accepted, never
 * the whole host. next.config.ts adds each as a remote pattern (`pathname` + "**").
 * - Elijah Buchan's brand BUCHAN (buchan.store): product and campaign photos on his prepared page.
 */
export const PROXIED_IMAGE_FOLDERS = [{ hostname: "cdn.shopify.com", pathname: "/s/files/1/0625/3235/4307/files/" }] as const;

/** Where public page pictures live in Supabase Storage (the `media` bucket). */
export const STORAGE_MEDIA_PATH = "/storage/v1/object/public/media/";

const LOOPBACK = new Set(["127.0.0.1", "localhost"]);

/**
 * A picture a creator uploaded to our own Storage (the public `media` bucket of this deployment's
 * Supabase project). It goes through our optimizer too, so visitors never contact the Storage host.
 * https only, except the local stack (http on a loopback address) outside Vercel.
 */
export function isStorageImage(src: string, env: { supabaseUrl?: string | undefined; vercel?: string | undefined } = {}): boolean {
  const base = env.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!base || !src.startsWith(`${base.replace(/\/$/, "")}${STORAGE_MEDIA_PATH}`)) return false;
  try {
    const url = new URL(src);
    if (url.protocol === "https:") return true;
    const vercel = "vercel" in env ? env.vercel : process.env.VERCEL;
    return url.protocol === "http:" && LOOPBACK.has(url.hostname) && !vercel;
  } catch {
    return false;
  }
}

/**
 * A picture that would make the visitor's browser talk to someone else's server: an address on
 * another host that our optimizer does not re-serve (not on the list above, not our own Storage).
 * Creator pages never load it (`MediaImage` shows a calm tile instead). Our own files, sample
 * assets, `data:` and `blob:` pictures are not foreign.
 */
export function isForeignImage(src: string): boolean {
  const address = src.trim();
  return onAnotherServer(address) && !isProxiedImage(address);
}

/**
 * An SVG address: by its path, or by next/image's own test, which reads everything before the first "?", so also what
 * stands behind a "#". Our optimizer does not re-serve SVG (`dangerouslyAllowSVG` stays off), and next/image hands such an
 * address to the browser as it is, so it would load from the other host: never treat it as ours.
 */
function isSvgAddress(src: string): boolean {
  if (src.split("?", 1)[0]?.endsWith(".svg")) return true;
  try {
    return new URL(src).pathname.toLowerCase().endsWith(".svg");
  } catch {
    return false;
  }
}

/**
 * A picture our optimizer re-serves: our own Storage, an exact platform host, or a file in one of the
 * named folders (the address as the URL parser reads it, so "../" cannot climb out), and never an SVG.
 */
export function isProxiedImage(src: string): boolean {
  if (isSvgAddress(src.trim())) return false;
  if (isStorageImage(src)) return true;
  if (!src.startsWith("https://")) return false;
  try {
    const { hostname, pathname } = new URL(src);
    if ((PROXIED_IMAGE_HOSTS as readonly string[]).includes(hostname)) return true;
    return PROXIED_IMAGE_FOLDERS.some((folder) => folder.hostname === hostname && pathname.startsWith(folder.pathname));
  } catch {
    return false;
  }
}

/** next/image props for a picture in the dashboard: a platform's goes through our optimizer, as on the creator page; Storage and any other address as it is, without a referrer. */
export function remoteImageProps(resolved: StaticImageData | string) {
  if (typeof resolved !== "string" || !onAnotherServer(resolved)) return {};
  return isProxiedImage(resolved) && !isStorageImage(resolved) ? {} : { unoptimized: true, referrerPolicy: "no-referrer" as const };
}
