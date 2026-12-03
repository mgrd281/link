"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { copyText } from "@/lib/clipboard";

/** The longest the button waits for the kit's pictures before it opens the print dialog anyway. */
const PICTURES_MS = 3000;
/** How long after `print()` a dialog must have announced itself (`beforeprint`) before the kit says it cannot print. */
const PRINT_MS = 1000;

/** Lazy pictures of the kit load now, so paper never shows an empty tile. */
function eagerPictures(root: ParentNode): HTMLImageElement[] {
  const images = [...root.querySelectorAll<HTMLImageElement>('img[loading="lazy"]')];
  for (const image of images) image.loading = "eager";
  return images;
}

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/**
 * "Save as PDF" (ADR 0095): the browser's own print, so Arabic is shaped by the browser and nothing is sent
 * anywhere. Before the dialog opens, the kit's lazy pictures load (at most 3 s) and its faces are ready. An
 * in-app browser (Instagram's, TikTok's) ignores `print()`: when no dialog announced itself within a second, the
 * button says so and offers the address to open elsewhere. No user-agent sniffing.
 *
 * Its words come whole from the page (`./print-button.tsx`), so no message enters a client group, and its label
 * never changes while it works (WCAG 2.5.3): "Preparing the PDF…" is said in a polite live region beside it.
 * Hidden without script, on paper and in Linkyo's iPhone app (`data-app-hide`), whose web view cannot print.
 */
export function PrintButtonIsland({
  label,
  preparing,
  unsupported,
  copyLink,
  copied,
  className,
  copyClassName,
  icon,
}: {
  label: string;
  preparing: string;
  unsupported: string;
  copyLink: string;
  copied: string;
  className: string;
  /** The "Copy link" fallback's look (a text link in the page's accent). */
  copyClassName: string;
  icon: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const printed = useRef(false);
  const timer = useRef(0);
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState<"idle" | "shown" | "copied">("idle");

  useEffect(() => {
    // Ctrl/Cmd+P too: the dialog opens now, so lazy pictures load as far as they can (best effort).
    const before = () => {
      printed.current = true;
      eagerPictures(button.current?.closest("[data-media-kit]") ?? document);
    };
    window.addEventListener("beforeprint", before);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.clearTimeout(timer.current);
    };
  }, []);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    const images = eagerPictures(button.current?.closest("[data-media-kit]") ?? document);
    await Promise.race([Promise.allSettled(images.map((image) => image.decode())), wait(PICTURES_MS)]);
    await document.fonts.ready;
    printed.current = false;
    window.print();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!printed.current) setFallback("shown");
    }, PRINT_MS);
    setBusy(false);
  };

  const copy = async () => {
    if (await copyText(window.location.href)) setFallback("copied");
  };

  return (
    <div data-app-hide className="contents [@media(scripting:none)]:hidden print:hidden">
      <button ref={button} type="button" aria-busy={busy || undefined} onClick={() => void save()} className={className}>
        {icon}
        {label}
      </button>
      <span aria-live="polite" className="sr-only">
        {busy ? preparing : ""}
      </span>
      <div className={fallback === "idle" ? "contents" : "flex basis-full flex-wrap items-center gap-x-3"}>
        <p role="status" dir="auto" className={fallback === "idle" ? "sr-only" : "text-small text-creator-fg-muted"}>
          {fallback === "idle" ? "" : fallback === "copied" ? copied : unsupported}
        </p>
        {fallback === "idle" ? null : (
          <button type="button" data-kit-copy-link onClick={() => void copy()} className={copyClassName}>
            {copyLink}
          </button>
        )}
      </div>
    </div>
  );
}
