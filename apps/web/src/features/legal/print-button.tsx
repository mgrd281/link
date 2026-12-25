"use client";

import { Button, printIcon } from "@linkyo/ui";
import type { ReactNode } from "react";

/** Opens the browser's print dialog, where a text can be saved as a file too. Large letters wrap in it. It is not on the paper itself. */
export function PrintButton({ children }: { children: ReactNode }) {
  return (
    <Button type="button" variant="secondary" size="lg" icon={printIcon} className="flex h-auto min-h-control-lg w-fit max-w-full py-1 whitespace-normal print:hidden" onClick={() => window.print()}>
      {children}
    </Button>
  );
}
