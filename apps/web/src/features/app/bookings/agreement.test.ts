import { describe, expect, it } from "vitest";

import { agreementGaps } from "./agreement";
import { defaultSettings } from "./read";
import type { BookingsState } from "./types";

/** What an own entry and a calendar wait for (ADR 0110 §17), as `booking_owner_add` and `booking_calendar_add` ask. */
const state = (ok: boolean, healthAnswer: "no" | "yes" | null): Pick<BookingsState, "dpa" | "settings"> => ({
  dpa: { accepted: ok ? "2026-12" : null, newest: "2026-12", ok, graceUntil: null },
  settings: { ...defaultSettings(), healthAnswer },
});

describe("what is missing before other people's details are entered", () => {
  it("is nothing with the contract and the answer no, and nothing to say before the state is read", () => {
    expect(agreementGaps(state(true, "no"))).toEqual([]);
    expect(agreementGaps(null)).toEqual([]);
  });

  it("names the contract first, then the question", () => {
    expect(agreementGaps(state(false, null))).toEqual(["dpa", "health"]);
    expect(agreementGaps(state(false, "no"))).toEqual(["dpa"]);
    expect(agreementGaps(state(true, null))).toEqual(["health"]);
  });

  it("never asks again for an answer that was given: with health services the contract would not help either", () => {
    expect(agreementGaps(state(true, "yes"))).toEqual(["healthYes"]);
    expect(agreementGaps(state(false, "yes"))).toEqual(["healthYes"]);
  });
});
