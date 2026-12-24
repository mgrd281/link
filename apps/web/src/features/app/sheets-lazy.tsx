"use client";

import { useState } from "react";

import type { AddDoor } from "./add-sheet";
import { sheetFile, useSheetAhead, useSheetFile } from "./sheet-file";
import { useSite } from "./site-context";

const file = sheetFile(() => import("./sheets"));

/**
 * The file of the Add and Edit sheets (./sheets.tsx) without its code in the first load: it is fetched once the screen
 * stands (./sheet-file.ts). From the first time one is wanted it stays mounted, so its opening and closing animations run.
 */
function useBlockSheets(wanted: boolean, giveUp: () => void) {
  const [opened, setOpened] = useState(wanted);
  if (wanted && !opened) setOpened(true);
  const sheets = useSheetFile(file, wanted, giveUp);
  useSheetAhead(file);
  return opened ? sheets : null;
}

/** The Add sheet (`./add-sheet.tsx`). */
export function AddSheet({ entry = "all" }: { entry?: AddDoor }) {
  const { addOpen, setAddOpen } = useSite();
  const sheets = useBlockSheets(addOpen, () => setAddOpen(false));
  return sheets ? <sheets.AddSheet entry={entry} /> : null;
}

/** The sheet that edits a block (`./edit-sheet.tsx`). */
export function EditSheet() {
  const { editing, edit } = useSite();
  const sheets = useBlockSheets(editing !== null, () => edit(null));
  return sheets ? <sheets.EditSheet /> : null;
}
