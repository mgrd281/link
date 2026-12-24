"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The example strip's scroller (strip.tsx, `Templates`). From `md` the row inside slides with the page and the
 * scroller hides its overflow; keyboard focus inside lets it scroll (styles/marketing.css `mk-drift`, programme D1.7). The
 * browser's own scroll to a focused card is not enough: it runs while the row still slides (the slide and the mask stop
 * only once `:focus-visible` matches), so a card could land half outside the scroller (WCAG 2.4.11; live check of
 * 2026-12-20, F1). So on keyboard focus the scroller brings the whole card in itself, in the next frame, once the slide
 * has stopped: the nearest edge, the scroller's `scroll-padding` keeping the focus ring clear of it, at once under
 * reduced motion. A mouse press (no `:focus-visible`) moves nothing. Once focus has left, the scroller goes back to the
 * row's start: hidden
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
    let bring = 0;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.matches(":focus-visible")) return;
      cancelAnimationFrame(bring);
      bring = requestAnimationFrame(() => {
        if (document.activeElement !== target) return;
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: still ? "instant" : "smooth" });
      });
    };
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
    scroller.addEventListener("focusin", onFocusIn);
    scroller.addEventListener("focusout", onFocusOut);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(bring);
      scroller.removeEventListener("focusin", onFocusIn);
      scroller.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return (
    <div ref={ref} className={className} data-drift-scroller="">
      {children}
    </div>
  );
}
