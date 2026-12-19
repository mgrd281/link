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
