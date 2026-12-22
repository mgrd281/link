import type { StaticImageData } from "next/image";

/**
 * Stills of clips that stand in a row of a page's own clips (a shorts block's posters, ADR 0094) and are served from
 * /media/motion beside their clip: `<key>.jpg`, the clip's own frame 0, next to `<key>.mp4`. Each is its size only, not
 * a bundled picture: a static import carries a blurred preview (`blurDataURL`, about 100 B gzip each) into every bundle
 * that holds the sample pictures, the dashboard's first load among them (`directions/shared/media.ts`). A clip's still
 * needs none: it stands in a frame of the page's tile colour until it arrives, and the creator page draws it without a
 * placeholder (`MediaImage`). Licensed stock footage, credited in assets/examples/CREDITS.md.
 */
const still = (key: string): StaticImageData => ({ src: `/media/motion/${key}.jpg`, width: 360, height: 640 });

export const clipStills = {
  // Chili Massage's three clips over his prices (features/previews/chili.ts), from Pexels, each labelled "Symbolvideo".
  "sample:ex-clip-chili-clip-oil": still("chili-clip-oil"),
  "sample:ex-clip-chili-clip-stones": still("chili-clip-stones"),
  "sample:ex-clip-chili-clip-calm": still("chili-clip-calm"),
} satisfies Record<string, StaticImageData>;
