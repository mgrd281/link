"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The example strip's scroller (sections.tsx, `Templates`). From `md` the row inside slides with the page and the
 * scroller hides its overflow; keyboard focus inside lets it scroll (globals.css `mk-drift`, programme D1.7), so the
 * browser scrolls it to each focused card. Once focus has left, the scroller goes back to the row's start: hidden
 * overflow keeps whatever offset the walk left behind, and the slide would add to it until no card is left in view.
 * Only when focus has really gone elsewhere (not when the window loses it, which keeps the element focused), and only
 * where the overflow is hidden again (from `md`; a phone's row to swipe stays where the reader left it).
 */
export function DriftScroller({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = ref.current;
    if (!scroller) return undefined;
    let frame = 0;
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && scroller.contains(event.relatedTarget)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Below `md` the row is one to swipe: it stays where the reader left it.
        if (scroller.contains(document.activeElement) || getComputedStyle(scroller).overflowX !== "hidden") return;
        // Start is 0 in both directions (an RTL row counts its offset from 0 into the negative).
        scroller.scrollTo({ left: 0, behavior: "instant" });
      });
    };
    scroller.addEventListener("focusout", onFocusOut);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return (
    <div ref={ref} className={className} data-drift-scroller="">
      {children}
    </div>
  );
}
