"use client";

import dynamic from "next/dynamic";

/**
 * The creator-tone gallery (51 looks) as its own chunk, drawn in the browser only: rendered on the server it would add
 * every look's markup to /design's HTML, and its code would join the page's first load (ADR 0127, D2.2). Until it
 * comes, a quiet block keeps its place.
 */
export const CreatorToneLazy = dynamic(() => import("./creator-tone").then((module) => module.CreatorToneGallery), {
  ssr: false,
  loading: () => <div aria-hidden className="min-h-row-photo rounded-xl border border-line bg-canvas-muted" />,
});
