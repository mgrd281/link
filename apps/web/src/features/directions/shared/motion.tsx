import { cn, Icon } from "@linkyo/ui";
import { Pause, Play } from "lucide-react";
import type { ReactNode } from "react";

import { HeroMotionIsland } from "./motion-island";
import { resolveMotion } from "./motion-source";

export { resolveMotion };

/** The play/pause button over the clip: glass, in the corner. */
const BUTTON = "absolute end-3 top-3 grid place-items-center rounded-full border border-creator-line bg-creator-glass text-creator-fg backdrop-blur-glass";

/** The clip over its still: it fills the still's frame and fades in on its first frame. */
const VIDEO = "absolute inset-0 size-full object-cover transition-opacity duration-slow ease-standard";

const icons = (size: "sm" | "md") => ({ pause: <Icon icon={Pause} size={size} solid />, play: <Icon icon={Play} size={size} solid className="translate-x-px" /> });

/**
 * A moving picture over the hero photo: a short silent clip that loops, with a button that pauses and
 * plays it (`./motion-island.tsx`). Its icons and classes are drawn here, on the server for a public
 * page, so the visitor's browser loads no icon kit and no class merging for it (ADR 0008).
 * `tone="ink"`: the clip stands in an ink band (Laufbahn's head), so its button takes the band's white
 * focus ring (the accent ring is under 3 : 1 on ink) and the hero's 48 px target.
 * `tone="dark"`: the clip is dark (a creator's own clip whose first frame measures dark, `poster.tone`), so its
 * button keeps its 32 px disc and takes the white ring, where the page's accent ring can fall under 3 : 1 on the
 * clip beside it (WCAG 1.4.11), as an image block's dark moving picture does (`BlockMotion`).
 */
export function HeroMotion({ src, className, tone = "page" }: { src: string; className?: string | undefined; tone?: "page" | "ink" | "dark" }) {
  const url = resolveMotion(src);
  if (!url) return null;
  const ink = tone === "ink";
  return (
    <HeroMotionIsland
      url={url}
      classes={{
        playing: cn(VIDEO, "opacity-100", className),
        paused: cn(VIDEO, "opacity-0", className),
        button: cn(BUTTON, ink ? "size-control-lg" : "size-control-sm", tone === "page" ? "focus-visible:focus-ring" : "focus-visible:focus-ring-inverse"),
      }}
      icons={icons(ink ? "md" : "sm")}
    />
  );
}

/**
 * An image block's moving picture (ADR 0024): the hero's clip and button over the block's picture, which is the clip's
 * first frame and carries the description. The clip is cropped where the picture is (`focal`), so nothing jumps as it
 * fades in on a frame of another shape (Mosaic's square tiles), and the button keeps the hero's 32 px disc with a 44 px
 * hit area on touch (the extension starts inside its border).
 *
 * Without `link` it returns the clip and the button, for the picture's own frame (`relative overflow-hidden`), and
 * nothing for a clip Linkyo does not serve. With `link` (a picture with an address) it returns the whole picture: the
 * link with the still and the clip inside it, then the button, a control of its own after the link (no button inside a
 * link: its own Tab stop and focus ring). The clip lets every tap through to the link. The element around it must be
 * `relative`, the frame of the button's corner.
 *
 * `tone="dark"` (the picture's measured tone, `image.tone`): the button's focus ring stands on the dark picture, where
 * the page's accent ring can fall under 3 : 1 (WCAG 1.4.11), so it takes the white ring, as on Laufbahn's ink band.
 */
export function BlockMotion({
  src,
  focal,
  link,
  tone,
}: {
  src: string;
  focal?: readonly [number, number] | undefined;
  link?: { href: string; className: string; frame: string; children: ReactNode } | undefined;
  tone?: "light" | "dark" | undefined;
}) {
  const url = resolveMotion(src);
  if (!url) {
    return link ? (
      <a href={link.href} className={link.className}>
        <span className={link.frame}>{link.children}</span>
      </a>
    ) : null;
  }
  // Over a link the clip lets every tap through to it; for reduced motion it appears without a fade once played.
  const own = cn("motion-reduce:transition-none", link && "pointer-events-none");
  return (
    <HeroMotionIsland
      url={url}
      classes={{
        playing: cn(VIDEO, "opacity-100", own),
        paused: cn(VIDEO, "opacity-0", own),
        button: cn(
          BUTTON,
          "size-control-sm before:absolute before:inset-0",
          tone === "dark" ? "focus-visible:focus-ring-inverse" : "focus-visible:focus-ring",
          "pointer-coarse:before:-inset-2",
        ),
      }}
      icons={icons("sm")}
      position={focal ? `${String(focal[0] * 100)}% ${String(focal[1] * 100)}%` : undefined}
      link={link}
    />
  );
}
