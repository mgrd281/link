import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STEP_UP_CANCELLED, stepUpAsk } from "@/features/admin/mfa/step-up";

import { readCustomerReferrals, readReferralQueue, referralTeam } from "./team";

/* The invite program's team actions and the second step (H2.1), with real accounts. */
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), refreshLive: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/features/account/store", () => ({ accountStore: { subscribe: () => () => undefined } }));
vi.mock("@/features/account/local-store", () => ({ LocalAccountStore: Map, STORAGE_KEY: "x" }));
vi.mock("@/features/admin/live", async (original) => ({ ...(await original<object>()), refreshLive: mocks.refreshLive }));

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

describe("reading the queue", () => {
  const QUEUE = { verifications: [], held: [], rewards: [{ customerId: "c" }] };

  it("is one question for the number in the shell and the screen below it, and a new one after that", async () => {
    mocks.rpc.mockResolvedValue({ data: QUEUE, error: null });
    expect(await Promise.all([readReferralQueue(), readReferralQueue()])).toEqual([QUEUE, QUEUE]);
    expect(mocks.rpc.mock.calls).toEqual([["admin_referral_queue"]]);
    // A decision while an answer is on its way: what comes after it never takes that one for its own.
    mocks.rpc.mockReturnValueOnce(new Promise(() => undefined));
    void readReferralQueue();
    await Promise.resolve();
    expect(await readReferralQueue()).toEqual(QUEUE);
    expect(mocks.rpc).toHaveBeenCalledTimes(3);
  });

  describe("on a line that went dead", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it.each([
      ["the queue", () => readReferralQueue()],
      ["one customer's invites", () => readCustomerReferrals("c")],
    ] as const)("%s: a failure after 30 seconds, never an empty one", async (_what, read) => {
      mocks.rpc.mockReturnValue(new Promise(() => undefined));
      let over = "";
      void read().then(
        () => (over = "read"),
        () => (over = "failed"),
      );
      await vi.advanceTimersByTimeAsync(29_000);
      expect(over).toBe("");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(over).toBe("failed");
    });
  });
});
