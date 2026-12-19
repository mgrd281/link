import type { BlockOf } from "@linkyo/blocks";

type Picture = BlockOf<"image">["image"];
type Short = BlockOf<"shorts">["items"][number];

/**
 * A clip and the picture it plays over (ADR 0024: an image block's moving picture; ADR 0094: a short's own clip): the
 * picture is the clip's first frame, the still visitors see before it plays and in its place (reduced motion, data
 * saver). Its description may change and the clip stays; another file, or none, drops the clip, whose first frame would
 * no longer be that still. The link and the words around it never touch the clip. One rule for both, so they never
 * differ; the editor has no field for a clip (Linkyo places them), so a dropped clip comes back only with an undo.
 */
function withStill<T extends { motion?: { src: string } | undefined }>(next: T, before: Picture, after: Picture): T {
  if (before.src === after.src || !("motion" in next)) return next;
  const { motion: _dropped, ...still } = next;
  return still as T;
}

/** An image block with the picture the form gives it (a new file, none, or new words). */
export const imageWithPicture = (block: BlockOf<"image">, image: Picture): BlockOf<"image"> => withStill({ ...block, image }, block.image, image);

/** A short with the cover the form gives it (a new file or none). */
export const shortWithPoster = (item: Short, poster: Picture): Short => withStill({ ...item, poster }, item.poster, poster);
