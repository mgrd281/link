import { describe, expect, it } from "vitest";

import { lastWithdrawDay } from "./withdraw-until";

describe("the last day of the right to withdraw", () => {
  it("is the day before the moment the database keeps, in Berlin, in winter and in summer time", () => {
    // A contract of 1 March 2027: 14 days are 15 March, the right ends at midnight after it.
    expect(lastWithdrawDay("2027-03-15T23:00:00+00:00")).toBe("2027-03-15");
    expect(lastWithdrawDay("2027-07-14T22:00:00Z")).toBe("2027-07-14");
    // Across the change to summer time.
    expect(lastWithdrawDay(new Date("2027-03-28T22:00:00Z"))).toBe("2027-03-28");
  });
});
