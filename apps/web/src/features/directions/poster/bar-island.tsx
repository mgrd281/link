"use client";

import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";

/**
 * The compact bar's two client parts (ADR 0094, audit item 21). They carry no icon kit and no class merging: the
 * bar is drawn where the page is rendered (`./hero.tsx`), and its classes come in whole (ADR 0008).
 */

/**
 * When the bar shows: once the end of the hero (`[data-poster-sentinel]`, after its links, profiles and numbers)
 * has passed under the bar's foot, and not before. An IntersectionObserver watches that end and the hero itself (a
 * jump from the top to far down, which the end alone would not report: it is out of view before and after), and sets
 * `data-bar-shown` on the bar from where the end then stands against the bar's place (the window's top, or the
 * dashboard preview's frame). The bar then fades in over a short, fixed time (`poster-bar` in globals.css), so it is
 * never caught half there when the page stops, and it never slides with the scroll. Every browser does the same;
 * without this script the bar stays away (Share and the page's links are in the hero).
 *
 * `twin`: the id of the link the bar offers (`profile.barAction`). While that link itself is on screen below the
 * bar, the bar's copy of it steps aside (`data-twin`), so the page never shows two of the same button at once.
 * Renders nothing of its own.
 */
export function BarRevealIsland({ twin }: { twin?: string | undefined }): ReactNode {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bar = marker.current?.closest<HTMLElement>(".poster-bar");
    // The bar's sticky holder: where the bar stands, without the bar's own movement as it fades.
    const holder = bar?.parentElement;
    const page = bar?.closest(".poster-scope");
    const end = page?.querySelector("[data-poster-sentinel]");
    if (!bar || !holder || !page || !end) return;
    const hero = page.querySelector(".poster-hero-timeline") ?? end.previousElementSibling;
    // The bar's height while hidden is its height when shown (visibility keeps its box).
    const height = Math.round(bar.getBoundingClientRect().height);
    const below = { rootMargin: `-${String(height)}px 0% 0% 0%` };
    const watchers: IntersectionObserver[] = [];
    const reveal = new IntersectionObserver(() => {
      // Gone above the bar's foot (not merely below the screen, as it is at the top of a long hero).
      bar.toggleAttribute("data-bar-shown", end.getBoundingClientRect().top < holder.getBoundingClientRect().top + height);
    }, below);
    reveal.observe(end);
    if (hero) reveal.observe(hero);
    watchers.push(reveal);
    const action = twin === undefined ? null : bar.querySelector<HTMLElement>("[data-bar-action]");
    // The link where the page draws it: its own element (an item of one block is a box without a box of its own).
    const own = twin === undefined ? undefined : Array.from(page.querySelectorAll(`[data-block="${CSS.escape(twin)}"]`)).find((element) => !bar.contains(element));
    const target = own?.querySelector("a[href]") ?? own;
    if (action && target) {
      const seen = new IntersectionObserver(([entry]) => {
        action.toggleAttribute("data-twin", entry?.isIntersecting === true);
      }, below);
      seen.observe(target);
      watchers.push(seen);
    }
    return () => {
      for (const watcher of watchers) watcher.disconnect();
    };
  }, [twin]);
  return <span ref={marker} hidden />;
}

/** The element the page scrolls in: the window, or the dashboard preview's frame around it. */
function scroller(from: Element): Element | Window {
  for (let node = from.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return window;
}

/**
 * The bar's avatar and name as one button that returns to the top of the page, as a tap on an app's title does.
 * Its name begins with the words it shows ("Elijah Buchan, back to top"; WCAG 2.5.3). Focus moves to the page's
 * name (the `<h1>`), so a keyboard or screen reader user is where the page now shows, never in a bar that hides.
 * With reduced motion the page jumps instead of gliding.
 */
export function BarTopIsland({ label, className, children }: { label: string; className: string; children: ReactNode }): ReactNode {
  const top = (event: MouseEvent<HTMLButtonElement>) => {
    const page = event.currentTarget.closest(".poster-scope");
    if (!page) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller(page).scrollTo({ top: 0, behavior: still ? "instant" : "smooth" });
    const name = page.querySelector<HTMLElement>("h1");
    if (!name) return;
    if (!name.hasAttribute("tabindex")) name.tabIndex = -1;
    name.focus({ preventScroll: true });
  };
  return (
    <button type="button" aria-label={label} onClick={top} className={className}>
      {children}
    </button>
  );
}
