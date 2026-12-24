import { beforeEach, describe, expect, it, vi } from "vitest";

/** POST /api/auth/code and the pages the team prepared (H3.4): the database is asked too, and silence sends nothing. */
interface State {
  claim: Record<string, unknown>;
  asked: unknown[];
  sent: { data?: { username?: string } }[];
}
const state = vi.hoisted((): State => ({ claim: { kind: "none" }, asked: [], sent: [] }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/features/previews/server/claim-anywhere", () => ({
  findPreparedAnywhere: (input: unknown) => {
    state.asked.push(input);
    return Promise.resolve(state.claim);
  },
}));
vi.mock("@/features/previews/claim", () => ({ findPrepared: () => ({ kind: "none" }) }));
vi.mock("@/features/account/server/auth", async (original) => ({ ...(await original<object>()), isBlocked: () => Promise.resolve(false) }));
vi.mock("@/lib/server/shared-limit", () => ({ sharedLimit: () => ({ take: () => Promise.resolve({ ok: true }), hold: () => ({ count: () => Promise.resolve(), release: () => undefined }) }) }));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({ rpc: () => Promise.resolve({ data: "ok", error: null }) }),
  anonServerSupabase: () => ({
    auth: {
      signInWithOtp: (input: { options: { data?: { username?: string } } }) => {
        state.sent.push(input.options);
        return Promise.resolve({ error: null });
      },
    },
  }),
}));

const { POST } = await import("./route");

const signUp = async () => {
  const body = { email: "Mira@example.com", locale: "de", deviceId: "dev_0123456789ab", signUp: { username: "mira", invite: "juna-neu" } };
  const response = await POST(new Request("http://localhost/api/auth/code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  return (await response.json()) as unknown;
};

beforeEach(() => {
  state.claim = { kind: "none" };
  state.asked = [];
  state.sent = [];
});

describe("POST /api/auth/code: a prepared page", () => {
  it("asks about the address, the name and the invite, and takes a match's name", async () => {
    state.claim = { kind: "match", username: "juna" };
    expect(await signUp()).toMatchObject({ ok: true, pending: "code" });
    expect(state.asked).toEqual([{ email: "mira@example.com", username: "mira", invite: "juna-neu", locale: "de" }]);
    expect(state.sent[0]?.data?.username).toBe("juna");
  });

  it.each([
    ["mismatch", "inviteMismatch"],
    ["reserved", "reservedForCreator"],
    ["unanswered", "serverError"],
  ])("%s: %s, and no e-mail", async (kind, error) => {
    state.claim = { kind };
    expect(await signUp()).toEqual({ ok: false, error });
    expect(state.sent).toEqual([]);
  });
});
