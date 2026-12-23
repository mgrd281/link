import type { LoginEvent } from "@/features/account/types";

import { PAGE_SIZE } from "../format";

import { daysAgo, monthlyRevenue, riskFlags, type Customer, type Plan, type RiskFlag, type Sort, type Status } from "./model";
import type { BlockedIp } from "./overrides";

/**
 * One page of the customers and of the sign-in log, two ways to it: counted here from every customer (the demo, and a
 * database without 20261230100000_console_reads.sql), or read from the database's answer, which follows the same rules
 * (`admin_customers_page`, `admin_sign_ins_page`). Pure, and not part of a screen: queries.ts fetches it when it asks.
 */

export interface CustomerQuery {
  search: string;
  /** None: whatever the plan; the same for the states. */
  plans: readonly Plan[];
  statuses: readonly Status[];
  /** "" for every country. */
  country: string;
  /** "started" (the newest plan first) is the subscriptions' own. */
  sort: Sort | "started";
  page: number;
}

export interface CustomersPage {
  rows: Customer[];
  /** All that the search and the filters leave. */
  total: number;
  /** The page given: one past the end is the last one. */
  page: number;
  /** The countries of all customers, whatever the filters. */
  countries: string[];
}

/** A customer as Bookings needs them: who, and the address of their page. */
export type KnownCustomer = Pick<Customer, "id" | "name" | "username" | "status">;

export type LogPane = "all" | "failed" | "risky";

export interface SignInRow {
  login: LoginEvent;
  customer: Pick<Customer, "id" | "name">;
  flags: RiskFlag[];
}

export interface SignInsPage {
  rows: SignInRow[];
  total: number;
  page: number;
  counts: Record<LogPane, number>;
  /** The last 24 hours; new devices of the last seven days. */
  figures: { signIns: number; failed: number; burst: boolean; newDevices: number };
}

// ── Counted here ────────────────────────────────────────────────────────────────────────────────

const matchesStatus = (customer: Customer, status: Status) => {
  if (status === "suspended") return customer.status === "suspended";
  if (status === "device") return customer.source === "device";
  return customer.subscription.status === status;
};

/** The customers a search and the filters leave. */
export function customersFound(customers: readonly Customer[], { search, plans, statuses, country }: Omit<CustomerQuery, "sort" | "page">): Customer[] {
  const needle = search.trim().toLowerCase();
  return customers.filter(
    (customer) =>
      (plans.length === 0 || plans.includes(customer.subscription.plan)) &&
      (statuses.length === 0 || statuses.some((status) => matchesStatus(customer, status))) &&
      (!country || customer.country === country) &&
      (!needle ||
        customer.name.toLowerCase().includes(needle) ||
        (customer.email ?? "").includes(needle) ||
        customer.username.includes(needle) ||
        customer.logins.some((login) => login.ip.startsWith(needle))),
  );
}

/** Where nobody counts views they are 0 for everybody, so an order by them is the newest first. */
export function customersSorted(customers: readonly Customer[], sort: CustomerQuery["sort"], now: number): Customer[] {
  const newest = (a: Customer, b: Customer) => b.createdAt.localeCompare(a.createdAt);
  const by: Record<CustomerQuery["sort"], (a: Customer, b: Customer) => number> = {
    newest,
    lastSeen: (a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt),
    revenue: (a, b) => monthlyRevenue(b, now) - monthlyRevenue(a, now) || newest(a, b),
    views: (a, b) => b.usage.views30 - a.usage.views30 || newest(a, b),
    started: (a, b) => (b.subscription.startedAt ?? "").localeCompare(a.subscription.startedAt ?? ""),
  };
  return [...customers].sort(by[sort]);
}

/** The page of a list, and which one it is: past the end it is the last one. */
function cut<T>(list: readonly T[], page: number): { rows: T[]; total: number; page: number } {
  const given = Math.max(0, Math.min(page, Math.ceil(list.length / PAGE_SIZE) - 1));
  return { rows: list.slice(given * PAGE_SIZE, (given + 1) * PAGE_SIZE), total: list.length, page: given };
}

export function customersPage(customers: readonly Customer[], query: CustomerQuery, now: number): CustomersPage {
  return {
    ...cut(customersSorted(customersFound(customers, query), query.sort, now), query.page),
    countries: [...new Set(customers.map((customer) => customer.country).filter(Boolean))],
  };
}

