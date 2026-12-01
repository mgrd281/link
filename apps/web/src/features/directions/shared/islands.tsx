import type { VideoPlayback } from "@linkyo/blocks";
import { cn, Icon } from "@linkyo/ui";
import { ArrowRight, ArrowUpRight, AtSign, Info, Play, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

import { cx } from "./cx";
import { ClickToLoadIsland, NewsletterFormIsland } from "./players";

/**
 * The players and the newsletter form of a creator page, drawn where the page is rendered: on a public
 * page on the server, so their client islands (`./players.tsx`) carry no icon kit and no class merging
 * into the visitor's browser (ADR 0008). The same components render the dashboard's preview.
 */

/**
 * "Play from YouTube" before loading (audit item 23): the template's button shape, at least a control
 * high and growing with its words (a label that wraps is never cut or squeezed), touch grown to 44 px.
 * Joined here, so the island carries no class list of its own (ADR 0008).
 */
const ASK_BUTTON =
  "relative inline-flex h-auto min-h-control-md max-w-full items-center justify-center rounded-creator-button bg-creator-accent py-2 text-center text-small leading-tight font-semibold text-balance wrap-anywhere text-creator-accent-fg transition-[scale] duration-micro focus-visible:focus-ring active:scale-pressed motion-reduce:active:scale-none before:absolute before:inset-0 pointer-coarse:before:-inset-0.5";

/**
 * Click-to-load embed (brand privacy promise): nothing from YouTube/TikTok/Instagram loads until the
 * visitor taps; YouTube links play right here (privacy mode, after the tap).
 */
export function ClickToLoad({
  provider,
  title,
  poster,
  className,
  children,
  compact = false,
  marked = false,
  lead = false,
  tight = false,
  url,
  playback = "inline",
}: {
  provider: string;
  /** The video's link: YouTube links play right here (privacy mode, after the tap). */
  url?: string | undefined;
  /** Whole video here, a short preview then the platform, or the platform right away. */
  playback?: VideoPlayback | undefined;
  title: string;
  poster: ReactNode;
  className?: string;
  /** Overlay content (e.g. duration). */
  children?: ReactNode;
  compact?: boolean;
  /** The card names its company itself (the Shorts mark, or a chip such as "YouTube · 8:05"): a small card then draws no chip of its own. */
  marked?: boolean;
  /** A canvas page's highlighted first video (ADR 0093), with `compact`: the small card below layout.work, the full card from there. */
  lead?: boolean;
  /** A very small card (a canvas page's row of four, ADR 0093): from layout.work the question before loading sits tighter. */
  tight?: boolean;
}) {
  return (
    <ClickToLoadIsland
      provider={provider}
      url={url}
      playback={playback}
      title={title}
      poster={poster}
      compact={compact}
      marked={marked}
      {...(lead ? { lead } : {})}
      {...(tight ? { tight } : {})}
      classes={{
        link: cn("group/video relative isolate block w-full overflow-hidden focus-visible:focus-ring", className),
        ended: cn("relative isolate grid w-full overflow-hidden", className),
        // Before loading after "Always ask" (audit item 23): a plain panel, a hairline round it, the card's own shape.
        ask: cn("relative isolate grid w-full overflow-hidden border border-creator-line bg-creator-surface", className),
        // A small card (a short is 112 px wide at 320) keeps its padding small, so a long word still fits a line.
        askButton: cx(ASK_BUTTON, compact ? "px-2" : "px-4", lead && "@work:px-4"),
        askLink: "inline-flex min-h-touch-target max-w-full items-center gap-1 rounded-xs px-2 text-caption font-semibold text-creator-accent-text hover:text-creator-fg focus-visible:focus-ring",
        player: cn("block w-full border-0 bg-creator-surface-2", className),
        loaded: cn("grid place-items-center gap-2 bg-creator-surface-2 p-6 text-center text-small text-creator-fg-muted focus-visible:focus-ring", className),
        button: cn("group/video relative isolate block w-full overflow-hidden text-start focus-visible:focus-ring", className),
      }}
      icons={{
        play: <Icon icon={Play} size={compact ? "sm" : "md"} solid className={lead ? "translate-x-0.5 @work:size-icon-md" : "translate-x-0.5"} />,
        external: <Icon icon={ArrowUpRight} size="sm" />,
        shield: <Icon icon={ShieldCheck} size="lg" className="text-creator-accent-text" />,
      }}
    >
      {children}
    </ClickToLoadIsland>
  );
}

/**
 * Newsletter sign-up: one field, one button in the creator's accent, a promise underneath. It never
 * sends anything (there is no newsletter service yet, see `./players.tsx`).
 */
export function NewsletterForm() {
  return (
    <NewsletterFormIsland
      classes={{
        example: "flex items-start gap-3 rounded-creator-button border border-creator-line bg-creator-bg p-4",
        exampleIcon: "grid size-control-md shrink-0 place-items-center rounded-full border border-creator-line-strong text-creator-fg",
        row: "grid grid-cols-1 gap-2 @prose:grid-cols-[minmax(0,1fr)_auto]",
        field:
          "flex h-control-lg min-w-0 items-center gap-3 rounded-creator-button border border-creator-line-strong bg-creator-bg px-4 transition-colors duration-micro focus-within:border-creator-accent-text focus-within:focus-field focus-within:outline-creator-accent-text",
        input: "h-full w-full min-w-0 bg-transparent text-start text-body text-creator-fg outline-none placeholder:text-creator-fg-muted rtl:text-end",
        submit:
          "inline-flex h-control-lg w-full items-center justify-center gap-2 rounded-creator-button bg-creator-accent px-6 text-body font-semibold text-creator-accent-fg transition-[scale,opacity] duration-micro focus-visible:focus-ring active:scale-pressed @prose:w-auto",
      }}
      icons={{
        info: <Icon icon={Info} size="md" />,
        email: <Icon icon={AtSign} size="md" className="shrink-0 text-creator-fg-muted" />,
        submit: <Icon icon={ArrowRight} size="md" />,
        promise: <Icon icon={ShieldCheck} size="sm" className="shrink-0" />,
      }}
    />
  );
}
