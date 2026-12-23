import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { pricingPlans, type SiteState } from "./pricing";

/** What the plans claim, line by line (SA-7): a line whose part a build lacks says "planned", or is not there. */
const state = (change: Partial<SiteState> = {}): SiteState => ({ payments: false, statistics: true, publishing: true, tourDates: false, bookings: false, ...change });
const lines = (change?: Partial<SiteState>) => pricingPlans(state(change)).flatMap((plan) => plan.lines.map((line) => `${plan.id} ${line.key.split(".").at(-1) ?? ""} ${line.when}`));

const FREE = ["free templates now", "free links now", "free media now", "free tourDates planned", "free publishing now", "free statistics now", "free imprint now"];

describe("the plans' lines", () => {
  it("say nothing of bookings while they are off, not even as planned (ADR 0110 §22)", () => {
    expect(lines().filter((line) => line.startsWith("free"))).toEqual(FREE);
    for (const line of lines()) expect(line).not.toContain("bookings");
  });

  it("list appointment booking in Free, after the tour dates, while bookings are live; nothing else changes", () => {
    const on = lines({ bookings: true });
    expect(on.filter((line) => line.startsWith("free"))).toEqual([...FREE.slice(0, 4), "free bookings now", ...FREE.slice(4)]);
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
