"use client";

import { useSyncExternalStore } from "react";

import { parseConsoleStats, type ConsoleStats } from "@/features/analytics/answer";
import { measured, withPageStats } from "@/features/analytics/console";
import { browserSupabase } from "@/lib/supabase/browser";
import { fromJson } from "@/lib/supabase/json";

import { customerAccess, type CustomerAccess } from "./customers/access";
import type { Customer } from "./customers/model";
import type { BlockedIp } from "./customers/overrides";
import { liveStore, withTeam } from "./live";
import { mfaPassed } from "./mfa/answers";

/** The console's customers on real data. Kept apart from the team (live.ts), which every dashboard screen loads. */

export interface LiveCustomers {
  ready: boolean;
  /** The list could not be read, so `customers` is empty without saying that there are none. */
  failed: boolean;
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

const NO_CUSTOMERS: LiveCustomers = { ready: false, failed: false, now: 0, customers: [], blockedIps: [], access: { legacy: false, withheld: false }, viewsMeasured: false, pageViews: null };

const customers = withTeam(liveStore<LiveCustomers>(NO_CUSTOMERS, async () => {
  const supabase = browserSupabase();
  // First the member's role and the database's permissions: on a database without
  // 20261124100100_admin_money.sql, admin_customers() would hand editors people (customers/access.ts).
  const me = await supabase.rpc("admin_me");
  // Without the second step the permissions are empty, which would read as an old database below; the gate is up.
  if (!me.error && !mfaPassed(me.data)) return { ...NO_CUSTOMERS, ready: true, now: Date.now() };
  const access = customerAccess(me.error ? null : me.data);
  if (access.withheld) return { ...NO_CUSTOMERS, ready: true, failed: me.error !== null, now: Date.now(), access };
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
    failed: list.error !== null,
    now: Date.now(),
    customers: counted ? withPageStats(rows, pageViews) : rows,
    // Without "security.view" the database refuses; the console then shows no blocked addresses.
    blockedIps: blocked.error ? [] : (fromJson<BlockedIp[] | null>(blocked.data ?? null) ?? []),
    access,
    viewsMeasured: counted,
    pageViews: counted ? pageViews : null,
  };
}));

export function useLiveCustomers(): LiveCustomers {
  return useSyncExternalStore(customers.subscribe, customers.get, customers.initial);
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
          if (customers.get().ready) resolve();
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
