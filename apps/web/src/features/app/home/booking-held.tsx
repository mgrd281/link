"use client";

import type { Block, CreatorKind } from "@linkyo/blocks";
import { icons, Skeleton } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { expectedPlaces, recalledPlaces, rememberPlaces, type BookingPlaces, type BookingStep } from "./booking-places";
import type { HomeTask } from "./next-step";

/*
 * Home's part of Buchungen before their answer is there (H1), with bookings on only: the places held for it, and the
 * booking step in its words, which the answer uses too (booking-home.tsx, a chunk of its own). Small, because it is in
 * Home's first load.
 */

export interface HeldBookings {
  places: BookingPlaces;
  /** The places are those of the last visit on this device, not a guess. */
  known: boolean;
  /** What Home ended with, for the next visit. */
  remember: (places: BookingPlaces) => void;
  /** The booking step as Home's list shows it. */
  step: (step: BookingStep, done: boolean, run: () => void) => HomeTask;
}

export function useHeldBookings(accountId: string, kind: CreatorKind | undefined, blocks: readonly Block[]): HeldBookings {
  const t = useTranslations("app.bookings.home");
  // Read once, when Home opens: what the answer brings meanwhile is for the next visit.
  const [{ places, known }] = useState(() => {
    const last = recalledPlaces(accountId, Date.now());
    return { places: last ?? expectedPlaces(kind, blocks), known: last !== null };
  });
  const remember = useCallback((next: BookingPlaces) => rememberPlaces(accountId, next, expectedPlaces(kind, blocks)), [accountId, kind, blocks]);
  const step = (what: BookingStep, done: boolean, run: () => void): HomeTask => {
    const base = { key: "bookings", icon: icons.booking, done, run } as const;
    if (what === "health") return { ...base, title: t("healthTask.title"), hint: t("healthTask.hint"), action: t("healthTask.action") };
    // A finished step says what was done, never "noch nicht offen" with a tick.
    if (what === "waiting") return { ...base, title: t(done ? "task.title" : "waitingTask.title"), hint: t("waitingTask.hint"), action: t("waitingTask.action") };
    return { ...base, title: t("task.title"), hint: t("task.hint"), action: t("task.action") };
  };
  return { places, known, remember, step };
}

/** The place of a request's notice above the next step: the notice's own frame, exactly as high as it was (1: its own height). */
export function NoticePlace({ height }: { height: number }) {
  return (
    <div aria-hidden data-home-place="notice" style={height > 1 ? { height } : undefined} className="flex items-start gap-3 overflow-hidden rounded-lg border border-line-strong bg-group p-3">
      <Skeleton className="size-control-sm shrink-0" />
      <div className="grid min-w-0 flex-1 gap-2 py-1">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-full" />
      </div>
    </div>
  );
}

/** The place of the card "Nächste Buchungen" under the next step. */
export function CardPlace({ height }: { height: number }) {
  return <div aria-hidden data-home-place="card" style={{ minHeight: height }} className="rounded-lg bg-group lg:border lg:border-line" />;
}
