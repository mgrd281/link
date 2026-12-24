import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/auth/code, asked a second time by somebody who signs up: the first code has made the account and taken the
 * name, so "send a new code" used to answer "this address is already taken" and no second e-mail ever went out.
 */
interface Account {
  id: string;
  username: string;
  email: string;
  site: boolean;
}
interface State {
  accounts: Account[];
  /** The table, or "users", that does not answer. */
  down: string | null;
  /** Another request makes this account just after the name was found free. */
  meanwhile: Account | null;
  sent: { email: string; options: { shouldCreateUser: boolean; data?: { username: string }; emailRedirectTo: string } }[];
}
const state = vi.hoisted((): State => ({ accounts: [], down: null, meanwhile: null, sent: [] }));
const DOWN = { data: null, error: { message: "TypeError: fetch failed", code: "" } };

vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/features/account/server/auth", async (original) => ({ ...(await original<object>()), isBlocked: () => Promise.resolve(false) }));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (_name: string, { candidate }: { candidate: string }) =>
      Promise.resolve({ data: candidate === "mail" ? "reservedUsername" : state.accounts.some(({ username }) => username === candidate) ? "usernameTaken" : "ok", error: null }),
    from: (table: string) => ({
      select: () => ({
        eq: (_column: string, value: string) => ({
          maybeSingle: () => {
            if (state.down === table) return Promise.resolve(DOWN);
            const found = table === "profiles" ? state.accounts.find(({ username }) => username === value) : state.accounts.find(({ id, site }) => id === value && site);
            return Promise.resolve({ data: found ? { id: found.id, profile_id: found.id } : null, error: null });
          },
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: (id: string) =>
          Promise.resolve(state.down === "users" ? { data: { user: null }, error: { message: "fetch failed" } } : { data: { user: { email: state.accounts.find((account) => account.id === id)?.email } }, error: null }),
      },
    },
  }),
  anonServerSupabase: () => ({
    auth: {
      signInWithOtp: (input: State["sent"][number]) => {
        if (state.meanwhile) {
          state.accounts.push(state.meanwhile);
          state.meanwhile = null;
          return Promise.resolve({ error: { status: 500, code: "unexpected_failure", message: "Database error saving new user" } });
        }
        state.sent.push(input);
        const username = input.options.data?.username;
        if (input.options.shouldCreateUser && username) state.accounts.push({ id: `u${String(state.accounts.length + 1)}`, username, email: input.email, site: false });
        return Promise.resolve({ error: null });
      },
    },
  }),
}));

const { POST } = await import("./route");

let visitor = 0;
const signUp = async (username: string, email: string) => {
  visitor += 1;
  const response = await POST(
    new Request("http://localhost/api/auth/code", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${String(visitor)}` },
      body: JSON.stringify({ email, locale: "de", deviceId: "dev_0123456789ab", signUp: { username, ref: "abcdefgh" } }),
    }),
  );
  return (await response.json()) as unknown;
};
const SENT = { ok: true, pending: "code" };

beforeEach(() => {
  state.accounts = [];
  state.down = null;
  state.meanwhile = null;
  state.sent = [];
});

describe("POST /api/auth/code: a new code while signing up", () => {
  it("sends a second code to the account the first one made, and makes no other", async () => {
    expect(await signUp("mira", "mira@example.com")).toEqual(SENT);
    expect(await signUp("mira", " Mira@Example.com ")).toEqual(SENT);
    expect(state.accounts).toHaveLength(1);
    expect(state.sent.map(({ email, options }) => [email, options.shouldCreateUser, options.data?.username])).toEqual([
      ["mira@example.com", true, "mira"],
      ["mira@example.com", false, undefined],
    ]);
    // Both e-mails lead to the same place.
    expect(state.sent[1]?.options.emailRedirectTo).toBe(state.sent[0]?.options.emailRedirectTo);
  });

  it("says taken to everybody else: another address, and a finished account's own", async () => {
    state.accounts = [
      { id: "u1", username: "mira", email: "mira@example.com", site: false },
      { id: "u2", username: "tom", email: "tom@example.com", site: true },
    ];
    expect(await signUp("mira", "eve@example.com")).toEqual({ ok: false, error: "usernameTaken" });
    expect(await signUp("tom", "tom@example.com")).toEqual({ ok: false, error: "usernameTaken" });
    expect(await signUp("mail", "eve@example.com")).toEqual({ ok: false, error: "reservedUsername" });
    expect(state.sent).toEqual([]);
  });

  it.each(["profiles", "sites", "users"])("sends nothing and asks to try again when %s could not be read", async (down) => {
    state.accounts = [{ id: "u1", username: "mira", email: "mira@example.com", site: false }];
    state.down = down;
    expect(await signUp("mira", "mira@example.com")).toEqual({ ok: false, error: "serverError" });
    expect(state.sent).toEqual([]);
  });

  it("answers the second of two first requests at once like the first, which made the account and sent the code", async () => {
    state.meanwhile = { id: "u1", username: "mira", email: "mira@example.com", site: false };
    expect(await signUp("mira", "mira@example.com")).toEqual(SENT);
  });

  it("still says taken when somebody else was faster, and asks to try again when nobody could say who", async () => {
    state.meanwhile = { id: "u1", username: "mira", email: "eve@example.com", site: false };
    expect(await signUp("mira", "mira@example.com")).toEqual({ ok: false, error: "usernameTaken" });
    state.accounts = [];
    state.meanwhile = { id: "u1", username: "mira", email: "mira@example.com", site: false };
    state.down = "users";
    expect(await signUp("mira", "mira@example.com")).toEqual({ ok: false, error: "serverError" });
  });
});
