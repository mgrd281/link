import type { ReactNode } from "react";

import { webVitalsEnabled } from "@/lib/flags";

/**
 * Marks an address nobody has for the loading-time script (./script.ts), which then sends nothing: the address's words
 * could be anybody's name, and an error page says nothing about the kind of page it stands for. A server component around
 * the website's and the example pages' not-found pages (wiring.test.ts names them), so with the switch off the page is what
 * it would be without it, byte for byte. Draws nothing.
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
