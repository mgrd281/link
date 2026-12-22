"use client";

import { useSyncExternalStore } from "react";

import { accountStore } from "@/features/account/store";
import { parseConsoleStats, type ConsoleStats } from "@/features/analytics/answer";
import { measured, withPageStats } from "@/features/analytics/console";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";
import { fromJson } from "@/lib/supabase/json";

import { customerAccess, type CustomerAccess } from "./customers/access";
import type { Customer } from "./customers/model";
import type { BlockedIp } from "./customers/overrides";
import { mfaPassed, readMfa, type MfaState, type MfaStep } from "./mfa/answers";
import { useAdminDb } from "./store";
import type { ActivityEvent, Member, Permission, Role } from "./types";

/**
 * The team console on real data (Supabase): every read goes through a team-only database function
 * that checks the caller's permission (supabase/migrations/…_team.sql). Small stores with an
 * explicit refresh: after each action the console reloads what it shows.
 */

export type LiveMember = Member & {
  id: string;
  /** The member's second step (H2.1) and since when; absent on a database that does not have it. */
  mfa?: MfaStep;
  mfaSince?: string | null;
};

export type LiveTeam =
  | { status: "loading" }
  | { status: "none" }
  /**
   * `mfa`: the member's second step, null on a database without it. While this session lacks it (`ok` false) the team
   * and its log are not read and stay empty: the gate asks for the code first (session.tsx). `account`: whose session
   * this was read with, so nobody ever sees the console as the account before them left it.
   */
  | { status: "ready"; account: string | null; me: LiveMember; permissions: readonly Permission[]; mfa: MfaState | null; members: LiveMember[]; activity: ActivityEvent[] };

export interface LiveCustomers {
  ready: boolean;
  now: number;
  customers: Customer[];
  blockedIps: BlockedIp[];
  /** Whether admin_customers() was called for this member, and how old the database is. */
  access: CustomerAccess;
  /**
   * Whether page views are counted (cookie-free statistics, `admin_page_stats`): only then do
   * `usage.views30` and `usage.clicks30` hold measured numbers. False on a database without the
   * statistics and while nothing has been counted anywhere (the server switch is off): the console
   * then says "not measured yet", never 0.
   */
  viewsMeasured: boolean;
  /** The last 30 days' totals (views per day for a chart), when measured. */
  pageViews: ConsoleStats | null;
}

