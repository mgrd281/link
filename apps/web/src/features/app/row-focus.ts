"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

/**
 * A row that removes itself takes the keyboard's focus with it: the browser puts it on the page's body, and the next
 * Tab starts at the top. With this it goes to the same button of the row that took its place (`data-row-remove`), and
 * after the last row to the list's own button (`data-row-add`). `leaving(index)` is called with the row's press; the
 * focus moves once `count` has changed, and only if nothing else has taken it meanwhile.
 */
export function useRowFocus<T extends HTMLElement = HTMLDivElement>(count: number): [list: RefObject<T | null>, leaving: (index: number) => void] {
  const list = useRef<T>(null);
  const left = useRef<number | null>(null);
  useEffect(() => {
    const index = left.current;
    left.current = null;
    if (index === null || (document.activeElement && document.activeElement !== document.body)) return;
    const buttons = list.current?.querySelectorAll<HTMLElement>("[data-row-remove]") ?? [];
    const next = buttons[Math.min(index, buttons.length - 1)] ?? list.current?.querySelector<HTMLElement>("[data-row-add]");
    next?.focus();
  }, [count]);
  const leaving = useCallback((index: number) => {
    left.current = index;
  }, []);
  return [list, leaving];
}
