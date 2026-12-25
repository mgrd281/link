"use client";

import { useEffect, useRef, type FocusEvent } from "react";

/**
 * Cards that go once they are done ("Akzeptieren" in "Was noch fehlt") take the focused button with them, and the focus
 * would start over at the top of the page. This hands it on: to the title of the card that takes the gone one's place,
 * else to the last one left, else to `fallbackId`. `shown` are the cards in order, each marked `data-focus-card` with
 * its key; the returned handlers go on the element around them. Focus that is anywhere else is never moved.
 */
export function useNextFocus<Key extends string>(shown: readonly Key[], titleId: (key: Key) => string, fallbackId: string) {
  const held = useRef<string | null>(null);
  const before = useRef(shown);
  const order = shown.join(" ");
  useEffect(() => {
    const old = before.current;
    before.current = shown;
    const at = old.findIndex((key) => key === held.current);
    if (at < 0 || shown.some((key) => key === held.current)) return;
    held.current = null;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const next = old.slice(at + 1).find((key) => shown.includes(key)) ?? shown.at(-1);
    const title = document.getElementById(next === undefined ? fallbackId : titleId(next));
    title?.focus({ preventScroll: true });
    // What stood above the gone card may be off the screen. In the middle, for at the top a phone shows the toast that
    // says the card is done, over whatever stands there.
    title?.scrollIntoView({ block: "center" });
    // `order` stands for the list: a new array of the same cards is no change.
  }, [order]);
  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      held.current = event.target.closest<HTMLElement>("[data-focus-card]")?.dataset.focusCard ?? null;
    },
    // A button that is switched off while it saves, or removed, loses the focus to nothing: that is still this card's.
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (event.relatedTarget !== null) held.current = null;
    },
  };
}
