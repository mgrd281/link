import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";

import type * as Auth from "@/features/account/server/auth";
import type * as Referrals from "@/features/account/server/referrals";

/**
 * POST /api/auth/verify: an account that is not active gets no session ("suspended") and a failed
 * sign-in in the log. A profile that could not be read says nothing about the account: the generic
 * server error ("try again"), the session just opened ended, and nothing logged as failed. Before, a
 * failed read answered "suspended", which the iPhone app shows as a final word.
 */

interface State {
  /** The account's `profiles.status`; `null`: no profile row. */
  status: string | null;
  /** Reading the profile fails (the database could not be reached). */
  readFails: boolean;
  logged: string[];
  /** Sessions ended on the server: "<token> <scope>". */
  revoked: string[];
  /** What the first page was made from: the newest choices, one entry for each account that got one. */
  firstSites: unknown[];
  /** `ensureFirstSite` could not tell whether a page waits (H3.4): it wrote nothing. */
  firstSiteFails: boolean;
  /** The friend's code each invite was settled with, and how many sign-ins the log had by then. */
  settled: unknown[];
  /** The code was wrong or expired. */
  wrongCode: boolean;
  /** What `team_mail_proof` was asked with (H2.1), and how it answers. */
  proofs: unknown[];
  proofError: { code: string; message: string } | null;
}

const state = vi.hoisted((): State => ({ status: "active", readFails: false, logged: [], revoked: [], firstSites: [], firstSiteFails: false, settled: [], wrongCode: false, proofs: [], proofError: null }));

const SESSION_ID = "5e551011-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const tokenWith = (claims: object) => `a.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.b`;
const session = { access_token: tokenWith({ session_id: SESSION_ID }), refresh_token: "r1" };
const user = { id: "u1", email: "mira@example.com" };

vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  anonServerSupabase: () => ({
    auth: {
      verifyOtp: () => Promise.resolve(state.wrongCode ? { data: { user: null, session: null }, error: { status: 403, message: "Token has expired or is invalid" } } : { data: { user, session }, error: null }),
      signInWithPassword: () => Promise.resolve({ data: { user, session }, error: null }),
    },
  }),
  serviceSupabase: () => ({
    rpc: (name: string, args: unknown) => {
      if (name !== "team_mail_proof") return Promise.resolve({ data: 0, error: null });
      state.proofs.push(args);
      return Promise.resolve({ data: state.proofError ? null : true, error: state.proofError });
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve(
              state.readFails
                ? { data: null, error: { message: "TypeError: fetch failed", code: "" } }
                : { data: state.status === null ? null : { status: state.status }, error: null },
            ),
        }),
      }),
    }),
    auth: {
      admin: {
        // auth-js ends every session of the account when no scope is given (its default is global).
        signOut: (token: string, scope?: string) => {
          state.revoked.push(`${token} ${scope ?? "global"}`);
          return Promise.resolve({ error: null });
        },
      },
    },
  }),
}));
vi.mock("@/features/account/server/first-site", () => ({
  startSchema: z.object({ kind: z.string().max(40), theme: z.record(z.string(), z.unknown()), displayName: z.string().max(60).optional() }),
  ensureFirstSite: (_service: unknown, _user: unknown, latest: unknown) => {
    state.firstSites.push(latest);
    return Promise.resolve(!state.firstSiteFails);
  },
}));
vi.mock("@/features/account/server/referrals", async (importOriginal) => ({
  ...(await importOriginal<typeof Referrals>()),
  settleReferral: (_service: unknown, _id: string, ref: unknown) => {
    // After the sign-in is in the log: the database's checks read it.
    state.settled.push([ref, state.logged.length]);
    return Promise.resolve();
  },
}));
vi.mock("@/features/account/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof Auth>()),
  isBlocked: () => Promise.resolve(false),
  recordSignIn: (_service: unknown, input: { result: string }) => {
    state.logged.push(input.result);
    return Promise.resolve();
  },
}));

const { POST } = await import("./route");

