import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isSkipped, skipForNow } from "@/features/admin/mfa/skip";

import { SupabaseAccountStore } from "./supabase-store";

/* A new e-mail address with real accounts: what Supabase refuses, in the words the settings have. */
const updateUser = vi.fn();
const client = { auth: { updateUser, onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }) } };
const change = () => new SupabaseAccountStore(() => client as never, () => ({}) as never).changeEmail(" Neu@Example.com ");

beforeEach(() => {
  vi.stubGlobal("window", { location: { origin: "https://linkyo.example" } });
  updateUser.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("changing the e-mail address", () => {
  it("counts once the link in the e-mail is opened", async () => {
    updateUser.mockResolvedValue({ error: null });
    expect(await change()).toEqual({ ok: true, pending: "confirmEmail" });
    expect(updateUser.mock.calls[0]?.[0]).toEqual({ email: "neu@example.com" });
  });

  it.each([
    // A team member with a second step: Supabase wants a session raised by its code first.
    [{ code: "insufficient_aal", status: 401 }, "secondStepFirst"],
    [{ code: "email_exists", status: 422 }, "emailTaken"],
    [{ code: "email_address_invalid", status: 400 }, "invalidEmail"],
    [{ code: "over_email_send_rate_limit", status: 429 }, "tooManyAttempts"],
    [{ status: 500 }, "serverError"],
  ])("reads %o", async (error, word) => {
    updateUser.mockResolvedValue({ error });
    expect(await change()).toEqual({ ok: false, error: word });
  });

  it("makes the team area ask for the code again, though the member said later there", async () => {
    skipForNow("u1");
    updateUser.mockResolvedValue({ error: { code: "email_exists", status: 422 } });
    await change();
    expect(isSkipped("u1")).toBe(true);
    updateUser.mockResolvedValue({ error: { code: "insufficient_aal", status: 401 } });
    await change();
    expect(isSkipped("u1")).toBe(false);
  });
});
