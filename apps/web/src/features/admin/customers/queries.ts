"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { useReferralQueue } from "@/features/referrals/team";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";

import { useSettled } from "../activity/use-activity";
import { PAGE_SIZE } from "../format";
import { FORBIDDEN, useLiveTeam } from "../live";
import { mfaRefusal } from "../mfa/answers";
import type { Role } from "../types";

import { closedDevices, useCustomers } from "./data";
import { analyticsFrom, analyticsOf, figuresFrom, figuresOf, type AnalyticsFigures, type Figures } from "./figures";
import { withRewards, type Customer } from "./model";
import type { BlockedIp } from "./overrides";
import {
  customerOf,
  customersFound,
  customersPage,
  customersPageFrom,
  customersSorted,
  fieldsOf,
  listOf,
  momentOf,
  signInsPage,
  signInsPageFrom,
  textOf,
  type CustomerQuery,
  type CustomersPage,
  type LogPane,
  type SignInsPage,
} from "./pages";
import { askConsole, drawn, listMode, liveQuestions, refused, type Before } from "./questions";

/**
 * What the console's screens show of the customers, each screen what it needs. Real accounts ask the database for it
 * (questions.ts). The demo, and a database that does not have the functions yet, count it here from every customer
 * (`useCustomers` in data.ts); both ways follow the same rules (pages.ts, figures.ts).
 *
 * A read that failed is never an empty list, a zero or "does not exist": `ready` and `failed` go through `CustomersGate`
 * (gate.tsx).
 */

export interface Shown<T> {
  /** There is something to show: this read's, or that of the last one that worked. */
  ready: boolean;
  /** The last read failed: with `ready` this is from before, without it there is nothing. */
  failed: boolean;
  /** What was asked last is on its way; until it is there, what was shown before stays. */
  busy: boolean;
  /** When these figures were counted, by the clock that counted them; 0 while there are none. */
  now: number;
  value: T | null;
  /** Whether views and clicks are numbers, else "not measured yet". */
  viewsMeasured: boolean;
  /** The views are there but could not be read; only where they are read apart from the customers. */
  viewsFailed: boolean;
  /** An old database gives this role no figures (access.ts). */
  withheld: (role: Role) => boolean;
}

/** Whether the rewards of the invite program are known: they are read apart from the customers and may fail alone. */
export type Rewards = "loading" | "ready" | "error";

/** A customer as Bookings needs them: who, and the address of their page. */
export type KnownCustomer = Pick<Customer, "id" | "name" | "username" | "status">;

// ── The two ways ────────────────────────────────────────────────────────────────────────────────

/** Whether the screens count from every customer: always in the demo, else only without the database's own reads. */
const useListed: () => boolean = supabaseEnabled ? () => useSyncExternalStore(listMode.subscribe, listMode.get, () => false) : () => true;

/** Who asks. Null in the demo, and while nobody knows who it is: then nothing is asked. */
const useMember: () => { account: string | null } | null = supabaseEnabled
  ? () => {
      const team = useLiveTeam();
      return team.status === "ready" ? { account: team.account } : null;
    }
  : () => null;

/** The same object for the same content: a question is built anew with every render. */
function useSame<T>(value: T): T {
  const key = JSON.stringify(value);
  return useMemo(() => JSON.parse(key) as T, [key]);
}

const never = () => false;

/** What was read, with the time and the counting of views the database says itself. */
interface Read<T> {
  now: number;
  viewsMeasured: boolean;
  value: T;
}
interface Asking {
  /** Who asks: an answer to one account is never shown to another. */
  account: string | null;
  page?: number;
}
type Questions<Q, T> = ReturnType<typeof liveQuestions<Q, Read<T>>>;

