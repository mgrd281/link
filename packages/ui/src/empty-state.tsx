import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Icon } from "./icon";
import { cn } from "./lib/cn";

export interface EmptyStateProps {
  /** One glyph from the registry for what is missing (`icons.booking`, `icons.link`). */
  icon?: LucideIcon | undefined;
  /** What is not there yet, calmly ("Noch keine Buchungen"). */
  title: string;
  /** What to do about it, or when it will change. */
  description?: ReactNode;
  /** The one next step (a primary `Button`), or a link to it. */
  action?: ReactNode;
  /** The title's heading level where it starts a part of the page (h2–h4); a plain paragraph otherwise. */
  headingLevel?: 2 | 3 | 4 | undefined;
  /** A dashed frame around it, where it stands in for a list or a section (the editor's "Deine Seite wartet"). */
  framed?: boolean | undefined;
  /** "lg": a screen's first step (the editor's empty page): the glyph in a larger, chosen tile, the title a step up. */
  size?: "md" | "lg" | undefined;
  /** "creator": on a creator's page, in the creator's roles (ADR 0127). */
  tone?: "default" | "creator" | undefined;
  className?: string | undefined;
}

/**
 * "Nothing here yet", said honestly: a glyph in a round tile, the title, what to do, and at most one action. Centred
 * in its column; framed with a dashed line where it stands in for a list. It takes all its words as props and never
 * moves (no animation).
 */
export function EmptyState({ icon, title, description, action, headingLevel, framed = false, size = "md", tone = "default", className }: EmptyStateProps) {
  const creator = tone === "creator";
  const large = size === "lg";
  const Title = headingLevel ? (`h${String(headingLevel)}` as "h2" | "h3" | "h4") : "p";
  return (
    <div
      className={cn(
        "grid justify-items-center text-center",
        large ? "gap-4" : "gap-3",
        framed && "border border-dashed p-8",
        framed && (creator ? "rounded-creator-card border-creator-line-strong" : "rounded-panel border-line-strong"),
        className,
      )}
    >
      {icon ? (
        <span
          className={cn(
            "grid place-items-center rounded-full",
            large ? "size-control-xl" : "size-avatar-md",
            creator ? "bg-creator-surface-2 text-creator-fg-muted" : large ? "bg-selected text-selected-fg" : "bg-canvas-muted text-fg-secondary",
          )}
        >
          <Icon icon={icon} size={large ? "lg" : "md"} />
        </span>
      ) : null}
      <div className="grid max-w-prose gap-1">
        <Title className={cn(large ? "text-title" : "text-body font-semibold", creator ? "text-creator-fg" : "text-fg")}>{title}</Title>
        {description ? <div className={cn("text-small", large && "justify-self-center max-w-prose", creator ? "text-creator-fg-muted" : "text-fg-secondary")}>{description}</div> : null}
      </div>
      {action ? <div className={large ? undefined : "mt-1"}>{action}</div> : null}
    </div>
  );
}
