/** Which edges of a sideways row hide more: "start", "end", "start end", or null where all of it is in view. */
export function hiddenEdges({ scrollLeft, clientWidth, scrollWidth }: Pick<HTMLElement, "scrollLeft" | "clientWidth" | "scrollWidth">): string | null {
  // Scroll offsets are negative in right-to-left layouts; the distance from the start is what counts.
  const offset = Math.abs(scrollLeft);
  return [offset >= 2 ? "start" : "", offset + clientWidth < scrollWidth - 2 ? "end" : ""].filter(Boolean).join(" ") || null;
}

/**
 * The cue of a row that scrolls sideways: the edge that hides more fades out (the `scroll-cue` utility in
 * styles/marketing.css), as on `ScrollRow`, without arrows or an element more. As a ref where the row's contents stay
 * (`<div ref={scrollCue} className="scroll-cue overflow-x-auto">`), from an effect where they change.
 */
export function scrollCue(row: HTMLElement | null): (() => void) | undefined {
  if (!row) return undefined;
  const measure = () => {
    const edges = hiddenEdges(row);
    if (edges) row.setAttribute("data-more", edges);
    else row.removeAttribute("data-more");
  };
  // The row's own width, and that of what stands in it (a web font that arrives makes its words wider).
  const sizes = new ResizeObserver(measure);
  for (const element of [row, ...row.children]) sizes.observe(element);
  row.addEventListener("scroll", measure, { passive: true });
  return () => {
    sizes.disconnect();
    row.removeEventListener("scroll", measure);
  };
}
