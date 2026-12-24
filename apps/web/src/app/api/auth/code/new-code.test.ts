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
  confirmed?: boolean;
}
interface State {
  /** What the team's prepared pages say about this person (H3.4). */
  claim: { kind: string; username?: string };
  /** The addresses the team keeps for somebody else. */
  kept: string[];
  accounts: Account[];
  /** The table, "users" or "rename" that does not answer. */
  down: string | null;
  /** Another request makes this account just after the name was found free. */
  meanwhile: Account | null;
  sent: { email: string; options: { shouldCreateUser: boolean; data?: { username: string }; emailRedirectTo: string } }[];
}
const state = vi.hoisted((): State => ({ claim: { kind: "none" }, kept: [], accounts: [], down: null, meanwhile: null, sent: [] }));
const DOWN = { data: null, error: { message: "TypeError: fetch failed", code: "" } };

vi.mock("@/features/previews/server/claim-anywhere", () => ({
  findPreparedAnywhere: ({ email, username }: { email: string; username: string }) =>
    Promise.resolve(email !== "" && state.claim.kind !== "none" ? state.claim : { kind: state.kept.includes(username) ? "reserved" : "none" }),
}));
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
      update: ({ username }: { username: string }) => ({
        eq: (_id: string, id: string) => ({
          eq: (_username: string, was: string) => {
            if (state.down === "rename") return Promise.resolve(DOWN);
            for (const account of state.accounts) if (account.id === id && account.username === was) account.username = username;
            return Promise.resolve({ error: null });
          },
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: (id: string) => {
          const account = state.accounts.find((candidate) => candidate.id === id);
          return Promise.resolve(
            state.down === "users"
              ? { data: { user: null }, error: { message: "fetch failed" } }
              : { data: { user: { email: account?.email, ...(account?.confirmed ? { email_confirmed_at: "2026-12-24T10:00:00Z" } : {}) } }, error: null },
          );
        },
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
        // One account a mailbox: for one that has it, only another code goes out.
        if (input.options.shouldCreateUser && username && !state.accounts.some(({ email }) => email === input.email)) state.accounts.push({ id: `u${String(state.accounts.length + 1)}`, username, email: input.email, site: false });
        return Promise.resolve({ error: null });
      },
    },
  }),
}));

const { POST } = await import("./route");

