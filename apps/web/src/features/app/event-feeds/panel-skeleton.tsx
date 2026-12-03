import { Skeleton } from "@linkyo/ui";

/**
 * The tour-dates panel's search state in grey (ADR 0104): title (unless the panel already shows its own), lead, field
 * and button. A file of its own, so the panel's chunk can show it without importing `feed-panel-lazy.tsx`, which reads
 * the dashboard's contexts (ADR 0104, Budgets).
 */
export function PanelSkeleton({ title = true }: { title?: boolean }) {
  return (
    <div className="grid gap-4">
      {title ? <Skeleton className="h-6 w-1/2" /> : null}
      <div className="grid gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="flex items-end gap-2">
        <Skeleton className="h-12 flex-1 rounded-md" />
        <Skeleton className="h-10 w-24 rounded-md" />
      </div>
    </div>
  );
}

