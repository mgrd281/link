import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/prepared (E-06): with real accounts, whether the team prepared a page for an address is
 * no answer for strangers. Everyone but the team gets 404 (signed out, or signed in without a team
 * role, or a member whose second step is missing, H2.1); a team member's session gets the answer. The
 * demo's team token opens nothing there. A demo build answers as before.
 */

const state = vi.hoisted((): { accounts: boolean; asked: number; me: Record<string, unknown> } => ({ accounts: true, asked: 0, me: {} }));

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.accounts;
  },
}));

vi.mock("@/lib/server/user", () => ({
  requireUser: (request: Request) => {
    const header = request.headers.get("authorization");
    if (header !== "Bearer member-session" && header !== "Bearer creator-session") return Promise.resolve(Response.json({ ok: false, error: "unauthorized" }, { status: 401 }));
    return Promise.resolve({
      user: { id: "u1", email: "mara@example.com" },
      db: { rpc: () => Promise.resolve({ data: header === "Bearer member-session" ? state.me : null, error: null }) },
    });
  },
}));

// The lookup itself (claim.ts) is not under test here: a match for one address, none for the rest.
vi.mock("@/features/previews/claim", () => ({
  findPrepared: (input: { email: string }) => {
    state.asked += 1;
    return input.email === "juna@example.com" ? { kind: "reserved" } : { kind: "none" };
  },
}));

const { POST } = await import("./route");
const { teamToken } = await import("@/features/admin/server");

/** The part `admin_me()` answers about the second step (features/admin/mfa/answers.ts). */
const SECOND_STEP = (ok: boolean) => ({ required: true, ok, here: ok, state: "registered", factor: "f1", mailFresh: false });

const ask = (authorization?: string) =>
  POST(
    new Request("http://localhost/api/prepared", {
      method: "POST",
      headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) },
      body: JSON.stringify({ email: "juna@example.com", username: "juna", locale: "de" }),
    }),
  );

beforeEach(() => {
  state.accounts = true;
  state.asked = 0;
  state.me = { role: "owner" };
  vi.stubEnv("LINKYO_ADMIN_CODE_SHA256", createHash("sha256").update("local-test-team-code").digest("hex"));
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/prepared", () => {
  it("answers 404 with real accounts to a visitor who is signed out, or signed in without a team role, and looks nothing up", async () => {
    for (const authorization of [undefined, "Bearer creator-session", "Bearer forged", `Bearer ${"0".repeat(64)}`]) {
      const response = await ask(authorization);
      expect(response.status, authorization).toBe(404);
      expect(await response.json()).toEqual({ kind: "none" });
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(state.asked).toBe(0);
  });

  it("answers a team member's own session, whether the second step is not in the database yet or passed", async () => {
    for (const mfa of [undefined, SECOND_STEP(true)]) {
      state.me = { role: "owner", ...(mfa ? { mfa } : {}) };
      const member = await ask("Bearer member-session");
      expect(member.status).toBe(200);
      expect(await member.json()).toEqual({ kind: "reserved" });
    }
    expect(state.asked).toBe(2);
  });

  it("answers 404 to a member whose session has not passed the second step", async () => {
    state.me = { role: "owner", mfa: SECOND_STEP(false) };
    expect((await ask("Bearer member-session")).status).toBe(404);
    expect(state.asked).toBe(0);
  });

  it("answers 404 to the demo's team token with real accounts: it would walk past the second step", async () => {
    const response = await ask(`Bearer ${teamToken()}`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ kind: "none" });
    expect(state.asked).toBe(0);
  });

  it("answers anyone in a demo build (no real accounts), with or without the team token, as before", async () => {
    state.accounts = false;
    expect((await ask(`Bearer ${teamToken()}`)).status).toBe(200);
    vi.stubEnv("LINKYO_ADMIN_CODE_SHA256", "");
    const response = await ask();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ kind: "reserved" });
  });
});
