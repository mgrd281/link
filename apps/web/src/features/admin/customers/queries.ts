"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { useReferralQueue } from "@/features/referrals/team";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";

import { PAGE_SIZE } from "../format";
import { FORBIDDEN, inTime, liveStore, useLiveTeam, withTeam } from "../live";
import { mfaRefusal } from "../mfa/answers";
import { useSettled } from "../settled";
import type { Role } from "../types";

import { closedDevices, useCustomers } from "./data";
import type * as FigureRules from "./figures";
import type { AnalyticsFigures, Figures } from "./figures";
import { hasProForLife, withRewards, type Customer } from "./model";
import type { BlockedIp } from "./overrides";
import type * as PageRules from "./pages";
import type { CustomerQuery, CustomersPage, KnownCustomer, LogPane, SignInsPage } from "./pages";
import { askConsole, drawn, listMode, liveQuestions, refused, type Answer, type Before } from "./questions";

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
  /** What is on its way is another page of the list shown. */
  turning: boolean;
  /** When these figures (`last`) were counted, by the clock that counted them; 0 while there are none. */
  now: number;
  value: T | null;
  /** The last answer, also where the one asked for could not be read: for what a screen shows whatever was asked. */
  last: T | null;
  /** Whether views and clicks are numbers, else "not measured yet". */
  viewsMeasured: boolean;
  /** The views are there but could not be read; only where they are read apart from the customers. */
  viewsFailed: boolean;
  /** An old database gives this role no figures (access.ts). */
  withheld: (role: Role) => boolean;
}

/** Whether the rewards of the invite program are known: they are read apart from the customers and may fail alone. */
export type Rewards = "loading" | "ready" | "error";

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
/** `liveQuestions`, as a hook looks at it. */
interface Questions<Q, T> {
  subscribe: (question: Q, listener: () => void) => () => void;
  get: (question: Q) => Answer<Read<T>>;
  initial: () => Answer<Read<T>>;
}

/** Always built in this order: questions are the same when their words are. */
const questionOf = <Q extends Asking>(wish: Omit<Q, "account">, { account }: Pick<Asking, "account">): Q => ({ ...wish, account }) as Q;

/** The answer to a question. `wish` null asks nothing; `keep` false never shows what was there before (another person). */
function useAsked<Q extends Asking, T>(questions: Questions<Q, T>, wish: Omit<Q, "account"> | null, keep = true): Shown<T> {
  const member = useMember();
  const question = useSame(member && wish ? questionOf<Q>(wish, member) : null);
  const subscribe = useCallback((listener: () => void) => (question ? questions.subscribe(question, listener) : () => undefined), [questions, question]);
  const answer = useSyncExternalStore(subscribe, () => (question ? questions.get(question) : questions.initial()), questions.initial);
  const [before, setBefore] = useState<Before<Q, Read<T>> | null>(null);
  if (keep && question && answer.value !== null && before?.value !== answer.value) setBefore({ question, value: answer.value });
  const { value, last, ...state } = drawn(question, answer, before);
  return { ...state, now: last?.now ?? 0, value: value?.value ?? null, last: last?.value ?? null, viewsMeasured: value?.viewsMeasured ?? false, viewsFailed: false, withheld: never };
}

// ── The rules behind an answer ──────────────────────────────────────────────────────────────────

/*
 * pages.ts and figures.ts read an answer, or count the same from every customer. They are fetched beside the first
 * question, not with the screen: what the console loads first is no more than the way to ask.
 */
const pageRules = () => import("./pages");
const figureRules = () => import("./figures");

type Counting = typeof PageRules & typeof FigureRules;
const counting = liveStore<Answer<Counting>>({ value: null, failed: false }, async (shown) => {
  if (shown.value) return shown;
  try {
    const [pages, figures] = await Promise.all([pageRules(), figureRules()]);
    return { value: { ...pages, ...figures }, failed: false };
  } catch {
    return { value: null, failed: true };
  }
});
// "Neu laden" fetches them again where that failed; there is nothing to forget about anybody.
withTeam({ refresh: () => (counting.get().failed ? counting.refresh() : Promise.resolve()), forget: () => undefined });

const nothing = () => () => undefined;
/** What counts from every customer; fetched only where the screens do (`listed`). */
const useCounting = (listed: boolean): Answer<Counting> => useSyncExternalStore(listed ? counting.subscribe : nothing, counting.get, counting.initial);

type Everybody = ReturnType<typeof useCustomers>;

/** The same from every customer; nothing is there before they are, and what counts them (null: nothing to count). */
function useCounted<T>(all: Everybody, rules: Answer<Counting> | null, value: T | null): Shown<T> {
  const { now, viewsMeasured, viewsFailed, withheld } = all;
  const ready = all.ready && rules?.value !== null;
  const shown = ready ? value : null;
  return { ready, failed: all.failed || rules?.failed === true, busy: false, turning: false, now, value: shown, last: shown, viewsMeasured, viewsFailed, withheld };
}

