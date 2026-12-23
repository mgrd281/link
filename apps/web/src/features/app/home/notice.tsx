"use client";

import { cn, Icon, IconButton, icons, Spinner } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { useId, type ReactNode, type Ref } from "react";

import { Link } from "@/i18n/navigation";

import { handOffFocus } from "../publishing/publishing-context";
import { Tile } from "../tile";
import type { HomeNotice } from "./notice-order";

export interface NoticeProps {
  kind: HomeNotice;
  icon: LucideIcon;
  title: ReactNode;
  text: ReactNode;
  /** Where the whole row leads: an address or an action, never both. */
  href?: string | undefined;
  onOpen?: (() => void) | undefined;
  buttonRef?: Ref<HTMLButtonElement> | undefined;
  /** What screen readers hear while it works; the chevron becomes a spinner. */
  busy?: string | undefined;
  /** `aria-disabled`: focus stays, a press does nothing; `text` says why. */
  blocked?: boolean | undefined;
  onDismiss?: { label: string; run: () => void } | undefined;
}

/**
 * Home's one notice (D5): a row above the next step, at most two lines of text high, so the step's button stays in a
 * phone's first screen. The heading holds the one door, whose surface covers the whole row; the row shows its focus.
 * Which notice shows is `homeNotice` (notice-order.ts), what each says home-notices.tsx.
 */
export function Notice({ kind, icon, title, text, href, onOpen, buttonRef, busy, blocked = false, onDismiss }: NoticeProps) {
  const titleId = useId();
  const textId = useId();
  const still = blocked || busy !== undefined;
  const door = {
    "data-door": true,
    "aria-describedby": textId,
    className: cn("text-start outline-none before:absolute before:inset-0 before:rounded-lg before:transition-colors before:duration-micro", !still && "hover:before:bg-hover active:before:bg-pressed"),
  };
  return (
    <section
      aria-labelledby={titleId}
      data-home-notice={kind}
      data-proposal-card={kind === "proposal" ? "" : undefined}
      className="relative flex items-start gap-3 rounded-lg border border-line-strong bg-group p-3 has-[[data-door]:focus-visible]:focus-field"
    >
      <Tile icon={icon} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <h2 id={titleId} className="text-body font-semibold">
          {href ? (
            <Link href={href} {...door}>
              {title}
            </Link>
          ) : (
            <button type="button" ref={buttonRef} aria-disabled={still || undefined} onClick={still ? undefined : onOpen} {...door}>
              {title}
            </button>
          )}
        </h2>
        {/* The reason why nothing works is never cut. */}
        <p id={textId} className={cn("text-small text-fg-secondary", !blocked && "line-clamp-2")}>
          {text}
          {busy ? <span className="sr-only"> {busy}</span> : null}
        </p>
      </div>
      {onDismiss ? (
        // Above the door (`relative`). 32 px to look at; on touch screens a 48 px target, as on Home's offers.
        <IconButton ref={handOffFocus} variant="ghost" size="sm" icon={icons.close} label={onDismiss.label} className="relative rounded-full pointer-coarse:before:-inset-2" onClick={onDismiss.run} />
      ) : busy ? (
        <Spinner className="mt-2 text-fg-tertiary" />
      ) : (
        <Icon icon={icons.next} size="sm" className="mt-2 text-fg-tertiary" />
      )}
    </section>
  );
}
