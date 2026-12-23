import { cn, Icon } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";

/**
 * The 32 px icon tile that leads a row: tinted, red for a dangerous action, green once a step is
 * done (Home's checklist, the Invite milestones). A module of its own: a switch in a form does not load the grouped lists.
 */
export function Tile({ icon, tone = "default", done = false }: { icon: LucideIcon; tone?: "default" | "danger"; done?: boolean }) {
  return (
    <span
      className={cn(
        "grid size-control-sm shrink-0 place-items-center rounded-sm",
        done ? "bg-success-subtle text-success-strong" : tone === "danger" ? "bg-danger-subtle text-danger-strong" : "bg-tinted text-tinted-fg",
      )}
    >
      <Icon icon={icon} size="sm" />
    </span>
  );
}
