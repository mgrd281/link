import { hasImage } from "@linkyo/blocks/rules";
import { cn, Icon } from "@linkyo/ui";
import { Image as ImageIcon } from "lucide-react";

import { initials } from "@/features/share/story-card";

import type { CreatorFooterLinks } from "./footer-links";
import { resolveMedia } from "./media";
import { PlainImage } from "./plain-image";
import { LinkGlyph, mediaSizes, PlatformGlyph, platformName } from "./platforms";
import { isForeignImage } from "./remote-images";

export { LinkGlyph, mediaSizes, PlatformGlyph, platformName };
export type { CreatorFooterLinks };
// The page's footer lives in ./creator-footer.tsx: a server part that Laufbahn's client parts, which read this
// module, must not carry along (ADR 0008).

/**
 * A picture for sample assets (resolved here, on the server for a public page, so no picture records
 * reach the visitor's browser) and remote URLs, through our image optimizer. Always fills its box (no
 * CLS). next/image's attributes without its client code (`PlainImage`, ADR 0008); a bundled picture
 * keeps next/image's blur placeholder while it loads, and `Unblur` takes it away once it has. A sample
 * picture known by its size alone (a clip's still beside its clip, examples/clip-stills.ts) has no blur
 * to show: its frame's own fill stands in for it.
 */
export function MediaImage({
  src,
  alt,
  sizes,
  className,
  priority = false,
  focal,
  id,
}: {
  src: string;
  alt: string;
  sizes: string;
  className?: string | undefined;
  priority?: boolean;
  /** Where the subject is (0-1, 0-1): cropping keeps it in view. Centered when not given. */
  focal?: readonly [number, number] | undefined;
  /** The picture's id, for a control it describes (an own clip's button, `aria-describedby`). */
  id?: string | undefined;
}) {
  // No picture yet (new creators, links pasted before metadata arrives), or one on someone else's
  // server that our optimizer does not re-serve: a calm tile, never a broken image and never a
  // request from the visitor's browser to a third party (creator pages load nothing from elsewhere).
  if (!hasImage({ src }) || isForeignImage(src)) {
    return (
      <span
        id={id}
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        className={cn(
          "bg-creator-surface-2 text-creator-fg-muted absolute inset-0 grid place-items-center",
          className,
        )}
      >
        <Icon icon={ImageIcon} size="lg" />
      </span>
    );
  }
  const resolved = resolveMedia(src);
  return (
    <PlainImage
      id={id}
      src={resolved}
      alt={alt}
      fill
      sizes={sizes}
      preload={priority}
      fetchPriority={priority ? "high" : "auto"}
      loading={priority ? "eager" : "lazy"}
      placeholder={typeof resolved === "string" || resolved.blurDataURL === undefined ? "empty" : "blur"}
      // Platform pictures (thumbnails, covers) and Storage uploads go through our optimizer, so
      // visitors never contact the platform; foreign addresses never get here (above).
      referrerPolicy="no-referrer"
      {...(focal ? { style: { objectPosition: `${focal[0] * 100}% ${focal[1] * 100}%` } } : {})}
      className={cn("object-cover", className)}
    />
  );
}

// Up to two initials, one for an Arabic name, for creators without a photo. Defined with the story
// picture, free of React and next/image, so the link preview cards drawn on the server share the rule.
export { initials };

/** A creator's initials on their accent color. Fills its (relative, sized) box. */
export function Monogram({ name, className }: { name: string; className?: string | undefined }) {
  return (
    <span
      aria-hidden
      className={cn(
        "bg-creator-accent font-creator-display text-creator-accent-fg absolute inset-0 grid place-items-center",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function useCreatorFormat(locale: string) {
  return {
    date: (iso: string, options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, { timeZone: "Europe/Berlin", ...options }).format(
        new Date(`${iso}T20:00:00Z`),
      ),
    compact: (n: number) =>
      new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n),
    number: (n: number) => new Intl.NumberFormat(locale).format(n),
    price: (n: number, currency: string) =>
      new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 0 }).format(n),
    duration: (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
  };
}
