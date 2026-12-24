"use client";

import { sheetFile, useSheetFile } from "../sheet-file";

import type { BookingSetupProps } from "./setup-sheet";

const file = sheetFile(() => import("./setup-sheet"));

/**
 * The setup sheet (`./setup-sheet.tsx`) in a file of its own, fetched when somebody asks for it: mounted to open it and
 * taken away to close it. A file that does not come is said in a toast (../sheet-file.ts), and what is on the screen
 * stays, the booking block's sheet that is being filled in too.
 */
export function BookingSetup(props: Omit<BookingSetupProps, "open">) {
  const setup = useSheetFile(file, true, props.onClose);
  return setup ? <setup.BookingSetupSheet open {...props} /> : null;
}
