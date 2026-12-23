import { describe, expect, it } from "vitest";

import { analyticsFrom, analyticsOf, figuresFrom, figuresOf } from "./figures";
import { PLAN_PRICE } from "./model";
import { sampleCustomers } from "./sample";
import { foldShares } from "./stats";
import { revenueFrom, revenueThisMonth } from "./trends";

/*
 * The figures counted here, and the same read from the database. What is expected of the sample customers was written
 * down from the screens as they counted before figures.ts, so the demo and the way without the migration show what they
 * showed. The answers further down are the database's own, recorded from the local stack (14 accounts); both ways were
 * compared on it and on one of 400, figure by figure.
 */
const NOW = Date.UTC(2026, 10, 19, 12);
const sample = sampleCustomers(NOW);
const blocked = [{ ip: "203.0.113.66" }, { ip: "192.0.2.173" }];
/** `{ DE: 3 }` as the counts are given. */
const of = (counts: Record<string, number>) => Object.entries(counts).map(([key, value]) => ({ key, value }));
/** One figure a day, from `start` on. */
const days = (start: string, values: readonly number[]) => values.map((value, day) => ({ date: new Date(Date.parse(start) + day * 86_400_000).toISOString().slice(0, 10), value }));

const sold = (orderedAt: string, amountCents: number) => ({ orderedAt, amountCents, refundedAt: null, refundedCents: 0 });

