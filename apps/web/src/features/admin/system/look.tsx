"use client";

import { cn, Icon, icons } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { Level } from "./state";

/*
 * How the console draws a level and a list of figures: the owner's System card and Buchungen share it, so the same
 * heartbeat looks the same in both places.
 */

/** Each level's glyph and tint. The word always stands beside it: colour is never the only sign. */
export const LOOK: Record<Level, { icon: LucideIcon; tint: string; tile: string }> = {
  ok: { icon: icons.success, tint: "text-success-strong", tile: "bg-canvas-muted" },
  look: { icon: icons.warning, tint: "text-warning-strong", tile: "bg-warning-subtle" },
  act: { icon: icons.error, tint: "text-danger-strong", tile: "bg-danger-subtle" },
  idle: { icon: icons.unchanged, tint: "text-fg-secondary", tile: "bg-canvas-muted" },
  unknown: { icon: icons.help, tint: "text-fg-secondary", tile: "bg-canvas-muted" },
};

export function LevelWord({ level, children }: { level: Level; children: ReactNode }) {
  return (
    // The word gives the line its baseline, not the glyph: it then sits level with the label beside it.
    <span className="inline-flex max-w-full items-baseline gap-1">
      <Icon icon={LOOK[level].icon} size="sm" className={cn("shrink-0 self-center", LOOK[level].tint)} />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

/**
 * Label and value on one line each; where both do not fit (large text), the value goes below, still at the end. `narrow`:
 * the card has half the screen, so the lines stay in one column on a laptop too.
 */
export function Rows({ rows, narrow = false }: { rows: readonly { key: string; label: ReactNode; value: ReactNode }[]; narrow?: boolean }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-8", !narrow && "lg:grid-cols-2")}>
      {rows.map(({ key, label, value }) => (
        <div key={key} className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2 text-small">
          <dt className="min-w-0 break-words text-fg-secondary">{label}</dt>
          <dd className="ms-auto max-w-full text-end tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
