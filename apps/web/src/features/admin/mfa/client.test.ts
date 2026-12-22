import { beforeEach, describe, expect, it, vi } from "vitest";

import { codeError, register, startSetup, verifyCode } from "./client";

/* The browser's calls for the second step against a stand-in for Supabase's client. */
const api = vi.hoisted(() => ({
  listFactors: vi.fn(),
  unenroll: vi.fn(),
  enroll: vi.fn(),
  challengeAndVerify: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/lib/supabase/browser", () => ({
  browserSupabase: () => ({
    auth: { mfa: { listFactors: api.listFactors, unenroll: api.unenroll, enroll: api.enroll, challengeAndVerify: api.challengeAndVerify } },
    rpc: api.rpc,
  }),
}));

const authError = (code: string, status = 422) => ({ name: "AuthApiError", code, status, message: "words of the server" });
const factor = (id: string, factor_type: string, status: string) => ({ id, factor_type, status });
const ENROLLED = { data: { id: "new", type: "totp", totp: { secret: "ABCD", uri: "otpauth://totp/x", qr_code: "" } }, error: null };

beforeEach(() => {
  for (const call of Object.values(api)) call.mockReset();
  api.listFactors.mockResolvedValue({ data: { all: [], totp: [], phone: [] }, error: null });
  api.unenroll.mockResolvedValue({ data: {}, error: null });
  api.enroll.mockResolvedValue(ENROLLED);
  api.challengeAndVerify.mockResolvedValue({ data: {}, error: null });
  api.rpc.mockResolvedValue({ data: null, error: null, status: 204 });
});

describe("codeError", () => {
  it.each([
    ["session_not_found", 403, "session"],
    ["session_expired", 403, "session"],
    ["refresh_token_not_found", 400, "session"],
    ["refresh_token_already_used", 400, "session"],
    ["no_authorization", 401, "session"],
    ["bad_jwt", 403, "session"],
    ["user_not_found", 403, "session"],
    ["mfa_verification_failed", 422, "wrong"],
    ["over_request_rate_limit", 429, "tooMany"],
    ["mfa_totp_enroll_not_enabled", 422, "off"],
    ["mfa_totp_verify_not_enabled", 422, "off"],
    ["insufficient_aal", 400, "blocked"],
    ["too_many_enrolled_mfa_factors", 422, "blocked"],
    ["mfa_factor_not_found", 422, "failed"],
    ["unexpected_failure", 500, "failed"],
  ] as const)("%s is %s", (code, status, word) => {
    expect(codeError(authError(code, status))).toBe(word);
  });

  it("knows a missing session by its name: the server's session_not_found arrives without a code", () => {
    expect(codeError({ name: "AuthSessionMissingError", status: 400 })).toBe("session");
  });
  it("knows too many tries by the status alone (the proxy in front answers without a code)", () => {
    expect(codeError({ name: "AuthApiError", status: 429 })).toBe("tooMany");
  });
  it("knows a request that never arrived", () => {
    expect(codeError({ name: "AuthRetryableFetchError", status: 0 })).toBe("network");
    expect(codeError({ name: "AuthUnknownError" })).toBe("network");
  });
  it("says failed without an error to read", () => {
    expect(codeError(null)).toBe("failed");
  });
});

describe("startSetup", () => {
  it("clears set-ups that were never finished, and nothing else", async () => {
    api.listFactors.mockResolvedValue({
      data: { all: [factor("old", "totp", "unverified"), factor("mine", "totp", "verified"), factor("phone", "phone", "unverified")], totp: [], phone: [] },
      error: null,
    });
    const before = Date.now();
    const setup = await startSetup();
    expect(api.unenroll.mock.calls).toEqual([[{ factorId: "old" }]]);
    expect(api.enroll).toHaveBeenCalledWith({ factorType: "totp", friendlyName: expect.stringMatching(/^Linkyo \w+$/) as string, issuer: "Linkyo" });
    if (!setup.ok) throw new Error(setup.error);
    expect(setup).toMatchObject({ id: "new", secret: "ABCD", uri: "otpauth://totp/x" });
    // Five minutes from before the call: never later than the server's own clock would allow.
    expect(setup.until).toBeGreaterThanOrEqual(before + 300_000);
    expect(setup.until).toBeLessThanOrEqual(Date.now() + 300_000);
  });

  it("gives every set-up its own name: Supabase refuses the same one twice", async () => {
    await startSetup();
    await startSetup();
    const names = api.enroll.mock.calls.map(([input]) => (input as { friendlyName: string }).friendlyName);
    expect(new Set(names).size).toBe(2);
  });

  it("says why it could not start", async () => {
    api.enroll.mockResolvedValue({ data: null, error: authError("mfa_totp_enroll_not_enabled") });
    expect(await startSetup()).toEqual({ ok: false, error: "off" });
    api.listFactors.mockResolvedValue({ data: null, error: { name: "AuthSessionMissingError", status: 400 } });
    expect(await startSetup()).toEqual({ ok: false, error: "session" });
  });

  it("answers a thrown error as well", async () => {
    api.enroll.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await startSetup()).toEqual({ ok: false, error: "network" });
  });
});

describe("verifyCode", () => {
  it("sends the code for the factor", async () => {
    expect(await verifyCode("f", "123456")).toEqual({ ok: true });
    expect(api.challengeAndVerify.mock.calls).toEqual([[{ factorId: "f", code: "123456" }]]);
  });

  it.each(["mfa_ip_address_mismatch", "mfa_challenge_expired"])("tries once more by itself on %s", async (code) => {
    api.challengeAndVerify.mockResolvedValueOnce({ data: null, error: authError(code) });
    expect(await verifyCode("f", "123456")).toEqual({ ok: true });
    expect(api.challengeAndVerify).toHaveBeenCalledTimes(2);
  });

  it("does not try for ever", async () => {
    api.challengeAndVerify.mockResolvedValue({ data: null, error: authError("mfa_ip_address_mismatch") });
    expect(await verifyCode("f", "123456")).toEqual({ ok: false, error: "failed" });
    expect(api.challengeAndVerify).toHaveBeenCalledTimes(2);
  });

  it("never sends a wrong code twice", async () => {
    api.challengeAndVerify.mockResolvedValue({ data: null, error: authError("mfa_verification_failed") });
    expect(await verifyCode("f", "123456")).toEqual({ ok: false, error: "wrong" });
    expect(api.challengeAndVerify).toHaveBeenCalledTimes(1);
  });
});

describe("register", () => {
  const refuses = (message: string, status: number) => api.rpc.mockResolvedValue({ data: null, error: { message, code: "" }, status });

  it("registers the factor", async () => {
    expect(await register("f")).toEqual({ ok: true });
    expect(api.rpc.mock.calls).toEqual([["team_mfa_register", { factor: "f" }]]);
  });
  it.each([
    ["linkyo:mailCodeRequired", 400, "mail"],
    ["linkyo:resetRequired", 400, "reset"],
    ["linkyo:mfaRequired", 403, "failed"],
    ["TypeError: Failed to fetch", 0, "network"],
    ["anything else", 500, "failed"],
  ] as const)("reads %s", async (message, status, word) => {
    refuses(message, status);
    expect(await register("f")).toEqual({ ok: false, error: word });
  });
});
