import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STEP_UP_CANCELLED } from "@/features/admin/mfa/step-up";

import { liveReads, moderationTeam, openOf, REPORTS_READ } from "./team";

/* The team's decisions on reports and the second step (H2.1), with real accounts. */
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), rpc: vi.fn(), refreshLive: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/access-token", () => ({ accessToken: () => Promise.resolve("token") }));
vi.mock("@/features/admin/live", async (original) => ({ ...(await original<object>()), refreshLive: mocks.refreshLive }));

const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: () => Promise.resolve(body) });
const decide = () => moderationTeam.decide({ decision: "dismiss", report: null, customer: "c", reason: "Kein Verstoß.", ground: null, block: null, actor: "elke@example.com" });
const lift = () => moderationTeam.lift({ customer: "c", decision: "d", action: "unpublish", reason: "Erledigt.", actor: "elke@example.com", username: "nova" });

beforeEach(() => {
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockReset();
  mocks.rpc.mockReset().mockResolvedValue({ data: [], error: null });
  mocks.refreshLive.mockClear();
});

describe("a decision without the second step", () => {
  it("goes back to the gate and says which word it was, so the screen stays quiet", async () => {
    mocks.fetch.mockResolvedValue(answer({ ok: false, error: "mfaRequired" }, 403));
    expect(await decide()).toEqual({ ok: false, error: "mfaRequired" });
    expect(await lift()).toBe(STEP_UP_CANCELLED);
    expect(mocks.refreshLive).toHaveBeenCalledTimes(2);
  });

  it("answers every other refusal as before", async () => {
    mocks.fetch.mockResolvedValue(answer({ ok: false, error: "forbidden" }, 403));
    expect(await decide()).toEqual({ ok: false, error: "forbidden" });
    expect(await lift()).toBe(false);
    expect(mocks.refreshLive).not.toHaveBeenCalled();
    mocks.fetch.mockRejectedValue(new TypeError("offline"));
    expect(await decide()).toEqual({ ok: false, error: "server" });
    expect(await lift()).toBe(false);
  });

  it("works as before with it", async () => {
    mocks.fetch.mockResolvedValue(answer({ ok: true, creatorMailed: true, reporterMailed: false }));
    expect(await decide()).toEqual({ ok: true, creatorMailed: true, reporterMailed: false });
    expect(await lift()).toBe(true);
  });
});

describe("how many reports are open", () => {
  it("is what was read, while one read brings them all", () => {
    expect(openOf(0, { status: "loading", counts: null })).toEqual({ open: 0, openFailed: false });
    expect(openOf(REPORTS_READ - 1, { status: "error", counts: null })).toEqual({ open: REPORTS_READ - 1, openFailed: false });
  });

  it("is the database's own number where the queue is longer, and none while nobody knows it", () => {
    expect(openOf(REPORTS_READ, { status: "ready", counts: { openNow: 212 } })).toEqual({ open: 212, openFailed: false });
    expect(openOf(REPORTS_READ, { status: "ready", counts: { openNow: 199 } })).toEqual({ open: REPORTS_READ, openFailed: false });
    expect(openOf(REPORTS_READ, { status: "loading", counts: null })).toEqual({ open: null, openFailed: false });
    expect(openOf(REPORTS_READ, { status: "error", counts: null })).toEqual({ open: null, openFailed: true });
  });
});

describe("reading the reports", () => {
  it("is one question for the number in the shell and the screen below it, and a new one after that", async () => {
    expect(await Promise.all([liveReads.open(), liveReads.open(), liveReads.decided()])).toEqual(Array(3).fill({ status: "ready", data: [] }));
    expect(mocks.rpc.mock.calls).toEqual([
      ["admin_reports", { state: "open", max_rows: REPORTS_READ }],
      ["admin_reports", { state: "decided", max_rows: REPORTS_READ }],
    ]);
    await liveReads.open();
    expect(mocks.rpc).toHaveBeenCalledTimes(3);
  });

  describe("on a line that went dead", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it.each([
      ["the open ones", () => liveReads.open()],
      ["the decided ones", () => liveReads.decided()],
      ["one account's restrictions", () => liveReads.target("c")],
      ["the year's figures", () => liveReads.counts()],
    ] as const)("%s: a failure after 30 seconds, never nothing waiting", async (_what, read) => {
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
