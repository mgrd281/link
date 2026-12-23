"use client";

import { Tabs as TabsPrimitive } from "radix-ui";
import type { ReactNode } from "react";

import { cn } from "./lib/cn";
import { TRACK, TRACK_ITEM, TRACK_ITEM_ACTIVE } from "./lib/track";

export interface TabOption<T extends string> {
  value: T;
  label: string;
  /** A count after the label ("Offen 3"), as `Segmented`'s badge. Read together with the label. */
  count?: number | undefined;
}

export interface TabStripProps<T extends string> {
  /** Names the row of tabs for screen readers ("What to customize"). */
  label: string;
  onValueChange: (value: T) => void;
  tabs: readonly TabOption<T>[];
  /** Formats a count for the badge (thousands separators in the page's language). Default: as is. */
  formatCount?: ((count: number) => string) | undefined;
  /**
   * More tabs than a phone is wide: they keep their own widths and the strip scrolls sideways inside itself. Without it
   * they share the width out, and the strip scrolls only where their words need more (letters at twice their size).
   */
  scroll?: boolean | undefined;
  className?: string | undefined;
}

export interface TabsProps<T extends string> extends TabStripProps<T> {
  value: T;
  /** The active tab's content; the other tabs' content is not rendered. */
  children: (value: T) => ReactNode;
}

/**
 * A few tabs that look like the segmented control (the same track, `lib/track.ts`: a raised tile in a pale track) but
 * are real tabs: `tablist` / `tab` / `tabpanel`, arrow keys move between them (mirrored in Arabic, from the page's
 * `Direction.Provider`), Home and End jump to the ends. Only the active panel holds content, so hidden controls never
 * reach a screen reader or a search. Switching fades the new panel in: opacity only, the one motion of the piece, and
 * not at all under reduced motion. Moved from the dashboard into the kit (ADR 0127, D2.2).
 *
 * Tabs switch panels; one choice that filters or sets something is a `Segmented`.
 */
export function Tabs<T extends string>({ value, onValueChange, tabs, children, className, ...strip }: TabsProps<T>) {
  return (
    <TabsRoot value={value} onValueChange={onValueChange} className={cn("grid min-w-0 grid-cols-1 gap-4", className)}>
      <TabStrip onValueChange={onValueChange} tabs={tabs} {...strip} />
      {tabs.map((tab) => (
        <TabPanel key={tab.value} value={tab.value}>
          {tab.value === value ? children(tab.value) : null}
        </TabPanel>
      ))}
    </TabsRoot>
  );
}

/** The parts of `Tabs`, for a strip that stands in a bar of its own, away from its panels (the console's page editor). */
export function TabsRoot<T extends string>({ value, onValueChange, className, children }: { value: T; onValueChange: (value: T) => void; className?: string | undefined; children: ReactNode }) {
  return (
    <TabsPrimitive.Root value={value} onValueChange={(next) => onValueChange(next as T)} className={className}>
      {children}
    </TabsPrimitive.Root>
  );
}

/**
 * Shows the focused tab whole. Browsers scroll to one that is hidden, but leave one alone that shows in part. Only the
 * strip moves, never the page.
 */
function showWhole({ currentTarget: tab }: { currentTarget: HTMLElement }) {
  const strip = tab.parentElement;
  if (!strip) return;
  const [inner, outer] = [tab.getBoundingClientRect(), strip.getBoundingClientRect()];
  strip.scrollBy(Math.max(0, inner.right - outer.right) || Math.min(0, inner.left - outer.left), 0);
}

export function TabStrip<T extends string>({ label, onValueChange, tabs, formatCount = String, scroll = false, className }: TabStripProps<T>) {
  return (
    <TabsPrimitive.List
      aria-label={label}
      className={cn(
        "inline-flex h-control-md max-w-full overflow-x-auto overscroll-x-contain pointer-coarse:h-control-lg sm:w-auto sm:justify-self-start",
        scroll ? "justify-self-start" : "w-full",
        TRACK,
        className,
      )}
    >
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
          onFocus={showWhole}
          className={cn(
            "inline-flex text-small",
            tab.count === undefined ? undefined : "gap-2",
            // A tab may grow, never get narrower than its words: they would lie on its neighbour's.
            scroll ? "shrink-0" : "min-w-fit flex-1 sm:flex-none",
            TRACK_ITEM,
            // Inside the edge: a strip that scrolls would clip a ring drawn outside the tab.
            "focus-visible:focus-field",
            TRACK_ITEM_ACTIVE,
          )}
        >
          {tab.label}
          {tab.count === undefined ? null : (
            <span className="rounded-full bg-hover px-2 text-caption tabular-nums text-fg-secondary">{formatCount(tab.count)}</span>
          )}
        </TabsPrimitive.Trigger>
      ))}
    </TabsPrimitive.List>
  );
}

export function TabPanel({ value, className, children }: { value: string; className?: string | undefined; children: ReactNode }) {
  return (
    <TabsPrimitive.Content value={value} className={cn("min-w-0 rounded-sm focus-visible:focus-ring motion-safe:animate-fade-in", className)}>
      {children}
    </TabsPrimitive.Content>
  );
}
