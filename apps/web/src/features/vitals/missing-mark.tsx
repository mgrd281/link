import type { ReactNode } from "react";

import { webVitalsEnabled } from "@/lib/flags";

/**
 * Marks an address nobody has for the loading-time script (./script.ts), which then sends nothing: the address's words
 * could be anybody's name. A server component around the two places that draw the not-found page, so with the switch off
 * the page is what it would be without it, byte for byte. Draws nothing.
 */
export function MarkMissing({ children }: { children: ReactNode }) {
  return webVitalsEnabled() ? (
    <>
      {children}
      <span data-missing hidden />
    </>
  ) : (
    children
  );
}