let visitor = 0;
interface Answer {
  ok: boolean;
  pending?: string;
  error?: string;
  held?: string;
}
interface Earlier {
  email: string;
  held: string;
}
const ask = async (username: string, email: string, earlier?: Earlier): Promise<Answer> => {
  visitor += 1;
  const response = await POST(
    new Request("http://localhost/api/auth/code", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${String(visitor)}` },
      body: JSON.stringify({ email, locale: "de", deviceId: "dev_0123456789ab", signUp: { username, ref: "abcdefgh", earlier } }),
    }),
  );
  return (await response.json()) as Answer;
};
/** The answer without the browser's own word (`held`), which is there whenever a code went out. */
const signUp = async (username: string, email: string, earlier?: Earlier) => {
  const { held, ...answer } = await ask(username, email, earlier);
  expect(typeof held, JSON.stringify(answer)).toBe(answer.ok ? "string" : "undefined");
  return answer;
};
const SENT = { ok: true, pending: "code" };

beforeEach(() => {
  state.claim = { kind: "none" };
  state.kept = [];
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

  it("sends it to an invited person whose first try stopped after the code, whatever name they type", async () => {
    state.claim = { kind: "match", username: "juna" };
    expect(await signUp("mira", "mira@example.com")).toEqual(SENT);
    expect(state.accounts.map(({ username }) => username)).toEqual(["juna"]);
    expect(await signUp("mira-neu", "mira@example.com")).toEqual(SENT);
    expect(state.sent[1]?.options.shouldCreateUser).toBe(false);
    expect(state.accounts).toHaveLength(1);
  });

  it("lets an invited person choose when somebody else has the address the team prepared", async () => {
    state.claim = { kind: "match", username: "juna" };
    state.kept = ["ronja"];
    state.accounts = [{ id: "u1", username: "juna", email: "eve@example.com", site: true }];
    expect(await signUp("juna", "mira@example.com")).toEqual({ ok: false, error: "usernameTaken" });
    expect(await signUp("ronja", "mira@example.com")).toEqual({ ok: false, error: "reservedForCreator" });
    expect(await signUp("mail", "mira@example.com")).toEqual({ ok: false, error: "reservedUsername" });
    expect(state.sent).toEqual([]);
    expect(await signUp("mira", "mira@example.com")).toEqual(SENT);
    expect(await signUp("mira", "mira@example.com")).toEqual(SENT);
    expect(state.accounts.map(({ email, username }) => [email, username])).toEqual([
      ["eve@example.com", "juna"],
      ["mira@example.com", "mira"],
    ]);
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

/**
 * Somebody mistypes their e-mail address, goes back and puts it right: the account of the wrong one holds the page address
 * they chose, so they read "this address is already taken" about their own for 7 days.
 */
describe("POST /api/auth/code: a mistyped e-mail address put right", () => {
  const TAKEN = { ok: false, error: "usernameTaken" };
  const [wrong, right] = ["mria@example.com", "mira@example.com"];
  /** The form's request with the wrong address, and what it may say of it next time. */
  const mistype = async (): Promise<Earlier> => ({ email: ` ${wrong.toUpperCase()} `, held: (await ask("mira", wrong)).held ?? "" });
  const names = () => state.accounts.map(({ email, username }) => [email, username]);

  it("takes the page's address along, and the sign-up with the wrong one waits on under a neutral name", async () => {
    const earlier = await mistype();
    expect(await signUp("mira", right, earlier)).toEqual(SENT);
    expect(names()).toEqual([
      [wrong, "user-u1"],
      [right, "mira"],
    ]);
    expect(state.sent.map(({ email }) => email)).toEqual([wrong, right]);
  });

  it("says taken without the word, with somebody else's, and with one for another name or another e-mail address", async () => {
    const { held } = await mistype();
    const other = (await ask("tom", "tom@example.com")).held ?? "";
    for (const earlier of [undefined, { email: wrong, held: "" }, { email: wrong, held: other }, { email: "tom@example.com", held: other }, { email: "tom@example.com", held }, { email: wrong, held: `${held.slice(0, -1)}!` }])
      expect(await signUp("mira", right, earlier), JSON.stringify(earlier)).toEqual(TAKEN);
    expect(names()).toEqual([
      [wrong, "mira"],
      ["tom@example.com", "tom"],
    ]);
  });

  it.each([["has confirmed its e-mail address", { confirmed: true }], ["has its page", { site: true }]])("never takes it from an account that %s", async (_what, change) => {
    const earlier = await mistype();
    Object.assign(state.accounts[0] ?? {}, change);
    expect(await signUp("mira", right, earlier)).toEqual(TAKEN);
    expect(names()).toEqual([[wrong, "mira"]]);
  });

  // Whoever asks for a code with somebody's e-mail address and page address gets the usual answer: its word looks like every
  // other and opens nothing, so nobody takes a name out of a sign-up they did not start.
  it("gives a word that opens nothing to a request that made no account", async () => {
    const first = await ask("mira", wrong);
    const again = await ask("mira", wrong);
    expect(again.held).toHaveLength(first.held?.length ?? 0);
    expect(again.held).not.toBe(first.held);
    expect(await signUp("mira", "eve@example.com", { email: wrong, held: again.held ?? "" })).toEqual(TAKEN);
    expect(await signUp("mira", right, { email: wrong, held: first.held ?? "" })).toEqual(SENT);
  });

  // The first request makes the account of a new mailbox and the second does not; for one with a finished account neither
  // does. A word that stayed the same in one of the two cases would tell a stranger which it is.
  it("is another word every time, whether or not the mailbox has an account", async () => {
    state.accounts = [{ id: "u9", username: "lena", email: "lena@example.com", site: true, confirmed: true }];
    const words = [];
    for (const [username, email] of [["free-1", "lena@example.com"], ["free-1", "lena@example.com"], ["free-2", "new@example.com"], ["free-2", "new@example.com"]] as const) words.push((await ask(username, email)).held);
    expect(new Set(words).size).toBe(4);
    expect(new Set(words.map((word) => word?.length)).size).toBe(1);
  });

  it("sends nothing and asks to try again when the database did not answer", async () => {
    const earlier = await mistype();
    state.down = "rename";
    expect(await signUp("mira", right, earlier)).toEqual({ ok: false, error: "serverError" });
    expect(names()).toEqual([[wrong, "mira"]]);
    expect(state.sent.map(({ email }) => email)).toEqual([wrong]);
  });
});