/** The answer to a question. `wish` null asks nothing; `keep` false never shows what was there before (another person). */
function useAsked<Q extends Asking, T>(questions: Questions<Q, T>, wish: Omit<Q, "account"> | null, keep = true): Shown<T> {
  const member = useMember();
  const question = useSame(member && wish ? ({ ...wish, account: member.account } as Q) : null);
  const subscribe = useCallback((listener: () => void) => (question ? questions.subscribe(question, listener) : () => undefined), [questions, question]);
  const answer = useSyncExternalStore(subscribe, () => (question ? questions.get(question) : questions.initial()), questions.initial);
  const [before, setBefore] = useState<Before<Q, Read<T>> | null>(null);
  if (keep && question && answer.value !== null && before?.value !== answer.value) setBefore({ question, value: answer.value });
  const { ready, failed, busy, value } = drawn(question, answer, before);
  return { ready, failed, busy, now: value?.now ?? 0, value: value?.value ?? null, viewsMeasured: value?.viewsMeasured ?? false, viewsFailed: false, withheld: never };
}

type Everybody = ReturnType<typeof useCustomers>;

/** The same from every customer; nothing is counted before they are there. */
function useCounted<T>({ ready, failed, now, viewsMeasured, viewsFailed, withheld }: Everybody, value: T | null): Shown<T> {
  return { ready, failed, busy: false, now, value: ready ? value : null, viewsMeasured, viewsFailed, withheld };
}

// ── The list, a page at a time ──────────────────────────────────────────────────────────────────

type Listed = Omit<CustomerQuery, "page">;
type ListQuestion = Asking & CustomerQuery;

/** As much of a search as the database looks at. */
const SEARCH_LENGTH = 80;
const wanted = ({ search, plans, statuses, country, sort }: Listed) => ({ search_text: search, plans: [...plans], statuses: [...statuses], place: country, sort, size: PAGE_SIZE });

const lists = liveQuestions(async ({ account: _account, page, ...query }: ListQuestion): Promise<Read<CustomersPage>> => {
  const answer = await askConsole("admin_customers_page", { ...wanted(query), page });
  return { now: momentOf(answer), viewsMeasured: fieldsOf(answer).viewsMeasured === true, value: customersPageFrom(answer) };
});

/**
 * One page of the customers, with their rewards from the invite program. The database is asked once the typing rests;
 * until then the rows shown stay (`busy`). `proForLife`: how many have it, whatever the filters.
 */
export function useCustomersPage(query: CustomerQuery): Shown<CustomersPage> & { rewards: Rewards; proForLife: number } {
  const listed = useListed();
  const all = useCustomers(listed);
  const search = query.search.trim().slice(0, SEARCH_LENGTH);
  const typing = useSettled(search) !== search;
  const wish = JSON.stringify({ ...query, search });
  const [rested, setRested] = useState(wish);
  if (!typing && rested !== wish) setRested(wish);
  const asked = useAsked(lists, listed ? null : (JSON.parse(typing ? rested : wish) as CustomerQuery));
  const same = useSame(query);
  const counted = useCounted(all, useMemo(() => customersPage(all.customers, same, all.now), [all.customers, all.now, same]));
  const { queue, status: rewards } = useReferralQueue();
  const { value, busy, ...shown } = listed ? counted : asked;
  return {
    ...shown,
    busy: busy || (!listed && shown.ready && typing),
    value: useMemo(() => value && { ...value, rows: withRewards(value.rows, queue.rewards) }, [value, queue.rewards]),
    rewards,
    proForLife: queue.rewards.filter((reward) => reward.kind === "pro_for_life" && !reward.revokedAt).length,
  };
}

/** How many customers one read of the file brings, and before which id it starts. */
const EXPORT_ROWS = 100;
const BEFORE_ALL = "00000000-0000-0000-0000-000000000000";

export interface CustomersExport {
  rows: Customer[];
  now: number;
  viewsMeasured: boolean;
}

/**
 * Everybody a search and the filters leave, for the CSV file; null when one read failed: half a list is no file. Read by
 * id, not by place, so that nobody is missing or there twice when customers come and go meanwhile; the order is put on
 * here.
 */
