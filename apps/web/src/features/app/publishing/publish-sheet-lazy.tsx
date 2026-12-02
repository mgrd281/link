"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

/*
 * The publish sheet (ADR 0098) carries the diff of what a publish changes (features/publishing/diff.ts) and the
 * discard question: it comes in its own chunk, loaded when it first opens, so the dashboard's first load does not
 * carry them (§11, the sheets-lazy.tsx pattern). Once loaded it stays mounted, so its opening and closing
 * animations run as every other sheet's. This file is the only way in: nothing else imports publish-sheet.tsx.
 */
const PublishSheetBody = dynamic(() => import("./publish-sheet").then((module) => module.PublishSheet), { ssr: false });

/** True from the first time `open` is true on (a sheet that has been opened stays mounted). */
function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened || open;
}

/** The publish sheet (`./publish-sheet.tsx`), loaded the first time it or its discard question opens. */
export function PublishSheetLazy({ open, onOpenChange, asking = false }: { open: boolean; onOpenChange: (open: boolean) => void; asking?: boolean }) {
  return useOpenedOnce(open || asking) ? <PublishSheetBody open={open} onOpenChange={onOpenChange} /> : null;
}
