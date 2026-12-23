"use client";

import { Button, IconButton, icons } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

import { handOffFocus } from "../publishing/publishing-context";
import { Tile } from "../tile";

export interface OfferCardProps {
  icon: LucideIcon;
  title: ReactNode;
  text: ReactNode;
  action: string;
  /** Absent while what it does is still loading: both buttons are `aria-disabled` then. */
  onAction: (() => void) | undefined;
  loading?: boolean;
  blocked?: boolean;
  dismiss: string;
  onDismiss: (() => void) | undefined;
  "data-install-hint"?: boolean;
}

/**
 * One of Home's two offers, compact: its icon, what it is, one button that does it and an X. They stand under the next
 * step, never above it, and only while Home has no notice (offers.tsx).
 */
export function OfferCard({ icon, title, text, action, onAction, loading = false, blocked = false, dismiss, onDismiss, ...data }: OfferCardProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex items-start gap-3 rounded-lg bg-group p-3 lg:border lg:border-line" {...data}>
      <Tile icon={icon} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <h2 id={titleId} className="text-body font-semibold">
          {title}
        </h2>
        <p className="text-small text-fg-secondary">{text}</p>
        <Button
          ref={handOffFocus}
          variant="tinted"
          size="sm"
          className="mt-2 justify-self-start"
          loading={loading}
          aria-disabled={blocked || !onAction || undefined}
          aria-describedby={titleId}
          onClick={onAction}
        >
          {action}
        </Button>
      </div>
      {/* 32 px to look at; on touch screens a 48 px target (the kit's small button reaches only 36 px). */}
      <IconButton ref={handOffFocus} variant="ghost" size="sm" icon={icons.close} label={dismiss} className="rounded-full pointer-coarse:before:-inset-2" aria-disabled={!onDismiss || undefined} onClick={onDismiss} />
    </section>
  );
}
