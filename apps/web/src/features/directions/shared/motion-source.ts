const SAMPLE_PREFIX = "sample:motion-";

/** A sample clip's key: the name of a file in /media/motion, so lowercase letters, digits and dashes only. */
const SAMPLE_KEY = /^[a-z0-9-]+$/;

/**
 * Where a moving picture lives: our sample clips by key ("sample:motion-<key>" plays /media/motion/<key>.mp4), or the
 * creator's own https link (ADR 0024: the editor's preview shows it; public pages keep only our clips). A key that is
 * not a plain file name ("sample:motion-../../x") is no clip at all, so no address outside /media/motion is ever made.
 */
export function resolveMotion(src: string): string | null {
  if (src.startsWith(SAMPLE_PREFIX)) {
    const key = src.slice(SAMPLE_PREFIX.length);
    return SAMPLE_KEY.test(key) ? `/media/motion/${key}.mp4` : null;
  }
  return src.startsWith("https://") ? src : null;
}

/** The sample clips over 250,000 B: each has a smaller file for phones beside it (`<key>-phone.mp4`, scripts/clips-phone.sh). */
export const PHONE_CLIPS: ReadonlySet<string> = new Set([
  "barcode-scannen",
  "buchan-fleece",
  "buchan-puffer",
  "buchan-rain",
  "clara",
  "lagerarbeit",
  "lina",
  "mara",
  "palette-packen",
  "timo",
  "ware-scannen",
]);

/** The address of a clip's smaller file for phones, or nothing: a clip without one, and a creator's own link, play as they are. */
export function phoneMotion(src: string): string | undefined {
  const key = src.startsWith(SAMPLE_PREFIX) ? src.slice(SAMPLE_PREFIX.length) : "";
  return PHONE_CLIPS.has(key) ? `/media/motion/${key}-phone.mp4` : undefined;
}
