"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";

/**
 * Whether this document began on a page whose policy does not fit the one it shows now. `started` is the address the
 * document was loaded from (the browser's own navigation entry). The page's own address always fits, so a page that loaded
 * itself anew never does it again; a browser without the entry is left alone.
 */
export function startedElsewhere(fits: string | null, started: string | undefined, here: string): boolean {
  if (fits === null || started === undefined) return false;
  let from: string;
  try {
    from = new URL(started).pathname;
  } catch {
    return false;
  }
  return from !== here && !new RegExp(fits, "i").test(from);
}

const noSubscribe = () => () => undefined;

/**
 * Going from page to page keeps the document, and a document keeps the policy it was loaded with (lib/csp.ts). So a page
 * that needs another policy than the one people came with loads itself anew, once. `fits` comes from `fittingStart`
 * (lib/csp-areas.ts), written by the server, so the list of pages never reaches the browser. Until the new document is here
 * only `fallback` is drawn: nothing inside starts, no form can be filled in and no request goes out twice. On a slow line that
 * takes seconds, so it shows the page's shape, or what the page shows while it loads, and tells a screen reader so.
 */
export function OwnDocument({ fits, fallback, children }: { fits: string | null; fallback: ReactNode; children: ReactNode }) {
  // The router's address, not `window.location`: Next writes that one only after the new page is drawn.
  const here = usePathname();
  const elsewhere = useSyncExternalStore(noSubscribe, () => startedElsewhere(fits, performance.getEntriesByType("navigation")[0]?.name, here), () => false);
  useEffect(() => {
    if (elsewhere) window.location.reload();
  }, [elsewhere]);
  return elsewhere ? fallback : children;
}