// ── The list, a page at a time ──────────────────────────────────────────────────────────────────

type Listed = Omit<CustomerQuery, "page">;
type ListQuestion = Asking & CustomerQuery;

/** As much of a search as the database looks at: whole characters, for half of an emoji is no text it could read. */
const SEARCH_LENGTH = 80;
const searched = (text: string) => Array.from(text.trim()).slice(0, SEARCH_LENGTH).join("");
/** How long a list is, by an answer that holds one page of it. */
const totalOf = ({ value }: Read<{ total: number }>) => value.total;
const wanted = ({ search, plans, statuses, country, sort }: Listed) => ({ search_text: search, plans: [...plans], statuses: [...statuses], place: country, sort, size: PAGE_SIZE });

const lists = liveQuestions(async ({ account: _account, page, ...query }: ListQuestion): Promise<Read<CustomersPage>> => {
  const [answer, { customersPageFrom, fieldsOf, momentOf }] = await Promise.all([askConsole("admin_customers_page", { ...wanted(query), page }), pageRules()]);
  return { now: momentOf(answer), viewsMeasured: fieldsOf(answer).viewsMeasured === true, value: customersPageFrom(answer) };
}, totalOf);

/**
 * One page of the customers, with their rewards from the invite program. The database is asked once the typing rests;
 * until then the rows shown stay (`busy`). `proForLife`: how many have it, whatever the filters; a sample customer's reward
 * is on the customer, a real one's in the queue.
 */
