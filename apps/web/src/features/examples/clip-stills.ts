import type { StaticImageData } from "next/image";

/**
 * Stills of clips that stand in a row of a page's own clips (a shorts block's posters, ADR 0094) and are served from
 * /media/motion beside their clip: `<key>.<hash>.jpg`, the clip's own frame 0, next to `<key>.mp4`. Each is its size
 * only, not a bundled picture: a static import carries a blurred preview (`blurDataURL`, about 100 B gzip each) into
 * every bundle that holds the sample pictures, the dashboard's first load among them (`directions/shared/media.ts`). A
 * clip's still needs none: it stands in a frame of the page's tile colour until it arrives, and the creator page draws
 * it without a placeholder (`MediaImage`). Licensed stock footage, credited in assets/examples/CREDITS.md.
 *
 * `<hash>` is the first 8 hex digits of the file's SHA-256 (clip-stills.test.ts checks it), so a new still gets a new
 * address and an old one is never served in its place: `next.config.ts` serves such a name for a year, and the image
 * optimizer takes that over (the media skill's clips_chili.sh prints each still's hash and its entry here).
 *
 * Each address is written out whole, not built by a helper from its key and hash: this registry is in the first load of
 * every dashboard route, Home's among them, and written out it is 44 B (gzip) lighter there (ADR 0110 §24).
 */
const stills = {
  // Chili Massage's three clips over his prices (features/previews/chili.ts), from Pexels, each labelled "Symbolvideo".
  "sample:ex-clip-chili-clip-oil": { src: "/media/motion/chili-clip-oil.41350cca.jpg", width: 360, height: 640 },
  "sample:ex-clip-chili-clip-stones": { src: "/media/motion/chili-clip-stones.d1a91399.jpg", width: 360, height: 640 },
  "sample:ex-clip-chili-clip-calm": { src: "/media/motion/chili-clip-calm.a70d54e6.jpg", width: 360, height: 640 },
} satisfies Record<`sample:ex-clip-${string}`, StaticImageData>;

export const clipStills: Record<keyof typeof stills, StaticImageData> = stills;
