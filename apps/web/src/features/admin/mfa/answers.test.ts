import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { mfaPassed, mfaRefusal, readMfa, type MfaStep } from "./answers";

/** `admin_me()` as the database answers it for a member, with the second step's part as given. */
const me = (mfa: unknown) => ({ role: "owner", email: "team@example.com", permissions: ["team.manage"], mfa });
const FACTOR = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const REGISTERED = { required: true, ok: true, here: true, state: "registered", factor: FACTOR, mailFresh: false };

describe("mfaRefusal", () => {
  it("reads the database's two words, whatever stands around them", () => {
    expect(mfaRefusal({ message: "linkyo:mfaRequired" })).toBe("mfaRequired");
    expect(mfaRefusal({ message: "linkyo:stepUpRequired" })).toBe("stepUpRequired");
    expect(mfaRefusal({ message: "admin_set_role failed: linkyo:stepUpRequired (42501)" })).toBe("stepUpRequired");
    expect(mfaRefusal(new Error("linkyo:mfaRequired"))).toBe("mfaRequired");
  });

  it("says nothing for every other refusal, and for no error at all", () => {
    for (const message of ["linkyo:forbidden", "linkyo:mfaRequiredSoon", "linkyo:mailCodeRequired", "linkyo:resetRequired", "mfaRequired", "stepUpRequired", ""]) {
      expect(mfaRefusal({ message }), message).toBeNull();
    }
    expect(mfaRefusal({})).toBeNull();
    expect(mfaRefusal({ message: undefined })).toBeNull();
    expect(mfaRefusal(null)).toBeNull();
    expect(mfaRefusal(undefined)).toBeNull();
  });
});

describe("readMfa", () => {
  it("reads each step, `state` as `step`", () => {
    const factors: Record<MfaStep, string | null> = { none: null, registered: FACTOR, foreign: FACTOR, lost: null };
    for (const [step, factor] of Object.entries(factors)) {
      expect(readMfa(me({ required: false, ok: true, here: false, state: step, factor, mailFresh: true })), step).toEqual({
        required: false,
        ok: true,
        here: false,
        step,
        factor,
        mailFresh: true,
      });
    }
    expect(readMfa(me(REGISTERED))).toEqual({ required: true, ok: true, here: true, step: "registered", factor: FACTOR, mailFresh: false });
  });

  it("is null while the migration is missing: no such key", () => {
    expect(readMfa({ role: "owner", email: "team@example.com", permissions: [] })).toBeNull();
  });

  it("is null for an answer it cannot read", () => {
    for (const answer of [null, undefined, "", "mfa", 1, true, []]) {
      expect(readMfa(answer), JSON.stringify(answer)).toBeNull();
      expect(readMfa(me(answer)), JSON.stringify(answer)).toBeNull();
    }
    for (const key of ["required", "ok", "here", "mailFresh"]) {
      for (const value of [undefined, null, "true", 1]) expect(readMfa(me({ ...REGISTERED, [key]: value })), `${key}: ${String(value)}`).toBeNull();
    }
    for (const factor of [undefined, 1, {}]) expect(readMfa(me({ ...REGISTERED, factor })), JSON.stringify(factor)).toBeNull();
  });

  it("is null for a state it does not know, an inherited name included", () => {
    for (const state of ["pending", "Registered", "", "toString", null, undefined, 1]) expect(readMfa(me({ ...REGISTERED, state })), String(state)).toBeNull();
  });
});

describe("mfaPassed", () => {
  it("is the database's own answer", () => {
    for (const state of ["none", "registered", "foreign", "lost"]) {
      for (const ok of [true, false]) expect(mfaPassed(me({ ...REGISTERED, state, ok })), `${state}: ${String(ok)}`).toBe(ok);
    }
  });

  it("is true on a database without the second step, which refuses nobody for want of it", () => {
    expect(mfaPassed({ role: "viewer", email: "team@example.com", permissions: [] })).toBe(true);
    expect(mfaPassed(me(null))).toBe(true);
  });

  it("is false whenever the answer says so, also when the rest of it cannot be read: the routes decide on it alone", () => {
    for (const mfa of [{ ok: false }, { ...REGISTERED, ok: false, state: "pending" }]) expect(mfaPassed(me(mfa)), JSON.stringify(mfa)).toBe(false);
  });
});

it("imports nothing: live.ts brings it into the dashboard's bundle", () => {
  expect(readFileSync(new URL("./answers.ts", import.meta.url), "utf8")).not.toMatch(/\bimport\b|\brequire\(/);
});
