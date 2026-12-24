"use client";

import { createContext, useContext, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";

import { useNow } from "@/features/directions/poster/live-island";
import { useOpenReports } from "@/features/moderation/team";
import { overdue } from "@/features/moderation/types";
import { useReferralQueue } from "@/features/referrals/team";
import { usePathname } from "@/i18n/navigation";
import { paymentsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

import { settle, type Loaded } from "./orders/load";
import { loadContracts, loadQueue, type ContractRequest, type QueueOrder } from "./orders/orders-data";
import { useRevision } from "./revision";
import { useAdmin } from "./session";

/**
 * What waits for the team (A-17): open page-service orders, withdrawals and cancellations without a
 * decision, verification requests and held invites, and open reports (DSA notice and action). Read once by the shell for its count badges
 * and shared with the overview's "Needs a look" (one read, not one per screen). A queue that does not
 * exist on this deployment (no payments, no permission) is `off`; one that failed to load is `failed`
 * and shows no number at all, never a 0 that says nothing waits.
 */

export type Queue<T> = { status: "off" } | Loaded<T>;

export interface Queues {
  orders: Queue<QueueOrder[]>;
  contracts: Queue<ContractRequest[]>;
  referrals: Queue<{ verifications: number; held: number }>;
  /** Open reports and those past the team's target (REPORT_SLA_HOURS); `off` on a database without reports. */
  reports: Queue<{ open: number; overdue: number }>;
}

const OFF = { status: "off" } as const;
const QueuesContext = createContext<Queues>({ orders: OFF, contracts: OFF, referrals: OFF, reports: OFF });

/** A withdrawal or cancellation the team still has to decide, or an accepted withdrawal whose refund is not on record. */
export const waitingContract = (item: ContractRequest) => item.decision === null || (item.kind === "withdrawal" && item.decision === "accepted" && !item.handledAt);

/** "Due" on the overview: a deadline that has passed or is less than a day away. */
const DUE_WINDOW = 86_400_000;

/** Open orders whose deadline has passed or is less than a day away (an order with a withdrawal waiting is counted there). */
export const dueOrders = (orders: readonly QueueOrder[], now: Date) =>
  orders.filter((order) => !order.withdrawalPending && order.due !== null && Date.parse(order.due) - now.getTime() <= DUE_WINDOW);

/** The numbers a badge shows: null while loading, off or failed. */
export const countOf = <T,>(queue: Queue<T>, count: (data: T) => number): number | null => (queue.status === "ready" ? count(queue.data) : null);

const LOADING = { status: "loading" } as const;

/**
 * The real-mode order queues (payments on, real accounts): read again on every move inside the team area, and with every
 * reload of the console. Until the first answer they load, they are not `off`: something with a deadline may be waiting.
 */
function useOrderQueues(enabled: boolean, contractsAllowed: boolean): Pick<Queues, "orders" | "contracts"> {
  const pathname = usePathname();
  const revision = useRevision();
  const [state, setState] = useState<Pick<Queues, "orders" | "contracts">>({ orders: LOADING, contracts: LOADING });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void Promise.all([settle(() => loadQueue("open")), contractsAllowed ? settle(loadContracts) : Promise.resolve(LOADING)]).then(([orders, contracts]) => {
      if (live) setState({ orders, contracts });
    });
    return () => {
      live = false;
    };
    // `pathname` and `revision` are the reasons to read again.
  }, [enabled, contractsAllowed, pathname, revision]);
  return useMemo(() => ({ orders: enabled ? state.orders : OFF, contracts: enabled && contractsAllowed ? state.contracts : OFF }), [enabled, contractsAllowed, state]);
}

/** A queue that could not be read is asked for again with the next move inside the team area, as the orders are. */
function useAgainOnMove(status: string, reload: () => void) {
  const pathname = usePathname();
  const again = useEffectEvent(() => {
    if (status === "error") reload();
  });
  useEffect(() => {
    again();
  }, [pathname]);
}

export function QueuesProvider({ children }: { children: ReactNode }) {
  const { can } = useAdmin();
  const orderQueues = useOrderQueues(paymentsEnabled && supabaseEnabled && can("orders.view"), can("billing.view"));
  // Whom it waits for: somebody who sees the customers. An editor may open the queue (the database asks for orders.view
  // only) but decides nothing there, so nothing waits for them.
  const referralsAllowed = can("orders.view") && can("customers.view");
  const referral = useReferralQueue(referralsAllowed);
  useAgainOnMove(referral.status, referral.reload);
  const referrals = useMemo<Queues["referrals"]>(() => {
    if (!referralsAllowed) return OFF;
    if (referral.status === "loading") return { status: "loading" };
    if (referral.status === "error") return { status: "failed" };
    return {
      status: "ready",
      data: { verifications: referral.queue.verifications.filter((request) => request.state === "requested").length, held: referral.queue.held.length },
    };
  }, [referralsAllowed, referral.status, referral.queue]);
  const reportsAllowed = can("reports.manage");
  const openReports = useOpenReports(reportsAllowed);
  useAgainOnMove(openReports.openFailed ? "error" : openReports.status, openReports.reload);
  // The visitor's clock, per minute (null while rendering on the server: nothing counts as late yet).
  const now = useNow();
  const reports = useMemo<Queues["reports"]>(() => {
    if (!reportsAllowed || openReports.status === "unavailable") return OFF;
    if (openReports.status === "loading") return { status: "loading" };
    if (openReports.status === "error" || openReports.openFailed) return { status: "failed" };
    // More than one read brings, and their number is on its way.
    if (openReports.open === null) return { status: "loading" };
    const late = now === null ? 0 : openReports.reports.filter((report) => overdue(report, now)).length;
    return { status: "ready", data: { open: openReports.open, overdue: late } };
  }, [reportsAllowed, openReports.status, openReports.reports, openReports.open, openReports.openFailed, now]);
  const value = useMemo(() => ({ ...orderQueues, referrals, reports }), [orderQueues, referrals, reports]);
  return <QueuesContext.Provider value={value}>{children}</QueuesContext.Provider>;
}

/** The team's queues, as the shell loaded them. */
export const useQueues = () => useContext(QueuesContext);
