"use client";

import type { LucideIcon } from "lucide-react";
import { ToggleGroup } from "radix-ui";

import { Icon } from "./icon";
import { cn } from "./lib/cn";
import { showWhole } from "./lib/show-whole";
import { TRACK, TRACK_ITEM, TRACK_ITEM_ON } from "./lib/track";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** Hide the label visually (icon-only segment). */
  iconOnly?: boolean;
  /** A fuller name for screen readers, when the visible label is short (a code like "DE"). */
  ariaLabel?: string;
  /** A count after the label ("Alle 14"), as a small badge. Read together with the label. */
  count?: number;
}

export interface SegmentedProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  label: string;
  size?: "sm" | "md";
  className?: string | undefined;
  /** Formats a count for the badge (thousands separators in the page's language). Default: as is. */
  formatCount?: ((count: number) => string) | undefined;
}

/**
 * A segmented control: one choice out of a few. Segments never wrap ("Alle 14" stays on one line);
 * when they do not fit, the track scrolls sideways instead of breaking a label (A-11). The chosen
 * segment is a raised tile with an input-strength border, never colour alone.
 */
export function Segmented<T extends string>({ value, onValueChange, options, label, size = "md", className, formatCount = String }: SegmentedProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next as T);
      }}
      aria-label={label}
      className={cn(
        "inline-flex max-w-full overflow-x-auto overscroll-x-contain",
        TRACK,
        size === "sm" ? "h-control-sm" : "h-control-md",
        className,
      )}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          onFocus={showWhole}
          aria-label={option.ariaLabel ?? (option.iconOnly ? (option.count === undefined ? option.label : `${option.label} ${formatCount(option.count)}`) : undefined)}
          className={cn(
            "inline-flex shrink-0 gap-2",
            TRACK_ITEM,
            // Inside the edge: the track scrolls sideways, which would clip a ring drawn outside the segment.
            "focus-visible:focus-field",
            // The chosen segment: a raised tile with an input-strength border (lib/track.ts).
            TRACK_ITEM_ON,
            size === "sm" ? "text-caption" : "text-small",
            option.iconOnly && "px-2",
          )}
        >
          {option.icon ? <Icon icon={option.icon} size="sm" /> : null}
          {option.iconOnly ? null : option.label}
          {option.count !== undefined && !option.iconOnly ? (
            <span className="rounded-full bg-hover px-2 text-caption font-medium tabular-nums text-fg-secondary">{formatCount(option.count)}</span>
          ) : null}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
