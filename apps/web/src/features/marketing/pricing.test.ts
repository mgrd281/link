import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { comparisonRows, FAQ_KEYS, faqQuestions, plannedLines, pricingPlans, type SiteState } from "./pricing";

/** What the plans claim, line by line (SA-7): a line whose part a build lacks says "planned", or is not there. */
const state = (change: Partial<SiteState> = {}): SiteState => ({ payments: false, statistics: true, publishing: true, tourDates: false, bookings: false, fans: false, ...change });
const lines = (change?: Partial<SiteState>) => pricingPlans(state(change)).flatMap((plan) => plan.lines.map((line) => `${plan.id} ${line.key.split(".").at(-1) ?? ""} ${line.when}`));

const FREE = ["free templates now", "free links now", "free media now", "free languages now", "free tourDates planned", "free fans planned", "free publishing now", "free statistics now", "free imprint now"];

describe("the plans' lines", () => {
  it("say nothing of bookings while they are off, not even as planned (ADR 0110 §22)", () => {
    expect(lines().filter((line) => line.startsWith("free"))).toEqual(FREE);
    for (const line of lines()) expect(line).not.toContain("bookings");
  });

  it("list appointment booking in Free, after the tour dates and the fan list, while bookings are live; nothing else changes", () => {
    const on = lines({ bookings: true });
    expect(on.filter((line) => line.startsWith("free"))).toEqual([...FREE.slice(0, 6), "free bookings now", ...FREE.slice(6)]);
    expect(on.filter((line) => line !== "free bookings now")).toEqual(lines());
    // Reminders are not a plan's line: they follow their own switch in help (§12).
    expect(lines({ bookings: true, bookingReminders: true })).toEqual(on);
  });

  it("have their words in three languages", () => {
    for (const messages of [de, en, ar]) {
      const words = messages.marketing.pricing.free.lines as Record<string, string>;
      for (const { key } of pricingPlans(state({ bookings: true }))[0]?.lines ?? []) expect(words[key.split(".").at(-1) ?? ""]?.length, key).toBeGreaterThan(3);
    }
  });
});

const last = (key: string) => key.split(".").at(-1);

describe("where a line is shown", () => {
  it("/preise's table: what Free holds today is in both plans, what only Pro sells is in Pro alone, planned lines are no rows", () => {
    expect(comparisonRows(state({ publishing: false })).map((row) => [last(row.key), row.free, row.pro])).toEqual([
      ["templates", true, true],
      ["links", true, true],
      ["media", true, true],
      ["languages", true, true],
      ["statistics", true, true],
      ["imprint", true, true],
      ["drafts", false, true],
      ["credit", false, true],
    ]);
    // Where Pro is sold its AI drafts run, and an account without Pro has one of its own.
    expect(comparisonRows(state({ payments: true })).slice(-2)).toEqual([
      { key: "pricing.pro.lines.drafts", free: "once", pro: true },
      { key: "pricing.pro.lines.credit", free: false, pro: true },
    ]);
    expect(comparisonRows(state({ bookings: true })).map((row) => last(row.key))).toContain("bookings");
  });

  it("every line is a row of the table or planned on /funktionen, never both, in every state", () => {
    for (const payments of [false, true]) for (const statistics of [false, true]) for (const publishing of [false, true]) for (const tourDates of [false, true]) for (const bookings of [false, true]) {
      const now = state({ payments, statistics, publishing, tourDates, bookings });
      const rows = comparisonRows(now).map((row) => row.key);
      const planned = plannedLines(now).flatMap(({ lines: list }) => list.map((line) => line.key));
      const all = pricingPlans(now).filter((plan) => plan.id !== "service").flatMap((plan) => plan.lines.map((line) => line.key)).filter((key) => key !== "pricing.pro.lines.free");
      expect([...rows, ...planned].sort()).toEqual([...all].sort());
    }
  });
});

describe("the home page's questions", () => {
  it("asks at most five questions, in one order, each leading on", () => {
    expect(FAQ_KEYS.length).toBeLessThanOrEqual(5);
    for (const { key, more } of faqQuestions(state(), "de")) expect("page" in more || "article" in more, key).toBe(true);
    for (const messages of [de, en, ar]) expect(Object.keys(messages.marketing.faq.items)).toEqual([...FAQ_KEYS]);
  });
});
