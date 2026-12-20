"use client";

import { Tabs as TabsPrimitive } from "radix-ui";
import type { ReactNode } from "react";

import { cn } from "./lib/cn";
import { TRACK, TRACK_ITEM, TRACK_ITEM_ACTIVE } from "./lib/track";

export interface TabsProps<T extends string> {
  /** Names the row of tabs for screen readers ("What to customize"). */
  label: string;
  value: T;
  onValueChange: (value: T) => void;
  tabs: readonly { value: T; label: string }[];
  /** The active tab's content; the other tabs' content is not rendered. */
  children: (value: T) => ReactNode;
  className?: string | undefined;
}

/**
 * A few tabs that look like the segmented control (the same track, `lib/track.ts`: a raised tile in a pale track) but
 * are real tabs: `tablist` / `tab` / `tabpanel`, arrow keys move between them (mirrored in Arabic, from the page's
 * `Direction.Provider`), Home and End jump to the ends. Only the active panel holds content, so hidden controls never
 * reach a screen reader or a search. Switching fades the new panel in: opacity only, the one motion of the piece, and
 * not at all under reduced motion. Moved from the dashboard into the kit (ADR 0127, D2.2).
 */
export function Tabs<T extends string>({ label, value, onValueChange, tabs, children, className }: TabsProps<T>) {
  return (
    <TabsPrimitive.Root value={value} onValueChange={(next) => onValueChange(next as T)} className={cn("grid min-w-0 grid-cols-1 gap-4", className)}>
      <TabsPrimitive.List aria-label={label} className={cn("inline-flex h-control-md w-full pointer-coarse:h-control-lg sm:w-auto sm:justify-self-start", TRACK)}>
        {tabs.map((tab) => (
          <TabsPrimitive.Trigger
            key={tab.value}
            value={tab.value}
            // The dashboard's section panel finds a tab by its value to focus it (Design's ?tab=).
            data-tab={tab.value}
            // Radix focuses a pressed tab from script, which makes browsers draw the keyboard focus ring
            // for a mouse click. Select and focus it here instead, without the ring (the keyboard keeps it).
            onMouseDown={(event) => {
              if (event.button !== 0 || event.ctrlKey) return;
              event.preventDefault();
              onValueChange(tab.value);
              event.currentTarget.focus({ preventScroll: true, focusVisible: false });
            }}
            className={cn("inline-flex min-w-0 flex-1 text-small sm:flex-none", TRACK_ITEM, "focus-visible:focus-ring", TRACK_ITEM_ACTIVE)}
          >
            {tab.label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {tabs.map((tab) => (
        <TabsPrimitive.Content key={tab.value} value={tab.value} className="min-w-0 rounded-sm focus-visible:focus-ring motion-safe:animate-fade-in">
          {tab.value === value ? children(tab.value) : null}
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  );
}
