import type { PublishError, PublishResult } from "@/features/account/types";

/** Which toast a publish ends with (ADR 0098; the toast table of the publishing context). */
export type PublishToastKind = "published" | "stale" | "notManual" | "suspended" | "unavailable" | "failed" | "tooMany";

const ERROR_TOASTS: Record<PublishError, PublishToastKind> = {
  stale: "stale",
  notManual: "notManual",
  suspended: "suspended",
  unavailable: "unavailable",
  // "Nicht veröffentlicht" with "Erneut versuchen": nothing went public, and trying again may help.
  notReady: "failed",
  serverError: "failed",
  tooManyRequests: "tooMany",
};

/**
 * The toast for a publish's result. `revisionMoved`: the store replaced the page with a newer version from elsewhere
 * while the publish ran, so the editor starts over from a version the creator has not seen. A publish that went
 * through then still says "stale", never "Veröffentlicht": the two toasts never show together.
 */
export function publishToastKind(result: PublishResult, revisionMoved: boolean): PublishToastKind {
  if (result.ok) return revisionMoved ? "stale" : "published";
  return ERROR_TOASTS[result.error];
}
