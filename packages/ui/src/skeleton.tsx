import type { HTMLAttributes } from "react";

import { cn } from "./lib/cn";

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /**
   * "creator": on a creator's page, a step of the creator's surface (`creator-surface-2`), and still: creator pages
   * run no endless animation (phase D1), so it does not pulse.
   */
  tone?: "default" | "creator" | undefined;
}

/** Loading placeholder. Match the final layout's size so nothing jumps (CLS 0). It pulses only where motion is allowed. */
export function Skeleton({ tone = "default", className, ...props }: SkeletonProps) {
  return <div aria-hidden className={cn("rounded-sm", tone === "creator" ? "bg-creator-surface-2" : "bg-skeleton motion-safe:animate-pulse", className)} {...props} />;
}