describe("the sample customers", () => {
  const month = figuresOf(sample, blocked, NOW, 30, 6);
  const week = figuresOf(sample, blocked, NOW, 7, 12);

  it("show the numbers they showed", () => {
    expect(month.numbers).toMatchObject({ customers: 240, active7: 169, suspended: 2, trialing: 3, pastDue: 1, views: 577042 });
    expect(month.trends).toMatchObject({
      customers: { value: 240, previous: 171, change: 69, series: [171, 177, 179, 185, 190, 197, 206, 214, 223, 227, 231, 240] },
      newCustomers: { value: 69, previous: 39, change: 30, series: [6, 2, 5, 6, 5, 7, 7, 7, 7, 6, 3, 8] },
      mrr: { value: 19200, previous: 12800, change: 6400, series: [12800, 12800, 13600, 14400, 15200, 16000, 16800, 16800, 17600, 18400, 18400, 19200] },
      paying: { value: 24, previous: 16, change: 8, series: [16, 16, 17, 18, 19, 20, 21, 21, 22, 23, 23, 24] },
    });
    expect(month.trends.conversion).toMatchObject({ value: 0.1, previous: 0.0935672514619883 });
    expect(month.trends.churn).toEqual({ value: 0.0625, previous: 0, change: 0.0625, series: [] });
    expect(month.signups).toEqual(days("2026-10-21", [2, 4, 1, 0, 1, 0, 5, 1, 4, 1, 4, 1, 2, 3, 3, 3, 3, 4, 1, 6, 2, 1, 2, 2, 3, 0, 2, 2, 3, 3]));
    expect(month.states).toEqual({ pro: 30, active: 24, trialing: 3, past_due: 1, canceled: 2 });
    expect([month.trialsEnding, month.risky]).toEqual([0, 6]);
    expect(month.newest.map(({ id }) => id)).toEqual(["cus_d4418284a2b5c1", "cus_15986913e24507", "cus_7e69e94e3d92cc", "cus_9c55c6eb1072dd", "cus_044533ccafd8ed"]);
    expect(week.trends).toMatchObject({
      customers: { value: 240, previous: 223, change: 17, series: [223, 225, 226, 229, 230, 230, 230, 231, 233, 234, 237, 240] },
      newCustomers: { value: 17, previous: 19, change: -2, series: [2, 0, 4, 1, 0, 0, 1, 1, 2, 0, 3, 3] },
      mrr: { value: 19200, previous: 17600, change: 1600, series: [17600, 18400, 18400, 18400, 18400, 18400, 18400, 18400, 19200, 19200, 20000, 19200] },
      paying: { value: 24, previous: 22, change: 2, series: [22, 23, 23, 23, 23, 23, 23, 23, 24, 24, 25, 24] },
    });
    expect(week.trends.churn.value).toBeCloseTo(0.045454545454545456, 12);
    expect(week.signups).toEqual(days("2026-11-13", [2, 3, 0, 2, 2, 3, 3]));
  });

  it("bring in what they brought in, month by month", () => {
    expect(month.mrrMonths).toEqual([{ date: "2026-06-30", value: 0 }, { date: "2026-07-31", value: 1600 }, { date: "2026-08-31", value: 4800 }, { date: "2026-09-30", value: 8000 }, { date: "2026-10-31", value: 15200 }, { date: "2026-11-19", value: 19200 }]);
    expect(week.mrrMonths).toHaveLength(12);
    expect(revenueFrom(month, [], NOW)).toEqual({ value: 12800, previous: 6400, change: 6400, series: [0, 1600, 4800, 8000, 16000, 12800] });
    expect(revenueFrom(week, [], NOW).series).toEqual([0, 0, 0, 0, 0, 0, 0, 1600, 4800, 8000, 16000, 12800]);
    const orders = [sold("2026-11-02T09:00:00Z", 14900), sold("2026-10-05T09:00:00Z", 9900)];
    expect(revenueFrom(month, orders, NOW)).toEqual(revenueThisMonth(sample, orders, NOW));
    expect(revenueFrom(month, orders, NOW)).toMatchObject({ value: 27700, previous: 16300 });
  });

  it("come from where they came from, every key of it", () => {
    expect(foldShares(month.countries, 6)).toEqual(of({ DE: 105, US: 24, AE: 22, GB: 16, CH: 15, AT: 14, __rest: 44 }));
    expect(month.countries.reduce((sum, { value }) => sum + value, 0)).toBe(240);
    expect(month.devices).toEqual(of({ mobile: 162, desktop: 64, tablet: 9 }));
  });

  it("use it as they did", () => {
    const all = analyticsOf(sample, NOW);
    expect(all).toMatchObject({ customers: 240, views: 577042, clicks: 148747, visited: 234 });
    expect(all.weeks.map(({ value }) => value)).toEqual([4, 9, 6, 5, 8, 11, 9, 15, 12, 17, 19, 15]);
    expect([all.weeks[0]?.date, all.weeks[11]?.date]).toEqual(["2026-08-28", "2026-11-13"]);
    expect(all.funnel).toEqual(of({ signedUp: 240, onboarded: 200, built: 164, paid: 21 }));
    expect(all.cohorts.map(({ start, size }) => [start, size])).toEqual([["2026-09-24", 7], ["2026-10-01", 10], ["2026-10-08", 11], ["2026-10-15", 13], ["2026-10-22", 12], ["2026-10-29", 17], ["2026-11-05", 19], ["2026-11-12", 17]]);
    expect(all.cohorts[2]?.cells).toEqual([1, 0.7272727272727273, 0.7272727272727273, 0.7272727272727273, 0.7272727272727273, 0.6363636363636364, null, null]);
    expect(foldShares(all.countries, 8)).toEqual(of({ DE: 105, US: 24, AE: 22, GB: 16, CH: 15, AT: 14, EG: 13, FR: 10, __rest: 21 }));
    expect(foldShares(all.kinds, 8)).toEqual(of({ other: 23, developer: 23, business: 20, streamer: 18, shop: 18, podcast: 17, writer: 16, music: 16, __rest: 89 }));
    expect(all.templates).toEqual(of({ atelier: 45, nocturne: 45, marquee: 43, pulse: 39, mono: 38, daylight: 30 }));
    expect(all.languages).toEqual(of({ de: 134, en: 60, ar: 46 }));
    expect(all.systems).toEqual(of({ iOS: 86, Android: 76, macOS: 42, Windows: 20, iPadOS: 9, Linux: 2 }));
    expect(all.browsers).toEqual(of({ Safari: 124, Chrome: 90, Edge: 11, "Samsung Internet": 8, Firefox: 2 }));
  });

  it("of nobody are nothing, without a crash", () => {
    const none = figuresOf([], [], NOW, 30, 6);
    expect(none.trends.conversion).toEqual({ value: 0, previous: 0, change: 0, series: Array(12).fill(0) });
    expect(none).toMatchObject({ risky: 0, newest: [], countries: [], states: { pro: 0 } });
    expect(analyticsOf([], NOW)).toMatchObject({ customers: 0, visited: 0, kinds: [] });
  });
});

