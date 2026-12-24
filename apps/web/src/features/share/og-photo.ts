import { isProxiedImage, PROXIED_IMAGE_HOSTS } from "@/features/directions/shared/remote-images";

import { drawablePicture, isDrawableHeader, isPassing, MAX_PHOTO_BYTES } from "./og-picture";

/**
 * Platform hosts a card may take a photo from: the ones our image optimizer already re-serves, and
 * YouTube's channel pictures (prepared pages use them as the avatar). Exact hosts, https only.
 */
const PHOTO_HOSTS = new Set<string>([...PROXIED_IMAGE_HOSTS, "yt3.googleusercontent.com"]);

/** No photo yet: its server did not answer, or says it is busy. */
export const LATE = Symbol("late");

/** An address on the list, or null. */
function allowed(src: string): URL | null {
  if (!URL.canParse(src)) return null;
  const url = new URL(src);
  return isProxiedImage(src) || (url.protocol === "https:" && PHOTO_HOSTS.has(url.hostname)) ? url : null;
}

/**
 * A creator's photo on a platform or in our own Storage, fetched once when the card is drawn and
 * embedded, so whoever opens the card never contacts the platform. Only allowlisted hosts (and our
 * public media bucket), no redirects (they could lead off the list), JPEG or PNG up to 1.5 MB, five
 * seconds at most.
 *
 * Null: there is no photo to draw, today or tomorrow (not on the list, gone, a WebP upload, see
 * og-picture.ts), and the card shows the initials. `LATE`: the photo is there again in a moment, so
 * a card that is kept must not be drawn without it.
 */
export async function cardPhoto(src: string): Promise<string | null | typeof LATE> {
  const url = allowed(src);
  if (!url) return null;
  try {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000), headers: { accept: "image/jpeg,image/png" } });
    const type = response.headers.get("content-type");
    const length = Number(response.headers.get("content-length") ?? 0);
    if (!response.ok || !isDrawableHeader(type) || length > MAX_PHOTO_BYTES) {
      await response.body?.cancel();
      return isPassing(response.status) ? LATE : null;
    }
    return drawablePicture(type, new Uint8Array(await response.arrayBuffer()));
  } catch {
    return LATE;
  }
}
