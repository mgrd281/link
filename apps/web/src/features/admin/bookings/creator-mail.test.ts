import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EmailSendError, type EmailMessage, type EmailSender } from "@/features/email/types";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

const { handOver } = await import("../mail");
const { mailCancelledCreator } = await import("./creator-mail");

/*
 * The e-mail to a creator whose future bookings the team cancelled. The database is supabase-js itself over a stand-in
 * for the network, so the test sees what is asked, not how it is written; the local stack answers the same questions in
 * e2e/bookings-admin-real-app.spec.ts.
 */

const CUSTOMER = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const PROFILE = { username: "mila", locale: "de" };
const DECISION = { decided_at: "2027-01-30T10:00:00+00:00", ground: "terms", reason: "Verkauft Termine, die es nicht gibt." };
const USER = { id: CUSTOMER, aud: "authenticated", email: "mila@example.com" };

type Reply = [status: number, body: unknown] | "down";
let replies: Record<"profiles" | "moderation_decisions" | "users", Reply>;
const asked: { path: string; query: URLSearchParams; key: string | null }[] = [];
const network: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  asked.push({ path: url.pathname, query: url.searchParams, key: new Headers(init?.headers).get("apikey") });
  const reply = replies[(["profiles", "moderation_decisions", "users"] as const).find((name) => url.pathname.includes(name)) ?? "users"];
  if (reply === "down") return Promise.reject(new TypeError("fetch failed for mila@example.com"));
  return Promise.resolve(Response.json(reply[1], { status: reply[0] }));
};
const db = () => createClient("http://db.example", "server-key", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: network } }) as Db;

const sent: EmailMessage[] = [];
let sender: EmailSender;
let delivers = true;
const mail = (cancelled = 3, connect: () => Db = db) =>
  mailCancelledCreator(CUSTOMER, cancelled, {
    db: connect,
    handOver: (message, failure) => handOver(message, failure, { sender: () => sender, delivers: () => delivers }),
    now: () => new Date("2027-02-03T12:00:00Z"),
  });
const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

beforeEach(() => {
  replies = { profiles: [200, [PROFILE]], moderation_decisions: [200, [DECISION]], users: [200, USER] };
  asked.length = sent.length = 0;
  delivers = true;
  sender = {
    send: (message) => {
      sent.push(message);
      return Promise.resolve({ id: "1" });
    },
  };
  errors.mockClear();
});

