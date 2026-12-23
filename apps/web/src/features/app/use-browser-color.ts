import { useEffect } from "react";

/**
 * The browser's own bars and the overscroll take this colour while the screen is open (the dashboard's full view of a
 * creator page or a media kit: the page's own background, not the dashboard's grey).
 *
 * It adds a `theme-color` meta without a `media` query in front of the shell's pair: the browser takes the first one
 * that matches, so ours wins in light and in dark. (Writing into the first meta of the pair, as both screens did, set
 * only the light one: on a dark device the bar kept the dashboard's colour.) lib/theme-script.ts leaves a meta without
 * a query alone.
 */
export function useBrowserColor(color: string) {
  useEffect(() => {
    const meta = Object.assign(document.createElement("meta"), { name: "theme-color", content: color });
    document.head.prepend(meta);
    document.documentElement.style.backgroundColor = color;
    return () => {
      meta.remove();
      document.documentElement.style.backgroundColor = "";
    };
  }, [color]);
}