export function useCustomersPage(query: CustomerQuery): Shown<CustomersPage> & { rewards: Rewards; proForLife: number } {
  const listed = useListed();
  const all = useCustomers(listed);
  const search = searched(query.search);
  const typing = useSettled(search) !== search;
  const wish = JSON.stringify({ ...query, search });
  const [rested, setRested] = useState(wish);
  if (!typing && rested !== wish) setRested(wish);
  const asked = useAsked(lists, listed ? null : (JSON.parse(typing ? rested : wish) as CustomerQuery));
  const same = useSame(query);
  const rules = useCounting(listed);
  const counted = useCounted(all, rules, useMemo(() => rules.value?.customersPage(all.customers, same, all.now) ?? null, [rules, all.customers, all.now, same]));
  const { queue, status: rewards } = useReferralQueue();
  const { value, busy, ...shown } = listed ? counted : asked;
  return {
    ...shown,
    busy: busy || (!listed && shown.ready && typing),
    value: useMemo(() => value && { ...value, rows: withRewards(value.rows, queue.rewards) }, [value, queue.rewards]),
    rewards,
    proForLife: useMemo(
      () => (listed ? withRewards(all.customers, queue.rewards).filter(hasProForLife) : queue.rewards.filter((reward) => reward.kind === "pro_for_life" && !reward.revokedAt)).length,
      [listed, all.customers, queue.rewards],
    ),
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
    try {
      const { customerOf, customersFound, customersSorted, fieldsOf, listOf, momentOf } = await pageRules();
      if (listed) return all.ready && !all.failed ? { rows: customersSorted(customersFound(all.customers, query), query.sort, all.now), now: all.now, viewsMeasured: all.viewsMeasured } : null;
      const rows: Customer[] = [];
      for (let after = BEFORE_ALL; ; ) {
        const answer = await inTime(askConsole("admin_customers_page", { ...wanted({ ...query, search: searched(query.search) }), size: EXPORT_ROWS, after }));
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
  const [answer, { customerOf, fieldsOf, momentOf }] = await Promise.all([askConsole("admin_customer", { target: id }), pageRules()]);
  const { customer, viewsMeasured } = fieldsOf(answer);
  return { now: momentOf(answer), viewsMeasured: viewsMeasured === true, value: customer === null ? "none" : customerOf(customer) };
});

/** Everything about one customer; "none" when nobody has this id. `signedOut`: their devices without an open session. */
export function useCustomer(id: string): Shown<Customer | "none"> & { signedOut: readonly string[]; rewards: Rewards } {
  const listed = useListed();
  const all = useCustomers(listed);
  const possible = ID.test(id);
  const asked = useAsked(people, listed || !possible ? null : { id }, false);
  const counted = useCounted<Customer | "none">(all, null, all.customers.find((customer) => customer.id === id) ?? "none");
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

/** Who has this id, or this page; "none" when nobody has. */
async function lookUp(who: { target: string } | { page_name: string }): Promise<KnownCustomer | "none"> {
  const [answer, { knownFrom }] = await Promise.all([askConsole("admin_customer_lookup", who), pageRules()]);
  return answer === null ? "none" : knownFrom(answer);
}

const knownNow = (value: KnownCustomer | "none"): Read<KnownCustomer | "none"> => ({ value, now: Date.now(), viewsMeasured: false });
const known = liveQuestions(async ({ id }: PersonQuestion) => knownNow(await lookUp({ target: id })));

/** Who a booking belongs to; null while it is not known, and when nobody has this id. `id` null asks nothing. */
export function useKnownCustomer(id: string | null): { ready: boolean; failed: boolean; now: number; customer: KnownCustomer | null } {
  const listed = useListed();
  const all = useCustomers(listed);
  const asked = useAsked(known, listed || id === null ? null : { id }, false);
  const { ready, failed, now, value } = listed ? { ...all, value: all.customers.find((customer) => customer.id === id) ?? null } : asked;
  return { ready, failed, now, customer: value === "none" ? null : value };
}

/**
 * Looks one customer up by the address of their page, for a member who types it. "none": nobody has it; null: it could
 * not be read, and nobody can say then that somebody does not exist. Whom it finds `useKnownCustomer` knows from then on,
 * without a second question.
 */
export function useCustomerLookup(): (page: string) => Promise<KnownCustomer | "none" | null> {
  const listed = useListed();
  const member = useMember();
  const { ask } = useCustomers(listed);
  return async (page) => {
    if (!listed) {
      try {
        const found = await inTime(lookUp({ page_name: page }));
        if (found !== "none" && member) known.put(questionOf({ id: found.id }, member), knownNow(found));
        return found;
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
  const [answer, { fieldsOf, momentOf }, { figuresFrom }] = await Promise.all([askConsole("admin_overview", { range_days: range, months }), pageRules(), figureRules()]);
  return { now: momentOf(answer), viewsMeasured: fieldsOf(fieldsOf(answer).views).measured === true, value: figuresFrom(answer) };
});

/** The figures of Overview and Subscriptions: compared with `range` days ago, money for `months` months. */
export function useFigures({ range, months }: { range: number; months: number }): Shown<Figures> {
  const listed = useListed();
  const all = useCustomers(listed);
  const asked = useAsked(figures, listed ? null : { range, months });
  const { ready, customers, blockedIps, now } = all;
  const rules = useCounting(listed);
  const counted = useCounted(
    all,
    rules,
    useMemo(() => (ready && rules.value ? rules.value.figuresOf(customers, blockedIps, now, range, months) : null), [ready, rules, customers, blockedIps, now, range, months]),
  );
  return listed ? counted : asked;
}

const analytics = liveQuestions(async (_question: Asking): Promise<Read<AnalyticsFigures>> => {
  const [answer, { fieldsOf, momentOf }, { analyticsFrom }] = await Promise.all([askConsole("admin_analytics", {}), pageRules(), figureRules()]);
  return { now: momentOf(answer), viewsMeasured: fieldsOf(fieldsOf(answer).views).measured === true, value: analyticsFrom(answer) };
});

/** The figures of Analytics. */
export function useAnalytics(): Shown<AnalyticsFigures> {
  const listed = useListed();
  const all = useCustomers(listed);
  const asked = useAsked(analytics, listed ? null : {});
  const { ready, customers, now } = all;
  const rules = useCounting(listed);
  const counted = useCounted(all, rules, useMemo(() => (ready && rules.value ? rules.value.analyticsOf(customers, now) : null), [ready, rules, customers, now]));
  return listed ? counted : asked;
}

// ── Sign-ins and blocked addresses ──────────────────────────────────────────────────────────────

type LogQuestion = Asking & { pane: LogPane; page: number };

const log = liveQuestions(async ({ pane, page }: LogQuestion): Promise<Read<SignInsPage>> => {
  const [answer, { momentOf, signInsPageFrom }] = await Promise.all([askConsole("admin_sign_ins_page", { pane, page, size: PAGE_SIZE }), pageRules()]);
  return { now: momentOf(answer), viewsMeasured: false, value: signInsPageFrom(answer) };
}, totalOf);

/** One page of the sign-in log, with the counts of its panes and of the tiles above it. */
export function useSignInsPage({ pane, page }: { pane: LogPane; page: number }): Shown<SignInsPage> {
  const listed = useListed();
  const all = useCustomers(listed);
  const asked = useAsked(log, listed ? null : { pane, page });
  const { ready, customers, blockedIps, now } = all;
  const rules = useCounting(listed);
  const counted = useCounted(
    all,
    rules,
    useMemo(() => (ready && rules.value ? rules.value.signInsPage(customers, blockedIps, { pane, page }, now) : null), [ready, rules, customers, blockedIps, pane, page, now]),
  );
  return listed ? counted : asked;
}

const blocked = liveQuestions(async (_question: Asking): Promise<Read<BlockedIp[]>> => {
  const [{ data, error }, { fieldsOf, listOf, textOf }] = await Promise.all([browserSupabase().rpc("admin_blocked_ips"), pageRules()]);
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
