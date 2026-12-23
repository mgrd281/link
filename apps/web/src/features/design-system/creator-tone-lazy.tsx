"use client";

import { Card } from "@linkyo/ui";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

/** The quiet block that keeps the gallery's place until it comes. */
function Placeholder() {
  return <Card aria-hidden tone="muted" size="none" className="min-h-row-photo rounded-panel" />;
}

/**
 * The creator-tone gallery (51 looks) as its own chunk, drawn in the browser only: rendered on the server it would add
 * every look's markup to /design's HTML, and its code would join the page's first load (ADR 0127, D2.2).
 */
const CreatorToneGallery = dynamic(() => import("./creator-tone").then((module) => module.CreatorToneGallery), {
  ssr: false,
  loading: Placeholder,
});

/**
 * The gallery, fetched and drawn only once its place comes within a screen of the window (or is the page's anchor), so
 * a visit that never scrolls this far pays nothing for 51 looks, and the sections above keep the main thread.
 */
export function CreatorToneLazy() {
  const place = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = place.current;
    if (!element || near) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // Any entry of the call: on a busy page it can carry "not yet" and "here" together, and nothing comes after it.
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setNear(true);
      },
      { rootMargin: "100% 0%" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return near ? <CreatorToneGallery /> : <div ref={place}><Placeholder /></div>;
}
