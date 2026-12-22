import { tokens } from "@linkyo/tokens";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { codeCheck, endSession } from "./flow";

/* What a code on one of the gate's cards leads to, and the end of a session that is no more. */
const calls = vi.hoisted(() => ({ verifyCode: vi.fn(), register: vi.fn(), refreshLive: vi.fn(), logOut: vi.fn(), close: vi.fn(), toast: vi.fn(), here: false }));
vi.mock("./client", () => ({ verifyCode: calls.verifyCode, register: calls.register }));
vi.mock("../live", () => ({
  refreshLive: calls.refreshLive,
  liveTeam: () => ({ status: "ready", mfa: { required: true, ok: calls.here, here: calls.here, step: "registered", factor: "f", mailFresh: true } }),
}));
vi.mock("@/features/account/store", () => ({ accountStore: { logOut: calls.logOut } }));
vi.mock("@linkyo/ui", () => ({ toast: calls.toast }));

const fine = { ok: true };
const no = (error: string) => ({ ok: false, error });

beforeEach(() => {
  for (const call of [calls.verifyCode, calls.register, calls.refreshLive, calls.logOut, calls.close, calls.toast]) call.mockReset();
  calls.verifyCode.mockResolvedValue(fine);
  calls.register.mockResolvedValue(fine);
  calls.refreshLive.mockResolvedValue(true);
  calls.toast.mockReturnValue(calls.close);
  calls.here = true;
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a code on the gate", () => {
  it("opens the team area for the member's own factor", async () => {
    expect(await codeCheck("f", false)("123456")).toBe("open");
    expect(calls.verifyCode).toHaveBeenCalledWith("f", "123456");
    expect(calls.register).not.toHaveBeenCalled();
    expect(calls.refreshLive).toHaveBeenCalledTimes(1);
  });

  it("registers a factor that is new or not confirmed yet, then looks again", async () => {
    expect(await codeCheck("f", true)("123456")).toBe("open");
    expect(calls.register).toHaveBeenCalledWith("f");
  });

  it.each(["wrong", "tooMany", "network", "session", "off"])("says %s and changes nothing", async (error) => {
    calls.verifyCode.mockResolvedValue(no(error));
    expect(await codeCheck("f", true)("123456")).toBe(error);
    expect(calls.register).not.toHaveBeenCalled();
    expect(calls.refreshLive).not.toHaveBeenCalled();
  });

  it.each(["failed", "blocked"])("looks again where the member stands on %s: the factor may be gone", async (error) => {
    calls.verifyCode.mockResolvedValue(no(error));
    expect(await codeCheck("f", false)("123456")).toBe(error);
    expect(calls.refreshLive).toHaveBeenCalledTimes(1);
  });

  it("sends the member to a new sign-in when the code from the mailbox is missing", async () => {
    calls.register.mockResolvedValue(no("mail"));
    expect(await codeCheck("f", true)("123456")).toBe("mail");
    expect(calls.refreshLive).toHaveBeenCalledTimes(1);
  });

  it("does not ask for the code again when only the network was away after it", async () => {
    calls.register.mockResolvedValueOnce(no("network"));
    const check = codeCheck("f", true);
    expect(await check("123456")).toBe("network");
    calls.refreshLive.mockResolvedValueOnce(false);
    expect(await check("123456")).toBe("network");
    expect(await check("123456")).toBe("open");
    expect(calls.verifyCode).toHaveBeenCalledTimes(1);
    expect(calls.register).toHaveBeenCalledTimes(3);
  });

  it("takes another code when the database still says no after a right one", async () => {
    calls.here = false;
    const check = codeCheck("f", false);
    expect(await check("123456")).toBe("failed");
    calls.here = true;
    expect(await check("654321")).toBe("open");
    expect(calls.verifyCode).toHaveBeenCalledTimes(2);
  });

  it("reads a factor registered elsewhere meanwhile as an account that already has one", async () => {
    calls.register.mockResolvedValue(no("reset"));
    expect(await codeCheck("f", true)("123456")).toBe("blocked");
    expect(calls.refreshLive).toHaveBeenCalledTimes(1);
  });
});

describe("a session that is over", () => {
  it("signs out and says why, and never says it again after the next sign-in", () => {
    vi.useFakeTimers();
    endSession("Bitte melde dich neu an.");
    expect(calls.logOut).toHaveBeenCalledTimes(1);
    expect(calls.toast).toHaveBeenCalledWith({ title: "Bitte melde dich neu an.", tone: "danger" });
    expect(calls.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(tokens.motion.delay.toast);
    expect(calls.close).toHaveBeenCalledTimes(1);
  });
});