const body = { email: "mira@example.com", code: "123456", deviceId: "dev_0123456789ab" };
/** One address a try, so the route's own limit (ten tries an address) stays out of these tests. */
let tries = 0;
const signIn = async (extra: object = {}) => {
  tries += 1;
  const typed = { ...body, ...extra, email: `mira${String(tries)}@example.com` };
  const response = await POST(new Request("http://localhost/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(typed) }));
  return { status: response.status, body: (await response.json()) as unknown, store: response.headers.get("cache-control") };
};

beforeEach(() => {
  state.status = "active";
  state.readFails = false;
  state.logged = [];
  state.revoked = [];
  state.firstSites = [];
  state.firstSiteFails = false;
  state.settled = [];
  state.wrongCode = false;
  state.proofs = [];
  state.proofError = null;
  session.access_token = tokenWith({ session_id: SESSION_ID });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/auth/verify", () => {
  it("an active account: the session, a successful sign-in in the log", async () => {
    expect(await signIn()).toEqual({ status: 200, body: { ok: true, session }, store: "no-store" });
    expect(state.logged).toEqual(["success"]);
    expect(state.revoked).toEqual([]);
  });

  it("hands on what was chosen last in this browser, for an account that has no page yet; nothing of it for somebody who signs in", async () => {
    const signUp = { username: "mira-lind", invite: "mira-page", start: { kind: "beauty", theme: { template: "pulse" }, displayName: "Mira" }, ref: "abcdefgh" };
    expect((await signIn({ locale: "en", signUp })).status).toBe(200);
    expect((await signIn({ locale: "en" })).status).toBe(200);
    // An older page still open in a browser sends the friend's code alone.
    expect((await signIn({ signUp: { ref: "abcdefgh" } })).status).toBe(200);
    expect(state.firstSites).toEqual([{ locale: "en", ...signUp }, undefined, { ref: "abcdefgh" }]);
  });

  it("settles the invite with the friend's code of this browser, in any case, once the sign-in is in the log", async () => {
    expect((await signIn({ signUp: { username: "mira", ref: " ABCDEFGH " } })).status).toBe(200);
    expect((await signIn()).status).toBe(200);
    expect(state.settled).toEqual([["abcdefgh", 1], [undefined, 2]]);
  });

  it.each([["suspended"], ["deleted"], [null]])("profile status %s: suspended, the session ended, a failed sign-in in the log", async (status) => {
    state.status = status;
    expect(await signIn()).toEqual({ status: 200, body: { ok: false, error: "suspended" }, store: "no-store" });
    expect(state.revoked).toEqual([`${session.access_token} global`]);
    expect(state.logged).toEqual(["failed"]);
    expect(state.firstSites).toEqual([]);
  });

  // Supabase takes a code once: "try again" would send the same digits, and hear that they do not match.
  it("the first page could not be made: the code is spent, the session ended, nothing logged", async () => {
    state.firstSiteFails = true;
    const response = await signIn();
    expect([response.status, response.body]).toEqual([502, { ok: false, error: "codeSpent" }]);
    expect(state.revoked).toEqual([`${session.access_token} local`]);
    expect(state.logged).toEqual([]);
  });

  it("the profile could not be read: the code is spent, never suspended; the session ended, nothing logged as failed", async () => {
    state.readFails = true;
    expect(await signIn()).toEqual({ status: 502, body: { ok: false, error: "codeSpent" }, store: "no-store" });
    // Only that one session (scope local): the account's other sessions, the app's own among them, stay.
    expect(state.revoked).toEqual([`${session.access_token} local`]);
    expect(state.logged).toEqual([]);
    expect(state.firstSites).toEqual([]);
  });
});

/**
 * H2.1: a member of the team may set up the second step only in a session whose code they typed from their mailbox. Every
 * way of signing in gives the same mark in the token (`amr` "otp"), so only this route can tell the database.
 */
describe("the proof that the code was typed", () => {
  it("keeps it after a good code, for this account and this very session", async () => {
    expect((await signIn()).status).toBe(200);
    expect(state.proofs).toEqual([{ member: user.id, signed_in_session: SESSION_ID }]);
  });

  it("keeps none after a wrong code, for an account that is not active, or when the profile could not be read", async () => {
    state.wrongCode = true;
    expect((await signIn()).body).toEqual({ ok: false, error: "invalidCode" });
    state.wrongCode = false;
    for (const status of ["suspended", null]) {
      state.status = status;
      expect((await signIn()).body).toEqual({ ok: false, error: "suspended" });
    }
    state.status = "active";
    state.readFails = true;
    expect((await signIn()).status).toBe(502);
    expect(state.proofs).toEqual([]);
  });

  it("asks nothing without a session id to keep it for", async () => {
    session.access_token = tokenWith({});
    expect((await signIn()).status).toBe(200);
    expect(state.proofs).toEqual([]);
  });

  it("changes nothing on a database without the function; any other error is one line with its code, and signing in goes on", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.proofError = { code: "PGRST202", message: "Could not find the function public.team_mail_proof" };
    expect(await signIn()).toEqual({ status: 200, body: { ok: true, session }, store: "no-store" });
    expect(log).not.toHaveBeenCalled();
    state.proofError = { code: "57014", message: `canceling statement for ${user.email}` };
    expect(await signIn()).toEqual({ status: 200, body: { ok: true, session }, store: "no-store" });
    expect(log.mock.calls).toEqual([["team_mail_proof failed", "57014"]]);
    expect(state.logged).toEqual(["success", "success"]);
  });

  it("is kept nowhere else: not by the link, the password or the app's hand-off", () => {
    const src = path.join(import.meta.dirname, "../../../..");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.endsWith("database.types.ts"));
    const naming = (word: string) => files.filter((file) => readFileSync(path.join(src, file), "utf8").includes(word)).sort();
    expect(files.length).toBeGreaterThan(500);
    expect(naming("team_mail_proof")).toEqual(["features/account/server/auth.ts"]);
    expect(naming("teamMailProof(")).toEqual(["app/api/auth/verify/route.ts", "features/account/server/auth.ts"]);
  });
});
