"use client";

import { useEffect, type ComponentProps } from "react";

import { MediaKitPage } from "@/features/media-kit/page";

import type { DrawnPage } from "../preview";
import { PreviewBoundary } from "../preview-boundary";

import { KitWords, previewHeadingId, type KitFocus } from "./kit-words";

interface KitProps extends Pick<ComponentProps<typeof MediaKitPage>, "page" | "theme" | "base" | "updatedAt">, Pick<DrawnPage, "scroller"> {
  focus: KitFocus | undefined;
}

/**
 * What stands on the kit preview's screen (`KitPhone`): the kit, and the way to the part being edited. That needs the drawn
 * kit, so it is here, in the renderer's lazy chunk, and starts when the kit is there, however late (as ../preview-renderer.tsx).
 */
export function Drawn({ unloaded, ...props }: KitProps & DrawnPage) {
  return (
    <PreviewBoundary from={[props.page, props.theme]} unloaded={unloaded}>
      <PreviewKit {...props} />
    </PreviewBoundary>
  );
}

function PreviewKit({ scroller, focus, ...kit }: KitProps) {
  useEffect(() => {
    const box = scroller.current;
    if (!box || !focus) return;
    const heading = focus.section ? box.querySelector<HTMLElement>(`#${previewHeadingId(focus.section)}`) : null;
    // A part the kit does not draw (testimonials not chosen yet): the kit stays where it is.
    if (focus.section && !heading) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The part a little below the kit's own bar (64 px), or the top.
    const top = heading ? heading.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight / 4 : 0;
    box.scrollTo({ top: Math.max(0, top), behavior: reduced ? "auto" : "smooth" });
  }, [scroller, focus]);
  return (
    <div inert className="grid min-h-full">
      <KitWords locale={kit.page.profile.locale}>
        <MediaKitPage {...kit} mode="owner" inDashboard />
      </KitWords>
    </div>
  );
}
