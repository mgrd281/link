"use client";

import { sheetFile, useSheetAhead, useSheetFile } from "../sheet-file";

import type { OpenKitSheet } from "./sheets";

const file = sheetFile(() => import("./sheets"));

/**
 * The kit's sheets (`./sheets.tsx`) without their code in the screen's first load (ADR 0137): it is fetched once the screen
 * stands. The screen names the one that is open, or none; a sheet is mounted to open it and taken away to close it.
 */
export function KitSheet({ open, onDone }: { open: OpenKitSheet | null; onDone: () => void }) {
  const sheets = useSheetFile(file, open !== null, onDone);
  useSheetAhead(file);
  return sheets && open ? <sheets.KitSheet open={open} onDone={onDone} /> : null;
}
