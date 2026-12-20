import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Icon } from "./icon";
import { icons } from "./icons";
import { cn } from "./lib/cn";

export type BannerStatus = "info" | "success" | "warning" | "danger";

export interface BannerProps {
  /** What kind of news it is; its glyph and fill follow. The title says it in words, so it never rests on colour. */
  status?: BannerStatus | undefined;
  title: string;
  /** One or two sentences: what it means and what to do. */
  children?: ReactNode;
  /** One action at the end (a `Button` size sm), e.g. "Nächster freier Tag". */
  action?: ReactNode;
  /** Another glyph than the status's own. */
  icon?: LucideIcon | undefined;
  /**
   * How it is announced when it appears: "polite" (`role="status"`, the default), "assertive" (`role="alert"`, for an
   * error that stops the task) or "off" (a note that is there from the start and needs no announcement).
   */
  announce?: "polite" | "assertive" | "off" | undefined;
  /** "creator": on a creator's page, in the creator's roles (ADR 0127): the status shows by glyph and words only. */
  tone?: "default" | "creator" | undefined;
  className?: string | undefined;
}

const GLYPH: Record<BannerStatus, LucideIcon> = { info: icons.info, success: icons.success, warning: icons.warning, danger: icons.error };

const FILL: Record<BannerStatus, string> = {
  info: "border-line bg-canvas-muted",
  success: "border-transparent bg-success-subtle",
  warning: "border-transparent bg-warning-subtle",
  danger: "border-transparent bg-danger-subtle",
};

const STRONG: Record<BannerStatus, string> = {
  info: "text-fg",
  success: "text-success-strong",
  warning: "text-warning-strong",
  danger: "text-danger-strong",
};

/**
 * A banner: news about the screen or the task, in a band across the content ("Diese Woche ist nichts mehr frei"). A
 * glyph and a title in the status's strong colour, the explanation in the body colour, and at most one action. Flat:
 * a fill step (and, for news without a status colour, a hairline frame). It takes all its words as props.
 * `tone="creator"` draws it on a creator's surface in the creator's roles; a creator theme has no danger or warning
 * colour that is sure to read there, so the glyph and the title carry the status.
 */
export function Banner({ status = "info", title, children, action, icon, announce = "polite", tone = "default", className }: BannerProps) {
  const creator = tone === "creator";
  const role = announce === "assertive" ? "alert" : announce === "polite" ? "status" : undefined;
  return (
    <div
      role={role}
      data-status={status}
      className={cn(
        "flex flex-wrap items-start gap-x-3 gap-y-2 border px-4 py-3 text-small",
        creator ? "rounded-creator-card border-creator-line-strong bg-creator-surface text-creator-fg" : cn("rounded-card text-fg", FILL[status]),
        className,
      )}
    >
      <Icon icon={icon ?? GLYPH[status]} size="sm" className={cn("mt-0.5 shrink-0", creator ? "text-creator-fg" : STRONG[status])} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className={cn("font-semibold", creator ? "text-creator-fg" : STRONG[status])}>{title}</p>
        {children ? <div className={creator ? "text-creator-fg-muted" : "text-fg-secondary"}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0 self-center">{action}</div> : null}
    </div>
  );
}
