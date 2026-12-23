"use client";

import { Button, icons, mobileIcon } from "@linkyo/ui";

import { Link } from "@/i18n/navigation";

import type { DirectionId } from "./registry";

export function DirectionLinks({ direction, pageLabel, dashboardLabel }: { direction: DirectionId; pageLabel: string; dashboardLabel: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="primary" icon={mobileIcon}>
        <Link href={`/directions/${direction}`}>{pageLabel}</Link>
      </Button>
      <Button asChild icon={icons.overview}>
        <Link href={`/directions/${direction}/dashboard`}>{dashboardLabel}</Link>
      </Button>
    </div>
  );
}
