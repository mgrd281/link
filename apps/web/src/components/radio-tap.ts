import type { KeyboardEvent } from "react";

/**
 * For a native radio (`<input type="radio" {...radioTap(onTap)} />`): `onTap` whenever somebody picks it, also when it
 * is on already, which fires no `change`. The click is a finger, a mouse, an arrow key, or Space on a radio that is off.
 * For Space on the one that is on Chromium makes no click, and no browser makes one for Enter: those two keys count
 * themselves there. `onTap` may come twice for one press (Firefox clicks for Space too).
 */
export function radioTap(onTap: (() => void) | undefined) {
  if (!onTap) return undefined;
  return {
    onClick: onTap,
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.currentTarget.checked && (event.key === " " || event.key === "Enter")) onTap();
    },
  };
}
