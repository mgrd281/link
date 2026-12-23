/**
 * Shows a focused tab or segment whole (`onFocus`). Browsers scroll to one that is hidden, but leave one alone that shows
 * in part. Only the strip moves, never the page.
 */
export function showWhole({ currentTarget: item }: { currentTarget: HTMLElement }): void {
  const strip = item.parentElement;
  if (!strip) return;
  const [inner, outer] = [item.getBoundingClientRect(), strip.getBoundingClientRect()];
  strip.scrollBy(Math.max(0, inner.right - outer.right) || Math.min(0, inner.left - outer.left), 0);
}