describe("the creator's e-mail about a mass cancellation", () => {
  it("goes to the account's own address, with the count, the day and the decision that stopped the bookings", async () => {
    expect(await mail()).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "mila@example.com", locale: "de", tag: "bookings-cancelled", subject: "Wir haben 3 künftige Buchungen auf deiner Seite abgesagt" });
    expect(sent[0]?.text).toMatch(/am 03\.02\.2027 3 künftige Buchungen auf deiner Seite \S+\/mila abgesagt/);
    expect(sent[0]?.text).toContain("Entscheidung vom 30.01.2027");
    expect(sent[0]?.text).toContain(DECISION.reason);
    expect(errors).not.toHaveBeenCalled();
  });

  it("is in the language of the account", async () => {
    replies.profiles = [200, [{ ...PROFILE, locale: "ar" }]];
    expect(await mail(2)).toBe(true);
    expect(sent[0]).toMatchObject({ locale: "ar", subject: "ألغينا حجزين قادمين على صفحتك" });
    replies.profiles = [200, [{ ...PROFILE, locale: "en" }]];
    await mail(1);
    expect(sent[1]).toMatchObject({ locale: "en", subject: "We cancelled 1 future booking on your page" });
  });

  it("asks as the server for this account alone: the newest decision in force that stops bookings, never another block's", async () => {
    await mail();
    expect(asked.map(({ path }) => path).sort()).toEqual([`/auth/v1/admin/users/${CUSTOMER}`, "/rest/v1/moderation_decisions", "/rest/v1/profiles"]);
    expect(new Set(asked.map(({ key }) => key))).toEqual(new Set(["server-key"]));
    const decision = asked.find(({ path }) => path.endsWith("moderation_decisions"))?.query;
    expect(Object.fromEntries(decision ?? [])).toEqual({
      select: "decided_at,ground,reason",
      profile_id: `eq.${CUSTOMER}`,
      lifted_at: "is.null",
      or: '(action.in.(suspend,unpublish),and(action.eq.hide_block,block_id.eq."profile.bookings"))',
      order: "decided_at.desc",
      limit: "1",
    });
    expect(asked.find(({ path }) => path.endsWith("profiles"))?.query.get("id")).toBe(`eq.${CUSTOMER}`);
  });

  it("is not sent without a decision, a profile or an address: false, and nothing went wrong", async () => {
    for (const missing of [{ moderation_decisions: [200, []] }, { profiles: [200, []] }, { users: [200, { ...USER, email: "" }] }] satisfies Partial<typeof replies>[]) {
      const all = { ...replies };
      Object.assign(replies, missing);
      expect(await mail(), Object.keys(missing).join()).toBe(false);
      replies = all;
    }
    expect(sent).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });

  it("answers false when a read fails, and logs which one, never a name or an address", async () => {
    const refused: Reply = [403, { code: "42501", message: "permission denied for mila@example.com" }];
    for (const [table, reply, word] of [
      ["profiles", refused, "profile: 42501"],
      ["moderation_decisions", refused, "decision: 42501"],
      ["users", [404, { error_code: "user_not_found", msg: "no mila@example.com" }], "address: user_not_found"],
    ] satisfies [keyof typeof replies, Reply, string][]) {
      const all = { ...replies };
      replies[table] = reply;
      errors.mockClear();
      expect(await mail(), table).toBe(false);
      expect(errors.mock.calls, table).toEqual([[JSON.stringify({ evt: "bookings_cancelled_mail_failed", error: word })]]);
      replies = all;
    }
    for (const table of ["profiles", "moderation_decisions", "users"] as const) {
      const all = { ...replies };
      replies[table] = "down";
      errors.mockClear();
      // supabase-js asks again a few times before it gives up: not in real time here.
      vi.useFakeTimers();
      const answer = mail();
      await vi.runAllTimersAsync();
      vi.useRealTimers();
      expect(await answer, `${table} down`).toBe(false);
      expect(errors, `${table} down`).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(errors.mock.calls), `${table} down`).not.toContain("mila");
      replies = all;
    }
    expect(sent).toEqual([]);
  });

  it("answers false without the server's key, when the transport refuses, and when it only stands in for one", async () => {
    expect(await mail(3, () => { throw new Error("SUPABASE_SECRET_KEY is not set"); })).toBe(false);
    sender = { send: () => Promise.reject(new Error("TEM answered 503")) };
    expect(await mail()).toBe(false);
    expect(errors.mock.calls.map(([line]) => (JSON.parse(line as string) as { error: string }).error)).toEqual(["SUPABASE_SECRET_KEY is not set", "TEM answered 503"]);
    sender = { send: () => Promise.resolve({ id: "log" }) };
    delivers = false;
    expect(await mail()).toBe(false);
  });

  it("answers null when the transport may have taken it: no answer, an answer without an id, a 408 or a 5xx other than 503", async () => {
    const refuses = async (failure: "permanent" | "transient", status?: number) => {
      sender = { send: () => Promise.reject(new EmailSendError("TEM", failure, status)) };
      return mail();
    };
    for (const [failure, status] of [["transient"], ["permanent", 200], ["transient", 408], ["transient", 500], ["transient", 502], ["transient", 504]] as const) expect(await refuses(failure, status), `${failure} ${String(status)}`).toBeNull();
    // Refused, or not taken: it did not go out.
    for (const [failure, status] of [["permanent"], ["permanent", 400], ["permanent", 401], ["permanent", 403], ["transient", 429], ["transient", 503]] as const) expect(await refuses(failure, status), `${failure} ${String(status)}`).toBe(false);
    expect(errors).toHaveBeenCalledTimes(12);
  });
});
