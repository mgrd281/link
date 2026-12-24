"use client";

import type { Page } from "@linkyo/blocks";
import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { PosterRenderer } from "@/features/directions/poster/renderer";

import { useBookingMerge } from "./booking-preview";
import type { DrawnPage, PreviewFocus } from "./preview";
import { PreviewBoundary } from "./preview-boundary";

/** How far down an element sits inside a scroller's content (layout positions, so transforms don't count). */
function offsetWithin(element: HTMLElement, scroller: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = element;
  while (node && node !== scroller && scroller.contains(node)) {
    top += node.offsetTop;
    node = node.offsetParent instanceof HTMLElement ? node.offsetParent : null;
  }
  return top;
}

/**
 * Moves the preview's own scroller (never the dashboard around it, which `scrollIntoView` would also
 * move) so `element` sits a third of the way down, or to the top without one. Instantly under
 * reduced motion.
 */
function showInPreview(box: HTMLElement, element: HTMLElement | null) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.scrollTo({ top: element ? Math.max(0, offsetWithin(element, box) - box.clientHeight / 3) : 0, behavior: reduced ? "auto" : "smooth" });
}

/**
 * What stands on the phone preview's screen (`PhonePreview`): the page, and what the frame does with it. All of this
 * needs the drawn page, so it is here, in the renderer's lazy chunk: it starts when the page is there, however late, and
 * the dashboard's first load carries none of it.
 *
 * With bookings on (plan B6 item 6) the page has the derived action and the booking block's rows merged in (ADR 0110 §7).
 */
export function Drawn({ unloaded, ...props }: PreviewProps & DrawnPage) {
  return (
    <PreviewBoundary from={[props.page, props.theme]} unloaded={unloaded}>
      <PreviewPage {...props} />
    </PreviewBoundary>
  );
}

interface PreviewProps extends Pick<DrawnPage, "scroller"> {
  page: Page;
  account: string;
  theme: ResolvedCreatorTheme;
  /** The block open in the edit sheet. */
  editingId: string | null;
  focus: PreviewFocus | undefined;
}

function PreviewPage({ page: edited, account, theme, scroller, editingId, focus }: PreviewProps) {
  const t = useTranslations("creator.portfolio");
  const page = useBookingMerge(edited, account);
  // A project opened in place (a tap on its card), and the way back (its "Back to …" button).
  const [opened, setOpened] = useState<string | null>(null);
  const content = useRef<HTMLDivElement>(null);
  // A project page starts at its top, and so does the portfolio it returns to. The first of the effects: when the page
  // arrives, what follows moves it on to the block that is open.
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [scroller, opened]);
  // The block the preview last scrolled to, so typing in it does not pull the preview back each time.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const box = scroller.current;
    if (!box || !editingId) {
      shown.current = null;
      return;
    }
    const element = box.querySelector<HTMLElement>(`[data-block-ids~="${CSS.escape(editingId)}"]`);
    if (!element) return;
    // Outlined while it is being edited, so the eye finds the change.
    element.dataset.editing = "";
    if (shown.current !== editingId) {
      shown.current = editingId;
      showInPreview(box, element);
    }
    return () => {
      delete element.dataset.editing;
    };
  }, [scroller, editingId, edited]);
  // A part asked for by the screen (not an edit): moves once per ask, not each time the page changes.
  useEffect(() => {
    const box = scroller.current;
    if (!box || !focus) return;
    // Without a block, the page's name: under a photo a small copy would show the photo alone.
    showInPreview(box, box.querySelector<HTMLElement>(focus.block ? `[data-block-ids~="${CSS.escape(focus.block)}"]` : "h1"));
  }, [scroller, focus]);

  /**
   * The page inside is inert (no links that leave the dashboard, no players, nothing to tab into), so
   * a tap lands on the frame. Only a project's card and the way back are let through: the frame
   * looks up what lies under the finger and presses it if it is one of those.
   */
  useEffect(() => {
    const box = scroller.current;
    const inside = content.current;
    const titles = edited.blocks.flatMap((block) => (block.type === "project" && block.title ? [block.title] : []));
    if (!box || !inside || titles.length === 0) return;
    const back = t("backTo", { name: edited.profile.displayName });
    const tap = (event: MouseEvent) => {
      inside.inert = false;
      try {
        const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button");
        const name = control?.getAttribute("aria-label") ?? control?.textContent ?? "";
        const allowed = control && inside.contains(control) && (name.trim() === back || titles.some((title) => name.includes(title)));
        if (allowed) control.click();
      } finally {
        inside.inert = true;
      }
    };
    box.addEventListener("click", tap);
    return () => box.removeEventListener("click", tap);
  }, [scroller, edited, t]);

  return (
    // A grid that is at least the screen's height: the page in it stretches to fill it.
    <div ref={content} inert className="grid min-h-full">
      {/* `preview` already keeps the visitor's privacy notice out (the renderer lists no providers). */}
      <PosterRenderer page={page} theme={theme} preview openProject={opened ? { id: opened, onBack: () => setOpened(null) } : undefined} onOpenProject={setOpened} />
    </div>
  );
}