export function useCustomersExport(): (query: Listed) => Promise<CustomersExport | null> {
  const listed = useListed();
  const all = useCustomers(listed);
  return async (query) => {
    if (listed) return all.ready && !all.failed ? { rows: customersSorted(customersFound(all.customers, query), query.sort, all.now), now: all.now, viewsMeasured: all.viewsMeasured } : null;
    try {
      const rows: Customer[] = [];
      for (let after = BEFORE_ALL; ; ) {
        const answer = await askConsole("admin_customers_page", { ...wanted({ ...query, search: query.search.trim().slice(0, SEARCH_LENGTH) }), size: EXPORT_ROWS, after });
        const { rows: some, viewsMeasured } = fieldsOf(answer);
        const read = listOf(some, customerOf);
        rows.push(...read);
        const last = read.at(-1)?.id ?? "";
        if (read.length < EXPORT_ROWS) {
          const now = momentOf(answer);
          return { rows: customersSorted(rows, query.sort, now), now, viewsMeasured: viewsMeasured === true };
        }
        // Always further on: an answer that does not move would never end.
        if (last <= after) return null;
        after = last;
      }
    } catch {
      return null;
    }
  };
}

// ── One customer ────────────────────────────────────────────────────────────────────────────────

type PersonQuestion = Asking & { id: string };
/** What an id looks like: the database refuses anything else, and nobody has it. */
const ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

const people = liveQuestions(async ({ id }: PersonQuestion): Promise<Read<Customer | "none">> => {
  const answer = await askConsole("admin_customer", { target: id });
  const { customer, viewsMeasured } = fieldsOf(answer);
  return { now: momentOf(answer), viewsMeasured: viewsMeasured === true, value: customer === null ? "none" : customerOf(customer) };
});

/** Everything about one customer; "none" when nobody has this id. `signedOut`: their devices without an open session. */
export function useCustomer(id: string): Shown<Customer | "none"> & { signedOut: readonly string[]; rewards: Rewards } {
  const listed = useListed();
  const all = useCustomers(listed);
  const possible = ID.test(id);
  const asked = useAsked(people, listed || !possible ? null : { id }, false);
  const counted = useCounted<Customer | "none">(all, all.customers.find((customer) => customer.id === id) ?? "none");
  const { queue, status: rewards } = useReferralQueue();
  const { value, ...shown } = listed ? counted : possible ? asked : { ...asked, ready: true, value: "none" as const };
  const customer = value === null || value === "none" ? null : value;
  return {
    ...shown,
    value: useMemo(() => (customer ? (withRewards([customer], queue.rewards)[0] ?? customer) : value), [customer, value, queue.rewards]),
    signedOut: listed ? all.signedOut(id) : customer ? closedDevices(customer) : [],
    rewards,
  };
}

const knownOf = (answer: unknown): KnownCustomer => {
  const { id, name, username, status } = fieldsOf(answer);
  return { id: textOf(id), name: textOf(name), username: textOf(username), status: textOf(status) as KnownCustomer["status"] };
};

const known = liveQuestions(async ({ id }: PersonQuestion): Promise<Read<KnownCustomer | "none">> => {
  const answer = await askConsole("admin_customer_lookup", { target: id });
  return { now: Date.now(), viewsMeasured: false, value: answer === null ? "none" : knownOf(answer) };
});

/** Who a booking belongs to; null while it is not known, and when nobody has this id. `id` null asks nothing. */
export function useKnownCustomer(id: string | null): { ready: boolean; failed: boolean; now: number; customer: KnownCustomer | null } {
  const listed = useListed();
  const all = useCustomers(listed);
  const asked = useAsked(known, listed || id === null ? null : { id }, false);
  const { ready, failed, now, value } = listed ? { ...all, value: all.customers.find((customer) => customer.id === id) ?? null } : asked;
  return { ready, failed, now, customer: value === "none" ? null : value };
}

/** How long somebody waits for an answer before it counts as not readable. */
const LOOKUP_WAIT = 30_000;

function inTime<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("console: too late")), LOOKUP_WAIT);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/**
 * Looks one customer up by the address of their page, for a member who types it. "none": nobody has it; null: it could
 * not be read, and nobody can say then that somebody does not exist.
 */
export function useCustomerLookup(): (page: string) => Promise<KnownCustomer | "none" | null> {
  const listed = useListed();
  const { ask } = useCustomers(listed);
  return async (page) => {
    if (!listed) {
      try {
        const answer = await inTime(askConsole("admin_customer_lookup", { page_name: page }));
        return answer === null ? "none" : knownOf(answer);
      } catch {
        // The function itself is missing: the list knows them too.
        if (!listMode.get()) return null;
      }
    }
    const everybody = await ask();
    return everybody && (everybody.find((customer) => customer.username === page) ?? "none");
  };
}

