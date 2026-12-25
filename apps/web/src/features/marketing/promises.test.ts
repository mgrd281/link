import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { SiteState } from "./pricing";
import { PROMISES, promiseBody } from "./promises";

const state = (change: Partial<SiteState> = {}): SiteState => ({ payments: false, statistics: true, publishing: false, tourDates: false, bookings: false, fans: false, ...change });

describe("the three promises", () => {
  it("shows the three promises in one order, and names the statistics as free only where pages are counted", () => {
    for (const messages of [de, en, ar]) expect(Object.keys(messages.marketing.trust.items)).toEqual([...PROMISES]);
    expect(promiseBody("free", state()).key).toBe("trust.items.free.body");
    expect(promiseBody("free", state({ statistics: false })).key).toBe("real.trustFree");
    expect(promiseBody("data", state({ statistics: false })).key).toBe("trust.items.data.body");
  });
});
