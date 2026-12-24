import { tokens } from "@linkyo/tokens";
import { cn, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { HeroMotionIsland } from "./motion-island";
import { phoneMotion, resolveMotion } from "./motion-source";

export { resolveMotion };

/** The play/pause button's disc: glass, round, a hairline border. */
const DISC = "grid place-items-center rounded-full border border-creator-line bg-creator-glass text-creator-fg backdrop-blur-glass";

/** The play/pause button over the clip: the disc in the top end corner. */
const BUTTON = `absolute end-3 top-3 ${DISC}`;

/** The clip over its still: it fills the still's frame and fades in on its first frame. */
const VIDEO = "absolute inset-0 size-full object-cover transition-opacity duration-slow ease-standard";

/** The moving picture's button names, drawn here so the island carries no translations. */
function useMotionNames(): { play: string; pause: string } {
  const t = useTranslations("creator");
  return { play: t("motionPlay"), pause: t("motionPause") };
}

const glyphsFor = (size: "sm" | "md") => ({ pause: <Icon icon={icons.pause} size={size} solid />, play: <Icon icon={icons.play} size={size} solid className="translate-x-px" /> });

/** A phone's window, upright (narrow) or held sideways (short): there a clip plays its smaller file, where it has one. */
const PHONE = `(width < ${String(tokens.breakpoint.md / 16)}rem), (height <= ${String(tokens.viewport.short / 16)}rem)`;

/** The island's `phone` and `media`, only for a clip that has a smaller file: every other clip's markup stays as it is. */
const phoneFile = (src: string): { phone?: string; media?: string } => {
  const phone = phoneMotion(src);
  return phone ? { phone, media: PHONE } : {};
};

/**
 * A moving picture over the hero photo: a short silent clip that loops, with a button that pauses and
 * plays it (`./motion-island.tsx`). Its icons and classes are drawn here, on the server for a public
 * page, so the visitor's browser loads no icon kit and no class merging for it (ADR 0008).
 * `tone="ink"`: the clip stands in an ink band (Laufbahn's head), so its button takes the band's white
 * focus ring (the accent ring is under 3 : 1 on ink) and the hero's 48 px target.
 */
export function HeroMotion({ src, className, tone = "page" }: { src: string; className?: string | undefined; tone?: "page" | "ink" }) {
  const names = useMotionNames();
  const url = resolveMotion(src);
  if (!url) return null;
  const ink = tone === "ink";
  return (
    <HeroMotionIsland
      url={url}
      {...phoneFile(src)}
      classes={{
        playing: cn(VIDEO, "opacity-100", className),
        paused: cn(VIDEO, "opacity-0", className),
        button: cn(BUTTON, ink ? "size-control-lg" : "size-control-sm", ink ? "focus-visible:focus-ring-inverse" : "focus-visible:focus-ring"),
      }}
      icons={glyphsFor(ink ? "md" : "sm")}
      names={names}
    />
  );
}

/**
 * A creator's own clip in a row of clips (a shorts item with `motion`, ADR 0094): the hero's clip over the clip's
 * still, which carries the description, with its own play/pause button.
 *
 * - The button stands in the bottom end corner, right above the clip's link, so a clip's two Tab stops stand together:
 *   on a canvas a clip is taller than many laptop windows, and a button at its top sent the page up and down by a
 *   clip's height at every stop.
 * - Its ring has two tones (`focus-ring-duo`: white outside, ink inside, each 2 px): a clip's colours change under its
 *   button as it plays, and a ring of one colour fell under 3 : 1 wherever the clip turned that colour (white on a
 *   candle's flame). Of white and ink one always stands out from what lies beside it (WCAG 1.4.11, technique C40).
 * - The 32 px disc takes a finger at 46 px (the extension starts inside its border and stays inside the clip, the
 *   button standing 12 px in from its corner), as an image block's moving picture does.
 * - `names` name it for its clip (its place in the row, `creator.clipPlay` and `clipPause`), so the buttons of a row
 *   differ in a list of buttons and to voice control, and `describedBy` points at the clip's still, whose description
 *   says what it shows.
 */
export function ClipMotion({ src, names, describedBy }: { src: string; names: { play: string; pause: string }; describedBy: string }) {
  const url = resolveMotion(src);
  if (!url) return null;
  return (
    <HeroMotionIsland
      url={url}
      {...phoneFile(src)}
      classes={{
        playing: cn(VIDEO, "opacity-100"),
        paused: cn(VIDEO, "opacity-0"),
        button: cn("absolute end-3 bottom-3 size-control-sm before:absolute before:inset-0 pointer-coarse:before:-inset-2", DISC, "focus-visible:focus-ring-duo"),
      }}
      icons={glyphsFor("sm")}
      names={names}
      describedBy={describedBy}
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
 * Its focus ring has two tones (`focus-ring-duo`), as a clip's in a row of clips: one colour fell under 3 : 1 where
 * the picture turned that colour (the page's accent ring on a dark picture, a light ring on a pale sky), and of white
 * and ink one always stands out from what lies beside it (WCAG 1.4.11, technique C40).
 */
export function BlockMotion({
  src,
  focal,
  link,
}: {
  src: string;
  focal?: readonly [number, number] | undefined;
  link?: { href: string; className: string; frame: string; children: ReactNode } | undefined;
}) {
  const names = useMotionNames();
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
      {...phoneFile(src)}
      classes={{
        playing: cn(VIDEO, "opacity-100", own),
        paused: cn(VIDEO, "opacity-0", own),
        button: cn(BUTTON, "size-control-sm before:absolute before:inset-0 focus-visible:focus-ring-duo pointer-coarse:before:-inset-2"),
      }}
      icons={glyphsFor("sm")}
      position={focal ? `${String(focal[0] * 100)}% ${String(focal[1] * 100)}%` : undefined}
      link={link}
      names={names}
    />
  );
}
