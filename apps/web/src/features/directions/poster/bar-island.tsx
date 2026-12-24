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
 * `data-bar-shown` on the bar from where the end then stands against the bar's place. The bar then fades in over a
 * short, fixed time (`poster-bar` in styles/poster.css), so it is never caught half there when the page stops, and it never
 * slides with the scroll. Every browser does the same; without this script the bar stays away (Share and the page's
 * links are in the hero).
 *
 * The observers measure against the box the bar sticks in (`scrollRoot`): the window, or the dashboard preview's
 * frame, so the band under the bar is the frame's top band there too and the bar goes again at the top of the
 * preview. An edit in the preview (or a page synced from another tab) can draw the hero, its end or the bar's link
 * anew, as when a first link moves the hero into <main>: whenever one of them is a new element, they are watched
 * again, never the old ones left behind.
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
    if (!bar || !holder || !page) return;
    // The parts of the page the bar answers to, as the page draws them now.
    const parts = (): Parts => {
      const end = page.querySelector("[data-poster-sentinel]");
      // The link where the page draws it: its own element (an item of one block is a box without a box of its own).
      const own = twin === undefined ? undefined : Array.from(page.querySelectorAll(`[data-block="${CSS.escape(twin)}"]`)).find((element) => !bar.contains(element));
      return { end, hero: page.querySelector(".poster-hero-timeline") ?? end?.previousElementSibling ?? null, target: own?.querySelector("a[href]") ?? own ?? null };
    };
    let watched = parts();
    let stop = watch(bar, holder, watched);
    const redraws = new MutationObserver(() => {
      const now = parts();
      if (now.end === watched.end && now.hero === watched.hero && now.target === watched.target) return;
      stop();
      watched = now;
      stop = watch(bar, holder, now);
    });
    redraws.observe(page, { childList: true, subtree: true });
    return () => {
      redraws.disconnect();
      stop();
    };
  }, [twin]);
  return <span ref={marker} hidden />;
}

/** The hero's end, the hero, and the bar's link where the page draws it. */
interface Parts {
  end: Element | null;
  hero: Element | null;
  target: Element | null;
}

/** Watches the hero's end (and the bar's link where the page draws it) against the band under the bar; returns the stop. */
function watch(bar: HTMLElement, holder: HTMLElement, { end, hero, target }: Parts): () => void {
  const action = bar.querySelector<HTMLElement>("[data-bar-action]");
  action?.removeAttribute("data-twin");
  if (!end) {
    bar.removeAttribute("data-bar-shown");
    return () => undefined;
  }
  // The bar's height while hidden is its height when shown (visibility keeps its box).
  const height = Math.round(bar.getBoundingClientRect().height);
  // The band under the bar, at the top of the box the bar sticks in (the window's root is `null`).
  const below = { root: scrollRoot(bar), rootMargin: `-${String(height)}px 0% 0% 0%` };
  // Gone above the bar's foot (not merely below the screen, as it is at the top of a long hero).
  const decide = () => bar.toggleAttribute("data-bar-shown", end.getBoundingClientRect().top < holder.getBoundingClientRect().top + height);
  let frame = 0;
  const reveal = new IntersectionObserver(() => {
    decide();
    // The observer measured a moment before this runs; a jump that moved the page in between (to the end and back to
    // the top within a frame) can leave its next measure unchanged, and no call follows. Deciding again at the next
    // frame, just before it measures again, keeps the bar with the page.
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(decide);
  }, below);
  reveal.observe(end);
  if (hero) reveal.observe(hero);
  const seen = new IntersectionObserver((entries) => {
    // On a busy page one call can carry several entries, oldest first: the last one is where the link is now.
    for (const entry of entries) action?.toggleAttribute("data-twin", entry.isIntersecting);
  }, below);
  if (action && target) seen.observe(target);
  return () => {
    cancelAnimationFrame(frame);
    reveal.disconnect();
    seen.disconnect();
  };
}

/**
 * The box the bar sticks in and the page scrolls in: the nearest ancestor that is a scroll container (the dashboard
 * preview's frame), else the window (`null`). Whether it holds more than it shows yet does not matter (a short page,
 * pictures still loading): a sticky element sticks to it all the same.
 */
function scrollRoot(from: Element): Element | null {
  for (let node = from.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY !== "visible" && overflowY !== "clip") return node;
  }
  return null;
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
    (scrollRoot(page) ?? window).scrollTo({ top: 0, behavior: still ? "instant" : "smooth" });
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
