import { describe, expect, it } from "vitest";

import { calendarProviders } from "./calendar-providers";

describe("the calendar services an owner can link (plan B7, B9)", () => {
  it("are none until one is configured", () => {
    expect(calendarProviders()).toEqual([]);
  });
});
