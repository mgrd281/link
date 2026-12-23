"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Focus goes back where it was when the palette closes. The palette opens from a key press or a button
 * without a Radix trigger, so Radix has nothing to return to (the same as `Sheet`): what had focus is
 * read before the palette takes it (a layout effect runs before Radix's focus scope moves it), and it
 * gets focus back once the palette is gone, unless something else took it meanwhile (a sheet a command
 * opened) or it left with the screen (a command that navigated: the shell focuses the new title).
 */
export function useReturnFocus(open: boolean) {
  const returnTo = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (open) {
      const active = document.activeElement;
      returnTo.current = active instanceof HTMLElement && active !== document.body ? active : null;
      return;
    }
    const target = returnTo.current;
    returnTo.current = null;
    if (!target) return;
    let timer = 0;
    // After Radix's own close focus (a task after the dialog unmounts), which lands on the page.
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        const now = document.activeElement;
        if (target.isConnected && (!now || now === document.body)) target.focus({ preventScroll: true });
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [open]);
}
