"use client";

import { useSyncExternalStore } from "react";

import { accountStore } from "@/features/account/store";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";
import { fromJson } from "@/lib/supabase/json";

import { readMfa, type MfaState, type MfaStep } from "./mfa/answers";
import { useAdminDb } from "./store";
import type { ActivityEvent, Member, Permission, Role } from "./types";

/**
 * The team console on real data (Supabase): every read goes through a team-only database function
 * that checks the caller's permission (supabase/migrations/…_team.sql). Small stores with an
 * explicit refresh: after each action the console reloads what it shows.
 *
 * This file comes with every dashboard screen (`useOnTeam`), so it holds the team alone; the customers are in
 * live-customers.ts, which only the console loads.
 */

export type LiveMember = Member & {
  id: string;
  /** The member's second step (H2.1) and since when; absent on a database that does not have it. */
  mfa?: MfaStep;
  mfaSince?: string | null;
};

export type LiveTeam =
  | { status: "loading" }
  /** The database answered that this account is not on the team; only then. */
  | { status: "none" }
  /** Nobody could say whether it is: no network, the server failed, the session could not be read. */
  | { status: "failed" }
  /**
   * `mfa`: the member's second step, null on a database without it. While this session lacks it (`ok` false) the team
   * and its log are not read and stay empty: the gate asks for the code first (session.tsx). `account`: whose session
   * this was read with, so nobody ever sees the console as the account before them left it. `membersFailed`: the team's
   * list could not be read; `members` are those shown before, or none, and must not be taken for the team.
   */
  | {
      status: "ready";
      account: string | null;
      me: LiveMember;
      permissions: readonly Permission[];
      mfa: MfaState | null;
      members: LiveMember[];
      membersFailed: boolean;
      activity: ActivityEvent[];
    };

/** One object, so that a second failure changes nothing and `refreshLive()` answers false. */
const FAILED: LiveTeam = { status: "failed" };

export function liveStore<T>(initial: T, load: (shown: T) => Promise<T>) {
  let value = initial;
  let started = false;
  let newest: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const show = (next: T) => {
    value = next;
    for (const listener of listeners) listener();
  };
  const refresh = (): Promise<void> => {
    const read: Promise<void> = load(value).then(async (next) => {
      if (newest === read) show(next);
      // An answer from before the newest read (a code typed since, a sign-out) never covers it: wait for that one.
      else await newest;
    });
    newest = read;
    return read;
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (!started) {
        started = true;
        void refresh();
      }
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => value,
    initial: () => initial,
    refresh,
    /** Back to the start: whoever asks next reads anew, and a read still on its way is not shown. */
    forget: () => {
      started = false;
      newest = null;
      show(initial);
    },
  } as const;
}

interface TeamRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  addedAt: string;
  mfa?: MfaStep;
  mfaSince?: string | null;
}

/** The stores that read and forget together with the team (live-customers.ts puts itself in). */
const together: { refresh: () => Promise<void>; forget: () => void }[] = [];
export function withTeam<T extends (typeof together)[number]>(store: T): T {
  together.push(store);
  return store;
}

/** A sign-out anywhere in this tab ends what was read: the next session starts from what the database says then. */
let watching = false;
function forgetOnSignOut() {
  if (watching) return;
  watching = true;
  accountStore.subscribe(() => {
    if (accountStore.getSnapshot().status === "signedOut") forgetLive();
  });
}

const team = withTeam(liveStore<LiveTeam>({ status: "loading" }, async (shown) => {
  forgetOnSignOut();
  let account: string | null | undefined;
  // The network was away for a moment, or the server failed: that says nothing about who is on the team. A member keeps
  // the screen they had (`refreshLive()` answers false); whoever saw nothing yet is told that it failed. While the
  // session itself cannot be read (`account` undefined) it is still there: nobody signed out.
  const kept = () => (shown.status === "ready" && (account === undefined || shown.account === account) ? shown : FAILED);
  try {
    const supabase = browserSupabase();
    const { data: session, error: unread } = await supabase.auth.getSession();
    if (unread) return kept();
    account = session.session?.user.id ?? null;
    const { data: meData, error } = await supabase.rpc("admin_me");
    if (error) return kept();
    if (!meData) return { status: "none" };
    const me = fromJson<{ role: Role; email: string; permissions: Permission[] }>(meData);
    const mfa = readMfa(meData);
    if (mfa && !mfa.ok) {
      // Every team function but admin_me() refuses this session: ask nothing that could only fail.
      const self = { id: "", email: me.email, name: me.email, role: me.role, addedAt: "" };
      return { status: "ready", account, me: self, permissions: me.permissions, mfa, members: [], membersFailed: false, activity: [] };
    }
    const [teamResult, activityResult] = await Promise.all([
      supabase.rpc("admin_team"),
      me.permissions.includes("activity.view") ? supabase.rpc("admin_activity", { max_rows: 300 }) : Promise.resolve({ data: null }),
    ]);
    const rows = teamResult.error ? null : fromJson<TeamRow[] | null>(teamResult.data ?? null);
    const members: LiveMember[] =
      rows?.map((member) => ({
        id: member.id,
        email: member.email,
        name: member.name,
        role: member.role,
        addedAt: member.addedAt,
        ...(member.mfa === undefined ? {} : { mfa: member.mfa, mfaSince: member.mfaSince ?? null }),
      })) ?? (shown.status === "ready" && shown.account === account ? shown.members : []);
    const activity = fromJson<ActivityEvent[] | null>(activityResult.data ?? null) ?? [];
    const self = members.find((member) => member.email === me.email);
    return {
      status: "ready",
      account,
      me: { id: self?.id ?? "", email: me.email, name: self?.name ?? me.email, role: me.role, addedAt: self?.addedAt ?? "" },
      permissions: me.permissions,
      mfa,
      members,
      membersFailed: rows === null,
      activity,
    };
  } catch {
    return kept();
  }
}));

export function useLiveTeam(): LiveTeam {
  return useSyncExternalStore(team.subscribe, team.get, team.initial);
}

/** The store outside React: the gate asks after a refresh what it brought. */
export const liveTeam = (): LiveTeam => team.get();

/**
 * Reload what the console shows after a change (the activity log is written by the database). False when the team could
 * not be read and what was shown stays.
 */
export async function refreshLive(): Promise<boolean> {
  const shown = team.get();
  await Promise.all(together.map((store) => store.refresh()));
  return team.get() !== shown;
}

/** Back to nothing read: team, customers and second step of the session that ended. */
function forgetLive(): void {
  for (const store of together) store.forget();
}

/** Whether this account is on the team (shows the way into the console in the account menu). */
export const useOnTeam: (email: string) => boolean = supabaseEnabled
  ? () => useLiveTeam().status === "ready"
  : (email) => useAdminDb()?.members.some((member) => member.email === email) ?? false;