function liveStore<T>(initial: T, load: (shown: T) => Promise<T>) {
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

/** A sign-out anywhere in this tab ends what was read: the next session starts from what the database says then. */
let watching = false;
function forgetOnSignOut() {
  if (watching) return;
  watching = true;
  accountStore.subscribe(() => {
    if (accountStore.getSnapshot().status === "signedOut") forgetLive();
  });
}

const team = liveStore<LiveTeam>({ status: "loading" }, async (shown) => {
  forgetOnSignOut();
  const supabase = browserSupabase();
  const { data: session } = await supabase.auth.getSession();
  const account = session.session?.user.id ?? null;
  const { data: meData, error } = await supabase.rpc("admin_me");
  // The network was away for a moment (or the server failed): that says nothing about who is on the team, so a member
  // keeps the screen they had, and `refreshLive()` answers false.
  if (error && shown.status === "ready" && shown.account === account) return shown;
  if (error || !meData) return { status: "none" };
  const me = fromJson<{ role: Role; email: string; permissions: Permission[] }>(meData);
  const mfa = readMfa(meData);
  if (mfa && !mfa.ok) {
    // Every team function but admin_me() refuses this session: ask nothing that could only fail.
    return { status: "ready", account, me: { id: "", email: me.email, name: me.email, role: me.role, addedAt: "" }, permissions: me.permissions, mfa, members: [], activity: [] };
  }
  const [teamResult, activityResult] = await Promise.all([
    supabase.rpc("admin_team"),
    me.permissions.includes("activity.view") ? supabase.rpc("admin_activity", { max_rows: 300 }) : Promise.resolve({ data: null }),
  ]);
  const members = fromJson<TeamRow[] | null>(teamResult.data ?? null) ?? [];
  const activity = fromJson<ActivityEvent[] | null>(activityResult.data ?? null) ?? [];
  const self = members.find((member) => member.email === me.email);
  return {
    status: "ready",
    account,
    me: { id: self?.id ?? "", email: me.email, name: self?.name ?? me.email, role: me.role, addedAt: self?.addedAt ?? "" },
    permissions: me.permissions,
    mfa,
    members: members.map((member) => ({
      id: member.id,
      email: member.email,
      name: member.name,
      role: member.role,
      addedAt: member.addedAt,
      ...(member.mfa === undefined ? {} : { mfa: member.mfa, mfaSince: member.mfaSince ?? null }),
    })),
    activity,
  };
});

const NO_CUSTOMERS: LiveCustomers = { ready: false, now: 0, customers: [], blockedIps: [], access: { legacy: false, withheld: false }, viewsMeasured: false, pageViews: null };

const customers = liveStore<LiveCustomers>(NO_CUSTOMERS, async () => {
  const supabase = browserSupabase();
  // First the member's role and the database's permissions: on a database without
  // 20261124100100_admin_money.sql, admin_customers() would hand editors people (customers/access.ts).
  const me = await supabase.rpc("admin_me");
  // Without the second step the permissions are empty, which would read as an old database below; the gate is up.
  if (!me.error && !mfaPassed(me.data)) return { ...NO_CUSTOMERS, ready: true, now: Date.now() };
  const access = customerAccess(me.error ? null : me.data);
  if (access.withheld) return { ...NO_CUSTOMERS, ready: true, now: Date.now(), access };
  const [list, blocked, stats] = await Promise.all([
    supabase.rpc("admin_customers"),
    supabase.rpc("admin_blocked_ips"),
    // Page views and taps (20261125100000_page_stats.sql). A database without it refuses (function
    // not found): views stay "not measured", as before.
    supabase.rpc("admin_page_stats", { days: 30 }),
  ]);
  const rows = (fromJson<Omit<Customer, "source">[] | null>(list.data ?? null) ?? []).map((row) => ({ ...row, source: "live" as const }));
  const pageViews = stats.error ? null : parseConsoleStats(stats.data);
  const counted = measured(pageViews);
  return {
    ready: true,
    now: Date.now(),
    customers: counted ? withPageStats(rows, pageViews) : rows,
    // Without "security.view" the database refuses; the console then shows no blocked addresses.
    blockedIps: blocked.error ? [] : (fromJson<BlockedIp[] | null>(blocked.data ?? null) ?? []),
    access,
    viewsMeasured: counted,
    pageViews: counted ? pageViews : null,
  };
});

export function useLiveTeam(): LiveTeam {
  return useSyncExternalStore(team.subscribe, team.get, team.initial);
}

export function useLiveCustomers(): LiveCustomers {
  return useSyncExternalStore(customers.subscribe, customers.get, customers.initial);
}

/** The two stores outside React (the gate asks after a refresh what it brought). */
export const liveTeam = (): LiveTeam => team.get();
export const liveCustomers = (): LiveCustomers => customers.get();

/**
 * Reload what the console shows after a change (the activity log is written by the database). False when the team could
 * not be read and what was shown stays.
 */
export async function refreshLive(): Promise<boolean> {
  const shown = team.get();
  await Promise.all([team.refresh(), customers.refresh()]);
  return team.get() !== shown;
}

/** Back to nothing read: team, customers and second step of the session that ended. */
function forgetLive(): void {
  team.forget();
  customers.forget();
}

/** Whether this account is on the team (shows the way into the console in the account menu). */
export const useOnTeam: (email: string) => boolean = supabaseEnabled
  ? () => useLiveTeam().status === "ready"
  : (email) => useAdminDb()?.members.some((member) => member.email === email) ?? false;
