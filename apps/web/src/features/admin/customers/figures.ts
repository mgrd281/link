import { DAY, daysAgo, PLAN_PRICE, riskFlags, SUBSCRIPTION_STATUSES, type Customer, type SubscriptionStatus } from "./model";
import type { BlockedIp } from "./overrides";
import { customerOf, fieldsOf, listOf, numberOf, textOf } from "./pages";
import { cohorts, funnel, kpis, lastDevice, mrrByMonth, shares, signupsPerDay, visitedCount, type DayCount, type Kpis, type Share } from "./stats";
import { kpiTrends, revenueThisMonth, trend, type KpiTrends, type OrderMoney, type Trend } from "./trends";

/**
 * The figures of Overview, Subscriptions and Analytics in one shape, two ways to it: counted here from every customer
 * (the demo, and a database without 20261230100000_console_reads.sql), or read from the database's own count
 * (`admin_overview`, `admin_analytics`), which follows the rules of stats.ts and trends.ts. The database says how many
 * pay; what that is in money is worked out here, from the one price list. Pure.
 */

export interface Figures {
  numbers: Pick<Kpis, "customers" | "active7" | "suspended" | "trialing" | "pastDue" | "views">;
  trends: KpiTrends;
  /** One per day of the range, oldest first. */
  signups: DayCount[];
  /** Oldest first, the last one now; empty for who may not see money. */
  mrrMonths: DayCount[];
  /** Cents of the paid invoices of each of these months. */
  invoiceMonths: number[];
  /** The same of last month, as far into it as now is into this one. */
  invoicesBefore: number;
  /** The Pro plans, and how many are in each state. */
  states: Record<"pro" | SubscriptionStatus, number>;
  /** Trials that end within three days. */
  trialsEnding: number;
  /** Customers with an odd sign-in in the last 24 hours; null for who may not see sign-ins. */
  risky: number | null;
  /** Every key, largest first: the screen folds them (`foldShares`). */
  countries: Share[];
  devices: Share[];
  newest: Customer[];
}

export type Cohort = ReturnType<typeof cohorts>[number];

export interface AnalyticsFigures {
  customers: number;
  weeks: DayCount[];
  funnel: Share[];
  cohorts: Cohort[];
  countries: Share[];
  kinds: Share[];
  templates: Share[];
  languages: Share[];
  systems: Share[];
  browsers: Share[];
  views: number;
  clicks: number;
  /** Customers whose page had visitors. */
  visited: number;
}

/** How soon a trial ends to be listed under "Braucht Aufmerksamkeit" (the database: 72 hours). */
export const TRIAL_DAYS = 3;
const NEWEST = 5;
const WEEKS = 12;
const COHORTS = 8;

// ── Counted here ────────────────────────────────────────────────────────────────────────────────

export function figuresOf(customers: readonly Customer[], blocked: readonly Pick<BlockedIp, "ip">[], now: number, rangeDays: number, months: number): Figures {
  const ips = new Set(blocked.map((entry) => entry.ip));
  const plans = customers.filter((customer) => customer.subscription.plan !== "free");
  const inState = (status: SubscriptionStatus) => plans.filter((customer) => customer.subscription.status === status).length;
  const revenue = revenueThisMonth(customers, [], now, months);
  return {
    numbers: kpis(customers, now, rangeDays),
    trends: kpiTrends(customers, now, rangeDays),
    signups: signupsPerDay(customers, now, rangeDays),
    mrrMonths: mrrByMonth(customers, now, months),
    invoiceMonths: revenue.series,
    invoicesBefore: revenue.previous,
    states: { pro: plans.length, active: inState("active"), trialing: inState("trialing"), past_due: inState("past_due"), canceled: inState("canceled") },
    trialsEnding: customers.filter(({ subscription: { status, trialEndsAt } }) => status === "trialing" && trialEndsAt && daysAgo(now, trialEndsAt) >= -TRIAL_DAYS).length,
    risky: customers.filter(({ logins }) => logins.some((login) => daysAgo(now, login.at) <= 1 && riskFlags(login, logins, ips).length > 0)).length,
    countries: shares(customers.map((customer) => customer.country || "unknown"), Infinity),
    devices: shares(customers.flatMap((customer) => lastDevice(customer)?.type ?? []), Infinity),
    newest: [...customers].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, NEWEST),
  };
}

export function analyticsOf(customers: readonly Customer[], now: number): AnalyticsFigures {
  const days = signupsPerDay(customers, now, WEEKS * 7);
  const every = (values: readonly string[]) => shares(values, Infinity);
  const sum = (value: (usage: Customer["usage"]) => number) => customers.reduce((all, { usage }) => all + value(usage), 0);
  return {
    customers: customers.length,
    weeks: Array.from({ length: WEEKS }, (_, week) => {
      const slice = days.slice(week * 7, week * 7 + 7);
      return { date: slice[0]?.date ?? new Date(now - (WEEKS - week) * 7 * DAY).toISOString(), value: slice.reduce((all, day) => all + day.value, 0) };
    }),
    funnel: funnel(customers),
    cohorts: cohorts(customers, now, COHORTS),
    countries: every(customers.map((customer) => customer.country || "unknown")),
    kinds: every(customers.map((customer) => customer.usage.kind)),
    templates: every(customers.map((customer) => customer.usage.template || "none")),
    languages: every(customers.map((customer) => customer.locale)),
    systems: every(customers.flatMap((customer) => lastDevice(customer)?.os ?? [])),
    browsers: every(customers.flatMap((customer) => lastDevice(customer)?.browser ?? [])),
    views: sum((usage) => usage.views30),
    clicks: sum((usage) => usage.clicks30),
    visited: visitedCount(customers),
  };
}

