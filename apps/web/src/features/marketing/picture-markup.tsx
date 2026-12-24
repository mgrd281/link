import { getImageProps } from "next/dist/shared/lib/image-external-get-image-props";
import type { ImageProps } from "next/dist/shared/lib/get-img-props";
import type { Ref } from "react";
import { preload as preloadResource } from "react-dom";

import { trimSrcSet, type PictureSource } from "./picture-source";

export type PictureProps = Omit<ImageProps, "src" | "placeholder" | "blurDataURL" | "ref"> & {
  src: PictureSource | string;
  alt: string;
  ref?: Ref<HTMLImageElement> | undefined;
};

/**
 * next/image's `<img>` for the website, without a blurred preview: the attributes are next/image's
 * own (`getImageProps`, imported from its own module so its client component stays out), in the order
 * next/image writes them, with its `data-nimg` mark; the `srcset` lists only widths that can differ
 * (`trimSrcSet`); a picture marked `preload` is preloaded the way next/image does it (`ReactDOM.preload`).
 *
 * Drawn wherever it is imported: from a server component it brings no code to the browser, and its
 * attributes travel in the page's data a second time (the wall beside the sign-up, `account/auth/auth-wall.tsx`).
 * Only for pictures that load lazily: for any other `<img>` a server component draws, React puts a request into
 * the page's data, and the picture is downloaded by whoever merely fetches the page ahead of a click.
 * `picture.tsx` is the same as a client module, for the home page and the wall of the templates page.
 */
export function PictureMarkup({ alt, ref, onLoad, ...image }: PictureProps) {
  // getImageProps leaves `onLoad` out (next/image's client component calls it itself): it goes onto the `<img>` here.
  const { props } = getImageProps({ alt, ...image });
  const { loading, fetchPriority, width, height, decoding, className, style, sizes, srcSet: allWidths, src: widest, alt: _alt, ...rest } = props;
  const intrinsic = typeof image.src === "string" ? (image.fill ? undefined : Number(image.width) || undefined) : image.src.width;
  const trimmed = allWidths ? trimSrcSet(allWidths, intrinsic) : null;
  const srcSet = trimmed?.srcSet ?? allWidths;
  const src = trimmed?.src ?? widest;
  if (image.preload === true) {
    preloadResource(src, {
      as: "image",
      ...(srcSet ? { imageSrcSet: srcSet } : {}),
      ...(sizes ? { imageSizes: sizes } : {}),
      ...(fetchPriority ? { fetchPriority } : {}),
    });
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- next/image's own attributes, drawn without its client code (above)
    <img
      ref={ref}
      alt={alt}
      {...rest}
      onLoad={onLoad}
      fetchPriority={fetchPriority}
      loading={loading}
      width={width}
      height={height}
      decoding={decoding}
      data-nimg={image.fill ? "fill" : "1"}
      className={className}
      style={style}
      sizes={sizes}
      srcSet={srcSet}
      src={src}
    />
  );
}
