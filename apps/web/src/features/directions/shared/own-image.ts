/**
 * Pictures for a plain `<img>` and for a canvas on the owner's and the team's screens. The policy of these pages (lib/csp.ts)
 * allows pictures from this site and from our own Storage only, so one on another server is asked of our own image
 * optimizer, at the address next/image itself would make; a host that is not on remote-images.ts' list gets no picture.
 * No import on purpose: the dashboard's first load has no room for next/image or for the list of hosts. The widths and the
 * quality are ones next.config.ts allows (own-image.test.ts).
 */

const STORAGE_FOLDER = "/storage/v1/object/public/media/";
/** http(s), "//host" and "/\host" as browsers read it (`ABSOLUTE` in remote-images.ts). */
const onAnotherServer = (address: string): boolean => /^(?:https?:)?[/\\]{2}/i.test(address.trim());
const optimized = (address: string, width: 256 | 1920): string => `/_next/image?url=${encodeURIComponent(address.trim())}&w=${String(width)}&q=75`;

/** For an `<img>` of at most 64 px: our own files, `data:`, `blob:` and our Storage as they are, everything else through the optimizer. */
export function ownImageSrc(address: string): string {
  const project = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  const ours = project !== "" && address.startsWith(`${project}${STORAGE_FOLDER}`);
  return ours || !onAnotherServer(address) ? address : optimized(address, 256);
}

/** For a canvas: every picture on another server, our Storage included, comes from our own address, so the canvas can be saved afterwards. */
export const canvasImageSrc = (address: string): string => (onAnotherServer(address) ? optimized(address, 1920) : address);
