import { Icon, riskIcon } from "@linkyo/ui";
import type { ReactNode } from "react";

/** Who may do what this role may not. */
export function Locked({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-md bg-canvas-muted px-3 py-2 text-small text-fg-secondary">
      <Icon icon={riskIcon} size="sm" className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
