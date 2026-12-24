import { cn } from "@linkyo/ui";
import type { ReactNode } from "react";

/**
 * A phone around a creator's page and a rounded screen. The size comes from `className` (a width cap
 * by default); the screen fills the frame.
 *
 * - `bezel` (the default): a dark bezel, the same everywhere, so the page's own colours stand out.
 *   Concentric: the frame's radius (28) is the screen's (20) plus its padding (8).
 * - `hairline`: no bezel, only a hairline edge and nothing between it and the page. For the small
 *   copy pinned under the bar of a phone, where eight dark pixels on every side were the heaviest
 *   thing on a light screen.
 *
 * A file of its own: the draft's phone (features/ai/draft-phone.tsx) stands on pages outside the dashboard, too, and takes
 * nothing of the previews with it.
 */
export function PhoneFrame({ children, className, frame = "bezel" }: { children: ReactNode; className?: string | undefined; frame?: "bezel" | "hairline" }) {
  const bezel = frame === "bezel";
  return (
    <div className={cn("relative mx-auto w-full max-w-preview overflow-hidden border border-line-strong", bezel ? "rounded-xl bg-ink p-2" : "rounded-lg", className)}>
      <div className={cn("relative size-full overflow-hidden", bezel ? "rounded-lg" : "rounded-[inherit]")} style={{ transform: "translateZ(0)" }}>
        {children}
      </div>
    </div>
  );
}
