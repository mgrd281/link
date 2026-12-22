import { describe, expect, it } from "vitest";

import type { MfaState, MfaStep } from "./answers";
import { gateStep } from "./gate-step";

const state = (patch: Partial<MfaState>): MfaState => ({ required: false, ok: true, here: false, step: "none", factor: null, mailFresh: false, ...patch });
const STEPS: readonly MfaStep[] = ["none", "registered", "foreign", "lost"];
const BOTH = [false, true] as const;
const every = STEPS.flatMap((step) => BOTH.map((mailFresh) => ({ step, mailFresh })));

describe("which card the team area shows", () => {
  it("shows none on a database without the second step", () => {
    expect(gateStep(null, false)).toBe("open");
    expect(gateStep(null, true)).toBe("open");
  });

  it.each(every)("opens for a session of the member's own factor ($step, mailFresh $mailFresh)", ({ step, mailFresh }) => {
    for (const required of BOTH) for (const skipped of BOTH) expect(gateStep(state({ required, here: true, step, mailFresh }), skipped)).toBe("open");
  });

  it.each(every)("lets everybody past while the switch is off ($step, mailFresh $mailFresh)", ({ step, mailFresh }) => {
    expect(gateStep(state({ required: false, step, mailFresh }), true)).toBe("open");
    // Asked once first: nobody is let past without having seen it.
    expect(gateStep(state({ required: false, step, mailFresh }), false)).not.toBe("open");
  });

  it.each(every)("is never open without the second step while the switch is on ($step, mailFresh $mailFresh)", ({ step, mailFresh }) => {
    for (const skipped of BOTH) expect(gateStep(state({ required: true, ok: false, step, mailFresh }), skipped)).not.toBe("open");
  });

  it("names the card for each state", () => {
    expect(gateStep(state({ step: "none", mailFresh: true }), false)).toBe("setup");
    // The set-up explains first; its button leads to the sign-in when the code from the mailbox is missing.
    expect(gateStep(state({ step: "none", mailFresh: false }), false)).toBe("setup");
    expect(gateStep(state({ step: "registered", factor: "f" }), false)).toBe("code");
    expect(gateStep(state({ step: "foreign", factor: "f", mailFresh: true }), false)).toBe("foreign");
    expect(gateStep(state({ step: "foreign", factor: "f", mailFresh: false }), false)).toBe("mail");
    expect(gateStep(state({ step: "lost" }), false)).toBe("lost");
  });
});