// ── The figures ─────────────────────────────────────────────────────────────────────────────────

type FiguresQuestion = Asking & { range: number; months: number };

const figures = liveQuestions(async ({ range, months }: FiguresQuestion): Promise<Read<Figures>> => {
  const answer = await askConsole("admin_overview", { range_days: range, months });
  return { now: momentOf(answer), viewsMeasured: fieldsOf(fieldsOf(answer).views).measured === true, value: figuresFrom(answer) };
});

/** The figures of Overview and Subscriptions: compared with `range` days ago, money for `months` months. */
export function useFigures({ range, months }: { range: number; months: number }): Shown<Figures> {
  const listed = useListed();
  const all = useCustomers(listed);
  const asked = useAsked(figures, listed ? null : { range, months });
  const { ready, customers, blockedIps, now } = all;
  const counted = useCounted(all, useMemo(() => (ready ? figuresOf(customers, blockedIps, now, range, months) : null), [ready, customers, blockedIps, now, range, months]));
  return listed ? counted : asked;
}

const analytics = liveQuestions(async (_question: Asking): Promise<Read<AnalyticsFigures>> => {
  const answer = await askConsole("admin_analytics", {});
  return { now: momentOf(answer), viewsMeasured: fieldsOf(fieldsOf(answer).views).measured === true, value: analyticsFrom(answer) };
});

/** The figures of Analytics. */
export function useAnalytics(): Shown<AnalyticsFigures> {
  const listed = useListed();
  const all = useCustomers(listed);
  const asked = useAsked(analytics, listed ? null : {});
  const { ready, customers, now } = all;
  const counted = useCounted(all, useMemo(() => (ready ? analyticsOf(customers, now) : null), [ready, customers, now]));
  return listed ? counted : asked;
}

// ── Sign-ins and blocked addresses ──────────────────────────────────────────────────────────────

type LogQuestion = Asking & { pane: LogPane; page: number };

const log = liveQuestions(async ({ pane, page }: LogQuestion): Promise<Read<SignInsPage>> => {
  const answer = await askConsole("admin_sign_ins_page", { pane, page, size: PAGE_SIZE });
  return { now: momentOf(answer), viewsMeasured: false, value: signInsPageFrom(answer) };
});

/** One page of the sign-in log, with the counts of its panes and of the tiles above it. */
export function useSignInsPage({ pane, page }: { pane: LogPane; page: number }): Shown<SignInsPage> {
  const listed = useListed();
  const all = useCustomers(listed);
  const asked = useAsked(log, listed ? null : { pane, page });
  const { ready, customers, blockedIps, now } = all;
  const counted = useCounted(all, useMemo(() => (ready ? signInsPage(customers, blockedIps, { pane, page }, now) : null), [ready, customers, blockedIps, pane, page, now]));
  return listed ? counted : asked;
}

const blocked = liveQuestions(async (_question: Asking): Promise<Read<BlockedIp[]>> => {
  const { data, error } = await browserSupabase().rpc("admin_blocked_ips");
  const read = (value: unknown): Read<BlockedIp[]> => ({ now: Date.now(), viewsMeasured: false, value: listOf(value, (row) => (textOf(fieldsOf(row).ip), row as BlockedIp)) });
  // Not for this role: an answer, and nothing is shown of it.
  if (error?.code === FORBIDDEN && mfaRefusal(error) === null) return read([]);
  if (error) throw refused("admin_blocked_ips", error);
  return read(data ?? []);
});
const NO_IPS: BlockedIp[] = [];

/** The addresses nobody can sign in from; none for a role that may not see them. */
export function useBlockedIps(): { ready: boolean; failed: boolean; list: BlockedIp[] } {
  const listed = useListed();
  const all = useCustomers(listed);
  const { ready, failed, value } = useAsked(blocked, listed ? null : {});
  return listed ? { ready: all.ready, failed: all.failed, list: all.blockedIps } : { ready, failed, list: value ?? NO_IPS };
}
