import { describe, expect, it } from "vitest";

import { agreementGaps, reasonWord } from "./agreement";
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

  it("says that it is a new version when an earlier one was accepted and its time is over", () => {
    const lapsed = { ...state(false, null), dpa: { accepted: "2026-12", newest: "2027-02", ok: false, graceUntil: null } };
    expect(agreementGaps(lapsed)).toEqual(["dpaNew", "health"]);
    expect(agreementGaps({ ...lapsed, settings: { ...defaultSettings(), healthAnswer: "yes" } })).toEqual(["healthYes"]);
    expect(reasonWord("dpa", lapsed)).toBe("dpaNew");
    expect(reasonWord("dpa", state(false, null))).toBe("dpa");
    expect(reasonWord("legal", lapsed)).toBe("legal");
    expect(reasonWord("dpa", null)).toBe("dpa");
  });

  it("never asks again for an answer that was given: with health services the contract would not help either", () => {
    expect(agreementGaps(state(true, "yes"))).toEqual(["healthYes"]);
    expect(agreementGaps(state(false, "yes"))).toEqual(["healthYes"]);
  });
});
