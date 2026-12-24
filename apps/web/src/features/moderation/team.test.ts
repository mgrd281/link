import { beforeEach, describe, expect, it, vi } from "vitest";

import { STEP_UP_CANCELLED } from "@/features/admin/mfa/step-up";

import { moderationTeam, openOf, REPORTS_READ } from "./team";

/* The team's decisions on reports and the second step (H2.1), with real accounts. */
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), refreshLive: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => ({}) }));
vi.mock("@/lib/supabase/access-token", () => ({ accessToken: () => Promise.resolve("token") }));
vi.mock("@/features/admin/live", () => ({ refreshLive: mocks.refreshLive, withTeam: (store: object) => store }));

const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: () => Promise.resolve(body) });
const decide = () => moderationTeam.decide({ decision: "dismiss", report: null, customer: "c", reason: "Kein Verstoß.", ground: null, block: null, actor: "elke@example.com" });
const lift = () => moderationTeam.lift({ customer: "c", decision: "d", action: "unpublish", reason: "Erledigt.", actor: "elke@example.com", username: "nova" });

beforeEach(() => {
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockReset();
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
