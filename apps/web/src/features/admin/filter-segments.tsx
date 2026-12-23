"use client";

import { cn, Segmented, type SegmentedProps } from "@linkyo/ui";
import { useLayoutEffect, useRef } from "react";

import { touchSegmented } from "@/lib/touch";

/**
 * The segments that filter a list: 44 px to a finger, in a strip that scrolls sideways inside itself where they do not
 * fit. The chosen one is always in view, also when it comes from the address (`?filter=blocked`).
 */
export function FilterSegments<T extends string>({ className, ...props }: SegmentedProps<T>) {
  const box = useRef<HTMLDivElement>(null);
  const { value } = props;
  useLayoutEffect(() => {
    const track = box.current?.querySelector("[role=radiogroup], [role=group]");
    const chosen = track?.querySelector("[aria-checked=true]");
    if (!track || !chosen) return;
    // Only the strip moves, at once: `scrollIntoView` would move the page with it. Edges of the two boxes on the screen
    // are right in Arabic too, where `scrollLeft` counts down from 0.
    const view = track.getBoundingClientRect();
    const segment = chosen.getBoundingClientRect();
    // With the strip's own padding: at its ends the round corners would cut into the chosen segment.
    const edge = Number.parseFloat(getComputedStyle(track).paddingLeft) || 0;
    if (segment.left - edge < view.left) track.scrollLeft += segment.left - edge - view.left;
    else if (segment.right + edge > view.right) track.scrollLeft += segment.right + edge - view.right;
  }, [value]);
  return (
    <div ref={box} className="grid min-w-0 grid-cols-1">
      <Segmented {...props} className={cn("justify-self-start", touchSegmented, className)} />
    </div>
  );
}