const NEW = { id: "00000000-0000-4000-9000-000000000003", name: "Name Ä3", email: "h2t-3@example.com", notes: [], usage: { kind: "other", blocks: 3, views30: 0, clicks30: 0, template: "nocturne", onboarded: true }, locale: "de", logins: [], status: "active", country: "AT", username: "h2t-3", verified: false, createdAt: "2026-11-26T00:51:07.486479+00:00", lastSeenAt: "2026-12-23T20:06:32.481915+00:00", subscription: { plan: "pro", source: "stripe", status: "trialing", invoices: [], renewsAt: "2027-01-18T17:39:42.320183+00:00", startedAt: null, canceledAt: null, trialEndsAt: "2026-12-26T13:32:38.266611+00:00", invoiceCount: 3 } };
const OVERVIEW = {
  now: "2026-12-23T20:06:32.481915+00:00", customers: 14, active7: 3, suspended: 0,
  moments: [11, 12, 13, 13, 13, 13, 13, 13, 14, 14, 14, 14].map((customers) => ({ customers, paying: 1 })),
  signups: { now: 3, before: 4, slices: [1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0] },
  days: days("2026-11-24", [0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]),
  churn: [{ base: 4, ended: 1 }, { base: 5, ended: 2 }],
  months: [{ date: "2026-07-31", cents: 0, paying: 0 }, { date: "2026-08-31", cents: 800, paying: 0 }, { date: "2026-09-30", cents: 0, paying: 0 }, { date: "2026-10-31", cents: 800, paying: 1 }, { date: "2026-11-30", cents: 1600, paying: 1 }, { date: "2026-12-23", cents: 0, paying: 1 }],
  centsBefore: 1600,
  states: { pro: 4, active: 1, canceled: 1, past_due: 0, trialing: 2, trialsEnding: 1 },
  risky: 2,
  countries: of({ unknown: 6, AT: 3, DE: 3, EG: 2 }),
  devices: of({ desktop: 6, mobile: 5, tablet: 2 }),
  newest: [NEW],
  views: { views: 286, measured: true },
};
/** What an editor gets of it: no money, no sign-ins, nobody by name. */
const EDITORS = { ...OVERVIEW, moments: OVERVIEW.moments.map(({ customers }) => ({ customers, paying: null })), churn: null, months: null, centsBefore: null, states: null, risky: null, devices: null, newest: null };

