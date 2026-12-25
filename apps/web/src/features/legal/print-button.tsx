"use client";

import { Button, printIcon } from "@linkyo/ui";
import type { ReactNode } from "react";

/** Opens the browser's print dialog, where a text can be saved as a file too. It is not on the paper itself. */
export function PrintButton({ children }: { children: ReactNode }) {
  return (
    <Button type="button" variant="secondary" size="lg" icon={printIcon} className="justify-self-start print:hidden" onClick={() => window.print()}>
      {children}
    </Button>
  );
}
