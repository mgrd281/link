import { Skeleton } from "@linkyo/ui";

/**
 * The tour-dates panel's search state in grey (ADR 0104), under its title: lead, field and button, while the feeds are read.
 */
export function PanelSkeleton() {
  return (
    <div className="grid gap-4">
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