describe("the overview of the database", () => {
  it("is read into the same figures", () => {
    const now = Date.parse(OVERVIEW.now);
    const read = figuresFrom(OVERVIEW);
    expect(read.numbers).toEqual({ customers: 14, active7: 3, suspended: 0, trialing: 2, pastDue: 0, views: 286 });
    expect(read.trends).toMatchObject({
      customers: { value: 14, previous: 11, change: 3 },
      newCustomers: { value: 3, previous: 4, change: -1, series: OVERVIEW.signups.slices },
      mrr: { value: PLAN_PRICE.pro, previous: PLAN_PRICE.pro, change: 0, series: Array(12).fill(PLAN_PRICE.pro) },
      paying: { value: 1, previous: 1, change: 0 },
      churn: { value: 0.25, previous: 0.4, series: [] },
    });
    expect(read.trends.conversion.value).toBeCloseTo(1 / 14, 12);
    expect(read.trends.conversion.previous).toBeCloseTo(1 / 11, 12);
    expect(read.signups).toEqual(OVERVIEW.days);
    expect(read.mrrMonths.map(({ value }) => value)).toEqual([0, 0, 0, 1, 1, 1].map((paying) => paying * PLAN_PRICE.pro));
    expect(revenueFrom(read, [sold("2026-12-20T09:00:00Z", 5000)], now)).toEqual({ value: 5000, previous: 1600, change: 3400, series: [0, 800, 0, 800, 1600, 5000] });
    expect(read).toMatchObject({ states: { pro: 4, active: 1, trialing: 2, past_due: 0, canceled: 1 }, trialsEnding: 1, risky: 2, countries: OVERVIEW.countries, devices: OVERVIEW.devices });
    expect(read.newest).toEqual([{ ...NEW, source: "live" }]);
  });

  it("of an editor has no money, no sign-ins and no names, and says so", () => {
    const read = figuresFrom(EDITORS);
    expect(read).toMatchObject({ risky: null, newest: [], devices: [], mrrMonths: [], invoiceMonths: [], invoicesBefore: 0, trialsEnding: 0, states: { pro: 0, active: 0 } });
    expect(read.trends.mrr).toEqual({ value: 0, previous: 0, change: 0, series: Array(12).fill(0) });
    expect(read.trends.churn).toEqual({ value: 0, previous: 0, change: 0, series: [] });
    expect(read.numbers).toMatchObject({ customers: 14, active7: 3, views: 286 });
  });

  it("that lacks a figure is a read that failed, never a zero", () => {
    for (const key of Object.keys(OVERVIEW).filter((name) => name !== "now")) expect(() => figuresFrom({ ...OVERVIEW, [key]: undefined }), key).toThrow();
    expect(() => figuresFrom({ ...OVERVIEW, moments: [] })).toThrow();
    for (const odd of [null, [], "", undefined]) expect(() => figuresFrom(odd)).toThrow();
  });
});

describe("the analytics of the database", () => {
  const ANSWER = {
    now: OVERVIEW.now, customers: 14,
    weeks: [{ date: "2026-10-01", value: 0 }, { date: "2026-10-08", value: 0 }, { date: "2026-10-15", value: 0 }, { date: "2026-10-22", value: 1 }, { date: "2026-10-29", value: 1 }, { date: "2026-11-05", value: 2 }, { date: "2026-11-12", value: 1 }, { date: "2026-11-19", value: 0 }, { date: "2026-11-26", value: 2 }, { date: "2026-12-03", value: 0 }, { date: "2026-12-10", value: 1 }, { date: "2026-12-17", value: 0 }],
    funnel: { paid: 2, built: 5, onboarded: 6 },
    cohorts: [{ kept: [2, 1, 1, 1, 1, 1, 1, null], size: 2, start: "2026-11-04" }, { kept: [0, 0, 0, 0, 0, null, null, null], size: 0, start: "2026-11-18" }],
    countries: OVERVIEW.countries,
    kinds: of({ other: 7, coach: 4, photo: 2, music: 1 }),
    templates: of({ nocturne: 6, laufbahn: 5, none: 3 }),
    languages: of({ de: 14 }),
    systems: of({ macOS: 6, Windows: 4, iOS: 2 }),
    browsers: of({ Safari: 8, Chrome: 4 }),
    views: { views: 286, clicks: 59, visited: 9, measured: true },
  };

  it("are read into the same figures", () => {
    const read = analyticsFrom(ANSWER);
    expect(read).toMatchObject({ customers: 14, views: 286, clicks: 59, visited: 9, weeks: ANSWER.weeks, kinds: ANSWER.kinds, templates: ANSWER.templates, systems: ANSWER.systems });
    expect(read.funnel).toEqual(of({ signedUp: 14, onboarded: 6, built: 5, paid: 2 }));
    expect(read.cohorts).toEqual([
      { start: "2026-11-04", size: 2, cells: [1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, null] },
      { start: "2026-11-18", size: 0, cells: [0, 0, 0, 0, 0, null, null, null] },
    ]);
  });

  it("that lack something are a read that failed", () => {
    for (const key of Object.keys(ANSWER).filter((name) => name !== "now")) expect(() => analyticsFrom({ ...ANSWER, [key]: undefined }), key).toThrow();
    expect(() => analyticsFrom({ ...ANSWER, funnel: { onboarded: 1, built: 1 } })).toThrow();
  });
});
