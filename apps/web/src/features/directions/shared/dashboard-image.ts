import type { StaticImageData } from "next/image";

import { isProxiedImage } from "./remote-images";

/**
 * next/image props for a picture in the dashboard: a platform's picture (a cover, a video thumbnail) goes through our
 * image optimizer as on creator pages, so the creator's browser never asks the platform; any other remote address (the
 * creator's own Storage) is shown as it is, without a referrer. Sample pictures and `data:` previews need nothing.
 */
export function remoteImageProps(resolved: StaticImageData | string) {
  if (typeof resolved !== "string" || !/^https?:/.test(resolved) || isProxiedImage(resolved)) return {};
  return { unoptimized: true, referrerPolicy: "no-referrer" as const };
}