// ── Read from an answer of the database ─────────────────────────────────────────────────────────

const shareOf = (item: unknown): Share => {
  const { key, value } = fieldsOf(item);
  return { key: textOf(key), value: numberOf(value) };
};
const dayOf = (item: unknown): DayCount => {
  const { date, value } = fieldsOf(item);
  return { date: textOf(date), value: numberOf(value) };
};
/** `null` where the member's role may not see it, which is an answer; a field that is not there is none. */
const unless = <T>(value: unknown, read: (value: unknown) => T, withheld: T): T => (value === null ? withheld : read(value));
const share = (part: number, whole: number) => (whole ? part / whole : 0);

/** `admin_overview`. Throws on an answer it cannot read. */
export function figuresFrom(answer: unknown): Figures {
  const all = fieldsOf(answer);
  const customers = numberOf(all.customers);
  const moments = listOf(all.moments, (item) => {
    const { customers: signedUp, paying } = fieldsOf(item);
    return { customers: numberOf(signedUp), paying: unless(paying, numberOf, 0) };
  });
  const churn = unless(all.churn, (value) => listOf(value, (item) => share(numberOf(fieldsOf(item).ended), numberOf(fieldsOf(item).base))), [0, 0]);
  const months = unless(all.months, (value) => listOf(value, (item) => ({ day: textOf(fieldsOf(item).date), paying: numberOf(fieldsOf(item).paying), cents: numberOf(fieldsOf(item).cents) })), []);
  const signups = fieldsOf(all.signups);
  const states = unless(all.states, fieldsOf, { pro: 0, active: 0, trialing: 0, past_due: 0, canceled: 0, trialsEnding: 0 });
  /** A figure at each of the twelve moments: the first is the start of the range, the last one now. */
  const through = (value: (moment: (typeof moments)[number]) => number): Trend => {
    const series = moments.map(value);
    return trend(numberOf(series.at(-1)), numberOf(series[0]), series);
  };
  return {
    numbers: {
      customers,
      active7: numberOf(all.active7),
      suspended: numberOf(all.suspended),
      trialing: numberOf(states.trialing),
      pastDue: numberOf(states.past_due),
      views: numberOf(fieldsOf(all.views).views),
    },
    trends: {
      customers: through((moment) => moment.customers),
      newCustomers: trend(numberOf(signups.now), numberOf(signups.before), listOf(signups.slices, numberOf)),
      mrr: through((moment) => moment.paying * PLAN_PRICE.pro),
      paying: through((moment) => moment.paying),
      conversion: through((moment) => share(moment.paying, moment.customers)),
      churn: trend(numberOf(churn[0]), numberOf(churn[1]), []),
    },
    signups: listOf(all.days, dayOf),
    mrrMonths: months.map(({ day, paying }) => ({ date: day, value: paying * PLAN_PRICE.pro })),
    invoiceMonths: months.map(({ cents }) => cents),
    invoicesBefore: unless(all.centsBefore, numberOf, 0),
    states: { pro: numberOf(states.pro), ...(Object.fromEntries(SUBSCRIPTION_STATUSES.map((status) => [status, numberOf(states[status])])) as Record<SubscriptionStatus, number>) },
    trialsEnding: numberOf(states.trialsEnding),
    risky: unless<number | null>(all.risky, numberOf, null),
    countries: listOf(all.countries, shareOf),
    devices: unless(all.devices, (value) => listOf(value, shareOf), []),
    newest: unless(all.newest, (value) => listOf(value, customerOf), []),
  };
}

/** `admin_analytics`. Throws on an answer it cannot read. */
export function analyticsFrom(answer: unknown): AnalyticsFigures {
  const all = fieldsOf(answer);
  const customers = numberOf(all.customers);
  const steps = fieldsOf(all.funnel);
  const views = fieldsOf(all.views);
  return {
    customers,
    weeks: listOf(all.weeks, dayOf),
    funnel: [{ key: "signedUp", value: customers }, ...["onboarded", "built", "paid"].map((key) => ({ key, value: numberOf(steps[key]) }))],
    cohorts: listOf(all.cohorts, (item) => {
      const cohort = fieldsOf(item);
      const size = numberOf(cohort.size);
      return { start: textOf(cohort.start), size, cells: listOf(cohort.kept, (kept) => unless<number | null>(kept, (count) => share(numberOf(count), size), null)) };
    }),
    countries: listOf(all.countries, shareOf),
    kinds: listOf(all.kinds, shareOf),
    templates: listOf(all.templates, shareOf),
    languages: listOf(all.languages, shareOf),
    systems: listOf(all.systems, shareOf),
    browsers: listOf(all.browsers, shareOf),
    views: numberOf(views.views),
    clicks: numberOf(views.clicks),
    visited: numberOf(views.visited),
  };
}

/**
 * "Umsatz diesen Monat": the paid Pro invoices with the page-service orders, whose money is read apart
 * (orders/money.ts). The same sum as `revenueThisMonth` over every customer.
 */
export function revenueFrom(figures: Pick<Figures, "invoiceMonths" | "invoicesBefore">, orders: readonly OrderMoney[], now: number): Trend {
  const { invoiceMonths, invoicesBefore } = figures;
  const sold = revenueThisMonth([], orders, now, invoiceMonths.length);
  return trend((invoiceMonths.at(-1) ?? 0) + sold.value, invoicesBefore + sold.previous, invoiceMonths.map((cents, index) => cents + (sold.series[index] ?? 0)));
}
