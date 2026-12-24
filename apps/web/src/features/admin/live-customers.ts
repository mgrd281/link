"use client";

import { useSyncExternalStore } from "react";

import { parseConsoleStats, type ConsoleStats } from "@/features/analytics/answer";
import { measured, withPageStats } from "@/features/analytics/console";
import { browserSupabase } from "@/lib/supabase/browser";
import { fromJson } from "@/lib/supabase/json";

import { missingFunction } from "./billing";
import { customerAccess, type CustomerAccess } from "./customers/access";
import type { Customer } from "./customers/model";
import type { BlockedIp } from "./customers/overrides";
import { listMode } from "./customers/questions";
import { FORBIDDEN, inTime, liveStore, named, withTeam } from "./live";
import { mfaPassed } from "./mfa/answers";

/**
 * Every customer at once: the console's way on a database without 20261230100000_console_reads.sql. With it the screens
 * ask for what they show (customers/questions.ts), and nothing here is read. Kept apart from the team (live.ts), which
 * every dashboard screen loads.
 */

export interface LiveCustomers {
  /** There are figures to show: this read's, or those of the last one that worked. */
  ready: boolean;
  /**
   * The last read failed. With `ready` the figures (and their `now`) are the ones from before; without it there is
   * nothing at all, and the empty list never says that there are no customers (`CustomersGate`, customers/gate.tsx).
   */
  failed: boolean;
  /** When these figures were read, 0 while there are none: only what is drawn from them may take its time from here. */
  now: number;
  /** Whose session read the list; null for an answer without one, which is never kept as "the figures from before". */
  account: string | null;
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
  /** The statistics are there but could not be read: neither "not measured yet" nor a number. */
  viewsFailed: boolean;
  /** The last 30 days' totals (views per day for a chart), when measured. */
  pageViews: ConsoleStats | null;
}

const NO_CUSTOMERS: LiveCustomers = {
  ready: false,
  failed: false,
  now: 0,
  account: null,
  customers: [],
  blockedIps: [],
  access: { legacy: false, withheld: false },
  viewsMeasured: false,
  viewsFailed: false,
  pageViews: null,
};

// Every read is limited as the team's are: the console's gate and "Neu laden" wait for this one, too (`refreshLive`).
const customers = liveStore<LiveCustomers>(NO_CUSTOMERS, async (shown) => {
  let account: string | null | undefined;
  // What the same account saw stays, marked as old. While the session cannot be read (`account` undefined) nobody signed out.
  const failure = (): LiveCustomers => {
    const same = shown.account !== null && (account === undefined || shown.account === account);
    return { ...(same ? shown : NO_CUSTOMERS), failed: true };
  };
  try {
    const supabase = browserSupabase();
    const { data: session, error: unread } = await inTime(supabase.auth.getSession());
    if (unread) return failure();
    account = session.session?.user.id ?? null;
    // First the member's role and the database's permissions: on a database without
    // 20261124100100_admin_money.sql, admin_customers() would hand editors people (customers/access.ts).
    const me = await inTime(supabase.rpc("admin_me"));
    if (me.error) return failure();
    // Without the second step the permissions are empty, which would read as an old database below; the gate is up.
    if (!mfaPassed(me.data)) return { ...NO_CUSTOMERS, ready: true, now: Date.now() };
    const access = customerAccess(me.data);
    if (access.withheld) return { ...NO_CUSTOMERS, ready: true, now: Date.now(), access };
    const [list, blocked, stats] = await Promise.all([
      inTime(supabase.rpc("admin_customers")),
      inTime(supabase.rpc("admin_blocked_ips")),
      // Page views and taps (20261125100000_page_stats.sql). An answer that never comes is one that could not be read.
      inTime(supabase.rpc("admin_page_stats", { days: 30 })).catch(() => null),
    ]);
    // Without "security.view" the database refuses; the console then shows no blocked addresses. Any other error would
    // read as "nobody is blocked".
    if (list.error || !Array.isArray(list.data) || (blocked.error && blocked.error.code !== FORBIDDEN)) return failure();
    const rows = fromJson<(Omit<Customer, "source" | "name"> & { name?: string | null })[]>(list.data).map((row) => ({
      ...row,
      name: named(row.name, row.username),
      source: "live" as const,
    }));
    // A database without the statistics refuses too (function not found): views stay "not measured", as before.
    const viewsFailed = stats === null || (stats.error !== null && !missingFunction(stats.error));
    const pageViews = !stats || stats.error ? null : parseConsoleStats(stats.data);
    const counted = measured(pageViews);
    return {
      ready: true,
      failed: false,
      now: Date.now(),
      account,
      customers: counted ? withPageStats(rows, pageViews) : rows,
      blockedIps: blocked.error ? [] : (fromJson<BlockedIp[] | null>(blocked.data ?? null) ?? []),
      access,
      viewsMeasured: counted,
      viewsFailed,
      pageViews: counted ? pageViews : null,
    };
  } catch {
    return failure();
  }
});
// A refresh after an action, or by hand, reads everybody only where the screens draw from it.
withTeam({ refresh: () => (listMode.get() ? customers.refresh() : Promise.resolve()), forget: customers.forget });

const nothing = () => () => undefined;

/** `wanted` false: nothing is read, and it stays the empty state. */
export function useLiveCustomers(wanted: boolean): LiveCustomers {
  return useSyncExternalStore(wanted ? customers.subscribe : nothing, wanted ? customers.get : customers.initial, customers.initial);
}

/** The store outside React. */
export const liveCustomers = (): LiveCustomers => customers.get();

/** How long somebody waits for the list before it counts as not readable. */
const LIST_WAIT = 30_000;

/**
 * Every customer, for a member who looks one up by hand: waits for the list that is on its way and reads again after a
 * failed one. Null when it could not be read: nobody can say then that somebody does not exist.
 */
export async function askCustomers(): Promise<readonly Customer[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, LIST_WAIT);
  });
  let stop: () => void = () => undefined;
  const read = customers.get().failed
    ? customers.refresh()
    : new Promise<void>((resolve) => {
        const look = () => {
          const { ready, failed } = customers.get();
          if (ready || failed) resolve();
        };
        stop = customers.subscribe(look);
        look();
      });
  await Promise.race([read, late]);
  clearTimeout(timer);
  stop();
  const { ready, failed, customers: list } = customers.get();
  return ready && !failed ? list : null;
}
