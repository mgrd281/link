"use client";

import { useState } from "react";

import { sheetFile, useSheetAhead, useSheetFile } from "./sheet-file";

// The profile form (pictures, moving picture, focal point and its rules) comes in its own file (ADR 0008).
const file = sheetFile(() => import("./profile-form"));

/**
 * The profile sheet (`./profile-form.tsx`), mounted from the first time it opens. `ahead`: the screen has it open at a
 * press (the editor, Settings), so its file is fetched before (`./sheet-file.ts`); elsewhere it comes with the first press.
 */
export function ProfileSheet({ open, onOpenChange, ahead = false }: { open: boolean; onOpenChange: (open: boolean) => void; ahead?: boolean }) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  const form = useSheetFile(file, open, () => onOpenChange(false));
  useSheetAhead(file, ahead);
  return form && opened ? <form.ProfileSheet open={open} onOpenChange={onOpenChange} /> : null;
}
