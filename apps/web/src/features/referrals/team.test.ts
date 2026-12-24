import { beforeEach, describe, expect, it, vi } from "vitest";

import { STEP_UP_CANCELLED, stepUpAsk } from "@/features/admin/mfa/step-up";

import { referralTeam } from "./team";

/* The invite program's team actions and the second step (H2.1), with real accounts. */
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), refreshLive: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/features/account/store", () => ({ accountStore: { subscribe: () => () => undefined } }));
vi.mock("@/features/account/local-store", () => ({ LocalAccountStore: Map, STORAGE_KEY: "x" }));
vi.mock("@/features/admin/live", () => ({ refreshLive: mocks.refreshLive, withTeam: (store: object) => store }));

const refused = (word: string) => ({ data: null, error: { message: `linkyo:${word}`, code: "42501" } });
const reward = () => referralTeam.setReward({ customerId: "c", kind: "pro_for_life", granted: false, why: "Missbrauch", actor: "elke@example.com", target: "nova" });

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  mocks.refreshLive.mockClear();
});

describe("taking a reward away", () => {
  it.each([
    [true, true, 2],
    [false, STEP_UP_CANCELLED, 1],
  ] as const)("asks for a fresh code first (typed: %s)", async (passed, done, calls) => {
    const stop = stepUpAsk.subscribe(() => {
      if (!stepUpAsk.get()) return;
      queueMicrotask(() => {
        stepUpAsk.answer(passed);
      });
    });
    mocks.rpc.mockResolvedValueOnce(refused("stepUpRequired"));
    expect(await reward()).toBe(done);
    stop();
    expect(mocks.rpc).toHaveBeenCalledTimes(calls);
  });

  it("goes back to the gate when the second step is missing", async () => {
    mocks.rpc.mockResolvedValue(refused("mfaRequired"));
    expect(await reward()).toBe(STEP_UP_CANCELLED);
    expect(mocks.refreshLive).toHaveBeenCalledTimes(1);
  });

  it("answers as before otherwise", async () => {
    expect(await reward()).toBe(true);
    mocks.rpc.mockResolvedValue(refused("forbidden"));
    expect(await reward()).toBe(false);
  });
});
