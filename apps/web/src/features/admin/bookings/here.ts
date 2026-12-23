"use client";

import { bookingsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

import { useLiveTeam, type LiveTeam } from "../live";
import { useAdmin } from "../session";
import type { Permission } from "../types";

/*
 * Whether Buchungen exists here for the signed-in member. Small, because the shell asks it on every console page.
 */

/** `real`: accounts are in a database, whose own permissions then count too: one without the migration has no such word. */
export function bookingsHere(seen: { flag: boolean; allowed: boolean; real: boolean; team: { permissions: readonly Permission[] } | null }): boolean {
  if (!seen.flag || !seen.allowed) return false;
  return !seen.real || (seen.team?.permissions.includes("bookings.view") ?? false);
}

/** The demo has no team to read. */
export const useRealTeam: () => LiveTeam | null = supabaseEnabled ? useLiveTeam : () => null;

/** The bookings exist here for this member: the flag, the role in view and, with real accounts, the database's own permissions. */
export function useBookingsHere(): boolean {
  const { can } = useAdmin();
  const team = useRealTeam();
  return bookingsHere({ flag: bookingsEnabled, allowed: can("bookings.view"), real: supabaseEnabled, team: team?.status === "ready" ? team : null });
}