export function signInsPage(customers: readonly Customer[], blocked: readonly Pick<BlockedIp, "ip">[], { pane, page }: { pane: LogPane; page: number }, now: number): SignInsPage {
  const ips = new Set(blocked.map((entry) => entry.ip));
  const all = customers
    .flatMap((customer) => customer.logins.map((login): SignInRow => ({ login, customer, flags: riskFlags(login, customer.logins, ips) })))
    .sort((a, b) => b.login.at.localeCompare(a.login.at));
  const lists: Record<LogPane, SignInRow[]> = {
    all,
    failed: all.filter((row) => row.login.result === "failed"),
    risky: all.filter((row) => row.flags.length > 0),
  };
  const day = all.filter((row) => daysAgo(now, row.login.at) <= 1);
  return {
    ...cut(lists[pane], page),
    counts: { all: all.length, failed: lists.failed.length, risky: lists.risky.length },
    figures: {
      signIns: day.filter((row) => row.login.result === "success").length,
      failed: day.filter((row) => row.login.result === "failed").length,
      burst: day.some((row) => row.flags.includes("failed-burst")),
      newDevices: all.filter((row) => daysAgo(now, row.login.at) <= 7 && row.flags.includes("new-device")).length,
    },
  };
}

// ── Read from an answer of the database ─────────────────────────────────────────────────────────

/**
 * An answer that is not what this console knows is a read that failed: half of it is never shown as the whole. Each
 * reader below throws then.
 */
const unreadable = () => new Error("console: an answer that cannot be read");

export function fieldsOf(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw unreadable();
  return value as Record<string, unknown>;
}
export function listOf<T>(value: unknown, read: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) throw unreadable();
  return value.map((item) => read(item));
}
export function numberOf(value: unknown): number {
  if (typeof value !== "number") throw unreadable();
  return value;
}
export function textOf(value: unknown): string {
  if (typeof value !== "string") throw unreadable();
  return value;
}
/** When the database answered: from it, not from this browser's clock, the screen says how long ago something was. */
export function momentOf(answer: unknown): number {
  const now = Date.parse(textOf(fieldsOf(answer).now));
  if (Number.isNaN(now)) throw unreadable();
  return now;
}

/** One customer as the database gives them; whose shape it is stands in console_reads.test.sql. */
export function customerOf(row: unknown): Customer {
  const { id, name, username, createdAt, lastSeenAt, subscription, usage, logins, notes } = fieldsOf(row);
  for (const text of [id, name, username, createdAt, lastSeenAt]) textOf(text);
  textOf(fieldsOf(subscription).plan);
  numberOf(fieldsOf(usage).views30);
  if (!Array.isArray(logins) || !Array.isArray(notes)) throw unreadable();
  return { ...(row as Omit<Customer, "source">), source: "live" };
}

/** `admin_customer_lookup`: who has this page or this id. */
export function knownFrom(answer: unknown): KnownCustomer {
  const { id, name, username, status } = fieldsOf(answer);
  return { id: textOf(id), name: textOf(name), username: textOf(username), status: textOf(status) as KnownCustomer["status"] };
}

/** `admin_customers_page` without `after`. */
export function customersPageFrom(answer: unknown): CustomersPage {
  const { rows, total, page, countries } = fieldsOf(answer);
  return { rows: listOf(rows, customerOf), total: numberOf(total), page: numberOf(page), countries: listOf(countries, textOf) };
}

/** `admin_sign_ins_page`. */
export function signInsPageFrom(answer: unknown): SignInsPage {
  const { rows, total, page, counts, figures } = fieldsOf(answer);
  const count = fieldsOf(counts);
  const figure = fieldsOf(figures);
  return {
    rows: listOf(rows, (row) => {
      const { login, customer, flags } = fieldsOf(row);
      const { id, at, ip, device } = fieldsOf(login);
      for (const text of [id, at, ip]) textOf(text);
      fieldsOf(device);
      const { id: whose, name } = fieldsOf(customer);
      return { login: login as LoginEvent, customer: { id: textOf(whose), name: textOf(name) }, flags: listOf(flags, textOf) as RiskFlag[] };
    }),
    total: numberOf(total),
    page: numberOf(page),
    counts: { all: numberOf(count.all), failed: numberOf(count.failed), risky: numberOf(count.risky) },
    figures: { signIns: numberOf(figure.signIns), failed: numberOf(figure.failed), burst: figure.burst === true, newDevices: numberOf(figure.newDevices) },
  };
}
