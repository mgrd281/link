import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

import type { BookingRecord, TeamMail } from "./types";

/*
 * The team's five actions (contract B8 §4.4) against a stand-in for the route, the database and the code dialog: what
 * each sends, what each refusal becomes, and that a lost answer is looked up and never sent a second time.
 */

const live = vi.hoisted(() => ({ refreshLive: vi.fn(() => Promise.resolve(true)) }));
vi.mock("../live", async (actual) => ({ ...(await actual<object>()), refreshLive: live.refreshLive }));
const account = vi.hoisted(() => ({ email: "elke@example.com" }));
vi.mock("@/features/account/store", () => ({ accountStore: { getSnapshot: () => ({ status: "signedIn", account }), subscribe: () => () => undefined } }));
const config = vi.hoisted(() => ({ real: true }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return config.real;
  },
}));
vi.mock("@/lib/supabase/access-token", () => ({ accessToken: () => Promise.resolve("token-1") }));
const log = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock("../store", () => ({ adminStore: log, useAdminDb: () => null }));

interface DbError { code?: string; message: string; details?: string }
/** "hangs": no answer until the call is given up, then the word the library makes of that. */
type DbAnswer = { data: unknown; error: DbError | null } | "throws" | "hangs";
const db = vi.hoisted((): { calls: [string, unknown][]; answers: Record<string, unknown[]> } => ({ calls: [], answers: {} }));
vi.mock("@/lib/supabase/browser", () => ({
  browserSupabase: () => ({
    rpc: (name: string, args?: unknown) => {
      db.calls.push([name, args]);
      const answer = (db.answers[name]?.length ?? 0) > 1 ? db.answers[name]?.shift() : db.answers[name]?.[0];
      const given = new Promise<unknown>((resolve, reject) => {
        if (answer === "throws") reject(new Error("offline"));
        else if (answer !== "hangs") resolve(answer ?? { data: null, error: { code: "XX000", message: "not prepared" } });
      });
      const abortSignal = (signal: AbortSignal) =>
        Promise.race([given, new Promise((resolve) => signal.addEventListener("abort", () => resolve({ data: null, error: { code: "", message: "TimeoutError: signal timed out" } })))]);
      return Object.assign(given, { abortSignal });
    },
  }),
}));

const { stepUpAsk, STEP_UP_CANCELLED } = await import("../mfa/step-up");
const { bookingsTeam, errorWord } = await import("./actions");
const { summaryStore } = await import("./read");

const AT = "2026-12-24T12:00:00Z";
const MAIL: TeamMail = { id: "0b8f6a3e-0000-4000-8000-000000000001", kind: "confirmation", recipient: "visitor", state: "sent", delivery: "undeliverable", createdAt: AT, dueAt: AT, sentAt: AT, resendable: true };
const CREATED = { at: AT, actor: "visitor", action: "created", oldStartsAt: null, newStartsAt: null } as const;
const BEFORE: BookingRecord = {
  reference: "LY-4K7QX2", status: "confirmed", source: "visitor", service: "Beratung", minutes: 60, placeKind: "studio", placeLabel: "Atelier",
  startsAt: AT, endsAt: AT, createdAt: AT, creator: { id: "c1", username: "moritz", timeZone: "Europe/Berlin" },
  visitor: { name: "J•••", email: "j•••@e•••" }, visitorGone: null, visitorHears: true, events: [CREATED], mails: [MAIL], resendsLeft: 3, cancellable: true,
};
const event = (actor: "team" | "owner" | "visitor", action: string) => ({ at: AT, actor, action, oldStartsAt: null, newStartsAt: null });
const CUSTOMER = { id: "0b8f6a3e-0000-4000-8000-0000000000c1", username: "moritz" };
const ACCOUNT = { configured: true, enabled: true, hidden: false, stopped: true, timeZone: "Europe/Berlin", services: [], calendars: [], upcoming: 3, requests: 1, created30: 5 };

const posts: { url: string; init: RequestInit }[] = [];
/** What the route answers, one after the other (the last one stays). */
let route: (() => Promise<Response>)[] = [];
const json = (status: number, body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
const refusedBy = (status: number, error: string, reason?: string) => json(status, { ok: false, error, ...(reason ? { reason } : {}) });
/** The three ways an answer is lost: the network, a page of the host in place of our answer, and a failure on the way. */
const LOST: Record<string, () => Promise<Response>> = {
  "the network went away": () => Promise.reject(new TypeError("Failed to fetch")),
  "the answer is no JSON": () => Promise.resolve(new Response("<h1>504</h1>", { status: 504 })),
  "the route could not tell": refusedBy(502, "failed"),
};
const fine = (data: unknown): DbAnswer => ({ data, error: null });
const refused = (word: string, details?: string, code = "P0001"): DbAnswer => ({ data: null, error: { code, message: `linkyo:${word}`, ...(details ? { details } : {}) } });
const sent = () => posts.map(({ init }) => JSON.parse(init.body as string) as unknown);

/** Stands for the dialog: answers every question, and notes whether it was asked quietly. */
let leave: (() => void) | null = null;
function dialog(passed: boolean) {
  const asked: boolean[] = [];
  leave = stepUpAsk.subscribe(() => {
    if (!stepUpAsk.get()) return;
    asked.push(stepUpAsk.quiet());
    queueMicrotask(() => {
      stepUpAsk.answer(passed);
    });
  });
  return asked;
}

const consoles = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
beforeEach(() => {
  config.real = true;
  posts.length = 0;
  db.calls = [];
  db.answers = {};
  route = [];
  live.refreshLive.mockClear();
  log.record.mockClear();
  for (const spy of consoles) spy.mockClear();
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    posts.push({ url, init });
    const answer = route.length > 1 ? route.shift() : route[0];
    return answer ? answer() : Promise.reject(new Error("not prepared"));
  });
});
afterEach(() => {
  leave?.();
  leave = null;
  vi.unstubAllGlobals();
});

describe("what goes out", () => {
  it("is the body of the route's contract, with the member's own session", async () => {
    route = [json(200, { ok: true })];
    expect(await bookingsTeam.resend(BEFORE, MAIL)).toEqual({ ok: true });
    route = [json(200, { ok: true, mailed: true })];
    expect(await bookingsTeam.cancel("LY-4K7QX2", "visitor_asked")).toEqual({ ok: true, mailed: true });
    route = [json(200, { ok: true, cancelled: 3, creatorMailed: true })];
    expect(await bookingsTeam.cancelFuture(CUSTOMER, 5)).toEqual({ ok: true, cancelled: 3, creatorMailed: true });
    expect(sent()).toEqual([
      { action: "resend", reference: "LY-4K7QX2", notification: MAIL.id },
      { action: "cancel", reference: "LY-4K7QX2", reason: "visitor_asked" },
      { action: "cancelFuture", customer: CUSTOMER.id },
    ]);
    for (const { url, init } of posts) {
      expect(url).toBe("/api/admin/bookings");
      expect(init).toMatchObject({ method: "POST", headers: { Authorization: "Bearer token-1", "Content-Type": "application/json" } });
    }
    expect(db.calls).toEqual([]);
  });

  it("hands on whether the creator heard of a mass cancellation, and says nothing where the route says nothing", async () => {
    for (const [body, wanted] of [
      [{ ok: true, cancelled: 3, creatorMailed: false }, { ok: true, cancelled: 3, creatorMailed: false }],
      [{ ok: true, cancelled: 3, creatorMailed: null }, { ok: true, cancelled: 3, creatorMailed: null }],
      [{ ok: true, cancelled: 0 }, { ok: true, cancelled: 0 }],
      [{ ok: true, cancelled: 3, creatorMailed: "yes" }, { ok: true, cancelled: 3 }],
    ]) {
      route = [json(200, body)];
      const answer = await bookingsTeam.cancelFuture(CUSTOMER, 3);
      expect(answer).toEqual(wanted);
      expect("creatorMailed" in (answer as object)).toBe("creatorMailed" in (wanted as object));
    }
  });

  it("is a question to the database for a contact and a search", async () => {
    const contact = { name: "Jonas Weber", email: "jonas@example.com", phone: null };
    db.answers = { admin_booking_contact: [fine(contact)], admin_booking_find: [fine({ total: 0, bookings: [] })] };
    expect(await bookingsTeam.contact("LY-4K7QX2", "abuse")).toEqual({ ok: true, contact });
    expect(await bookingsTeam.find("jonas@example.com")).toEqual({ ok: true, found: { total: 0, bookings: [] } });
    expect(db.calls).toEqual([["admin_booking_contact", { ref: "LY-4K7QX2", reason: "abuse" }], ["admin_booking_find", { email: "jonas@example.com" }]]);
    expect(posts).toEqual([]);
  });

  it("reads the log and the figures again after each success, and after nothing else", async () => {
    db.answers = { admin_booking_contact: [fine({ name: "J", email: null, phone: null })], admin_booking_find: [fine({ total: 0, bookings: [] })] };
    route = [json(200, { ok: true, mailed: false, cancelled: 0 })];
    const actions = [
      () => bookingsTeam.contact("LY-4K7QX2", "abuse"),
      () => bookingsTeam.find("jonas@example.com"),
      () => bookingsTeam.resend(BEFORE, MAIL),
      () => bookingsTeam.cancel("LY-4K7QX2", "legal"),
      () => bookingsTeam.cancelFuture(CUSTOMER, 3),
    ];
    for (const [done, run] of actions.entries()) {
      await run();
      // The figures are one of the stores that read together with the team (read.test.ts).
      expect(live.refreshLive).toHaveBeenCalledTimes(done + 1);
    }
    route = [refusedBy(409, "state")];
    await bookingsTeam.cancel("LY-4K7QX2", "legal");
    expect(live.refreshLive).toHaveBeenCalledTimes(actions.length);
  });
});

describe("what a refusal becomes", () => {
  const ROUTE = [
    [403, "forbidden", undefined, "forbidden"],
    [409, "too_late", undefined, "too_late"],
    [404, "notFound", undefined, "notFound"],
    [409, "notYourself", undefined, "notYourself"],
    [409, "state", undefined, "state"],
    [409, "state", "gone", "gone"],
    [409, "state", "unknown", "unclear"],
    [409, "state", "notStopped", "notStopped"],
    [429, "limit", "resend", "limitResend"],
    [429, "limit", "email", "limitEmail"],
    [429, "limit", "team_hour", "limit"],
    [429, "rateLimited", undefined, "limit"],
    [503, "busy_retry", undefined, "busy"],
    [503, "unavailable", undefined, "unavailable"],
    [401, "unauthorized", undefined, "failed"],
    [400, "invalid", undefined, "failed"],
    [413, "tooLarge", undefined, "failed"],
  ] as const;
  it.each(ROUTE)("the route: %i %s (%s) is %s", async (status, error, reason, word) => {
    route = [refusedBy(status, error, reason)];
    expect(await bookingsTeam.cancel("LY-4K7QX2", "legal")).toEqual({ ok: false, error: word });
    // An answer is an answer: nothing is looked up, nothing sent again.
    expect(posts).toHaveLength(1);
    expect(db.calls).toEqual([]);
  });

  it.each([
    [refused("forbidden", undefined, "42501"), "forbidden"],
    [refused("notFound"), "notFound"],
    [refused("state", "gone"), "gone"],
    [refused("limit", "team_hour"), "limit"],
    [refused("invalid", "email"), "failed"],
    [{ data: null, error: { code: "55P03", message: "canceling statement due to lock timeout" } }, "busy"],
    [{ data: null, error: { code: "40P01", message: "deadlock detected" } }, "busy"],
    [{ data: null, error: { code: "PGRST202", message: "Could not find the function" } }, "unavailable"],
    [{ data: null, error: { code: "XX000", message: "boom" } }, "failed"],
    [fine({ name: 3 }), "failed"],
    ["throws", "failed"],
  ] satisfies [DbAnswer, string][])("the database: %j is %s", async (answer, word) => {
    db.answers = { admin_booking_contact: [answer] };
    expect(await bookingsTeam.contact("LY-4K7QX2", "legal")).toEqual({ ok: false, error: word });
    // Nothing was changed, so nothing is asked twice by itself: the member presses again.
    expect(db.calls).toHaveLength(1);
  });

  it("the database never answers: given up like the route, so no other action waits for it for good", async () => {
    const limits: { milliseconds: number; end: AbortController }[] = [];
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
      const end = new AbortController();
      limits.push({ milliseconds, end });
      return end.signal;
    });
    db.answers = { admin_booking_contact: ["hangs"], admin_booking_find: ["hangs"] };
    for (const act of [() => bookingsTeam.contact("LY-4K7QX2", "legal"), () => bookingsTeam.find("jonas@example.com")]) {
      const answer = act();
      await vi.waitFor(() => expect(limits).toHaveLength(1));
      const [limit] = limits.splice(0);
      expect(limit?.milliseconds).toBe(30_000);
      limit?.end.abort();
      expect(await answer).toEqual({ ok: false, error: "failed" });
    }
    timeout.mockRestore();
  });

  it("has a word for each of them, but for the one that says nothing", () => {
    expect(errorWord("unread")).toBeNull();
    expect(errorWord("stepUpRequired")).toBe("failed");
    expect(errorWord("mfaRequired")).toBe("failed");
    for (const [, , , word] of ROUTE) {
      expect(errorWord(word)).toBe(word);
      expect(de.admin.bookings.errors).toHaveProperty(word);
    }
  });
});

describe("a lost answer", () => {
  const cancelledBy = (actor: "team" | "owner", mails: Partial<TeamMail>[] = []) => ({
    ...BEFORE,
    status: "cancelled_owner",
    cancellable: false,
    events: [CREATED, event(actor, "cancelled")],
    mails: [MAIL, ...mails.map((mail) => ({ ...MAIL, state: "queued", delivery: null, sentAt: null, ...mail }))],
  });

  describe.each(Object.entries(LOST))("because %s", (_why, lost) => {
    beforeEach(() => {
      route = [lost];
    });
    afterEach(() => {
      expect(posts).toHaveLength(1);
    });

    it("cancel: done, and whether the visitor is written to", async () => {
      db.answers = { admin_booking: [fine(cancelledBy("team", [{ kind: "cancelled" }]))] };
      expect(await bookingsTeam.cancel("LY-4K7QX2", "legal")).toEqual({ ok: true, mailed: true });
      expect(live.refreshLive).toHaveBeenCalledTimes(1);
      for (const mails of [[], [{ kind: "cancelled", state: "superseded" as const }], [{ kind: "owner_cancelled", recipient: "owner" as const }]]) {
        posts.length = 0;
        db.answers = { admin_booking: [fine(cancelledBy("team", mails))] };
        expect(await bookingsTeam.cancel("LY-4K7QX2", "legal")).toEqual({ ok: true, mailed: false });
      }
    });

    it("cancel: not done", async () => {
      db.answers = { admin_booking: [fine(BEFORE)] };
      expect(await bookingsTeam.cancel("LY-4K7QX2", "legal")).toEqual({ ok: false, error: "failed" });
      expect(live.refreshLive).not.toHaveBeenCalled();
    });

    it("cancel: the creator cancelled it herself meanwhile, so the team did not", async () => {
      db.answers = { admin_booking: [fine(cancelledBy("owner", [{ kind: "cancelled" }]))] };
      expect(await bookingsTeam.cancel("LY-4K7QX2", "legal")).toEqual({ ok: false, error: "failed" });
    });

    it("cancel: not readable either", async () => {
      for (const answer of ["throws", fine(null), refused("notFound"), refused("boom", undefined, "XX000")] satisfies DbAnswer[]) {
        posts.length = 0;
        db.answers = { admin_booking: [answer] };
        expect(await bookingsTeam.cancel("LY-4K7QX2", "legal")).toEqual({ ok: false, error: "unread" });
      }
    });

    it("resend: done when there is one more on record than before", async () => {
      const before = { ...BEFORE, events: [CREATED, event("team", "resent")] };
      db.answers = { admin_booking: [fine({ ...before, events: [...before.events, event("team", "resent")] })] };
      expect(await bookingsTeam.resend(before, MAIL)).toEqual({ ok: true });
      posts.length = 0;
      db.answers = { admin_booking: [fine(before)] };
      expect(await bookingsTeam.resend(before, MAIL)).toEqual({ ok: false, error: "failed" });
    });

    it("resend: not readable either, so it stays unclear", async () => {
      db.answers = { admin_booking: ["throws"] };
      expect(await bookingsTeam.resend(BEFORE, MAIL)).toEqual({ ok: false, error: "unclear" });
    });

    it("cancelFuture: done, not done, not readable", async () => {
      for (const [answer, wanted] of [
        // The bookings are gone; whether the creator's e-mail went out, only the lost answer knew.
        [fine({ ...ACCOUNT, upcoming: 0 }), { ok: true, cancelled: 3, creatorMailed: null }],
        [fine(ACCOUNT), { ok: false, error: "failed" }],
        ["throws", { ok: false, error: "unread" }],
      ] satisfies [DbAnswer, unknown][]) {
        posts.length = 0;
        db.answers = { admin_bookings_account: [answer] };
        expect(await bookingsTeam.cancelFuture(CUSTOMER, 3)).toEqual(wanted);
      }
    });
  });

  it("is looked up once, for the booking or the account it was about", async () => {
    route = [LOST["the network went away"] ?? json(500, null)];
    db.answers = { admin_booking: [fine(BEFORE)], admin_bookings_account: [fine(ACCOUNT)] };
    await bookingsTeam.cancel("LY-4K7QX2", "legal");
    await bookingsTeam.cancelFuture(CUSTOMER, 3);
    expect(db.calls).toEqual([["admin_booking", { ref: "LY-4K7QX2" }], ["admin_bookings_account", { customer: CUSTOMER.id }]]);
  });
});

describe("the fresh code", () => {
  it("is asked for once, then the action goes on by itself", async () => {
    const asked = dialog(true);
    route = [refusedBy(403, "stepUpRequired"), json(200, { ok: true, mailed: true })];
    expect(await bookingsTeam.cancel("LY-4K7QX2", "legal")).toEqual({ ok: true, mailed: true });
    expect(posts).toHaveLength(2);
    expect(asked).toEqual([false]);
    db.answers = { admin_booking_find: [refused("stepUpRequired", undefined, "42501"), fine({ total: 0, bookings: [] })] };
    expect(await bookingsTeam.find("jonas@example.com")).toEqual({ ok: true, found: { total: 0, bookings: [] } });
    expect(asked).toEqual([false, false]);
  });

  it("refused twice reads as failed, never as a loop", async () => {
    dialog(true);
    route = [refusedBy(403, "stepUpRequired")];
    const answer = await bookingsTeam.resend(BEFORE, MAIL);
    expect(posts).toHaveLength(2);
    if (answer === STEP_UP_CANCELLED || answer.ok) throw new Error("refused twice");
    expect(errorWord(answer.error)).toBe("failed");
  });

  it("closed means that nothing happened, and the caller hears of it", async () => {
    dialog(false);
    route = [refusedBy(403, "stepUpRequired")];
    expect(await bookingsTeam.cancel("LY-4K7QX2", "legal")).toBe(STEP_UP_CANCELLED);
    expect(posts).toHaveLength(1);
    expect(live.refreshLive).not.toHaveBeenCalled();
  });

  it("is asked for quietly only after a stop: there the account is changed already", async () => {
    const asked = dialog(false);
    route = [refusedBy(403, "stepUpRequired")];
    db.answers = { admin_booking_contact: [refused("stepUpRequired", undefined, "42501")], admin_booking_find: [refused("stepUpRequired", undefined, "42501")] };
    expect(await bookingsTeam.cancelFuture(CUSTOMER, 3)).toBe(STEP_UP_CANCELLED);
    await bookingsTeam.cancel("LY-4K7QX2", "legal");
    await bookingsTeam.resend(BEFORE, MAIL);
    await bookingsTeam.contact("LY-4K7QX2", "legal");
    await bookingsTeam.find("jonas@example.com");
    expect(asked).toEqual([true, false, false, false, false]);
  });
});

describe("a typed address", () => {
  it("is in no address, no thrown error and no line of the browser's console, however the search ends", async () => {
    dialog(false);
    const address = "jonas.weber@example.com";
    for (const answer of [fine({ total: 0, bookings: [] }), refused("limit", "team_hour"), refused("stepUpRequired"), fine("nonsense"), "throws"] satisfies DbAnswer[]) {
      db.answers = { admin_booking_find: [answer] };
      const result: unknown = await bookingsTeam.find(address).catch((error: unknown) => String(error));
      expect(JSON.stringify(result)).not.toContain("weber");
    }
    expect(JSON.stringify(posts)).not.toContain("weber");
    for (const spy of consoles) expect(spy).not.toHaveBeenCalled();
  });
});

describe("the demo", () => {
  it("does it in this tab, logs it, reads the figures again and sends nothing", async () => {
    config.real = false;
    const { bookingsDemo } = await import("./sample");
    const seen = vi.spyOn(bookingsDemo(), "summary");
    summaryStore.subscribe(() => undefined);
    await vi.waitFor(() => expect(summaryStore.get().status).toBe("ready"));
    const before = bookingsDemo().booking("LY-4K7QX2");
    const mail = before?.mails.find((entry) => entry.delivery === "undeliverable");
    if (!before || !mail) throw new Error("the sample has no such e-mail");

    expect(await bookingsTeam.find("jonas.weber@example.com")).toMatchObject({ ok: true, found: { total: 2 } });
    expect(await bookingsTeam.contact("LY-4K7QX2", "visitor_asked")).toMatchObject({ ok: true, contact: { name: "Jonas Weber" } });
    expect(await bookingsTeam.resend(before, mail)).toEqual({ ok: true });
    expect(await bookingsTeam.cancel("LY-4K7QX2", "abuse")).toEqual({ ok: true, mailed: true });
    expect(await bookingsTeam.cancelFuture({ id: "cus_e1c0de82372f2e", username: "leawagner" }, 3)).toEqual({ ok: true, cancelled: 3 });
    expect(await bookingsTeam.cancelFuture({ id: "cus_e1c0de82372f2e", username: "leawagner" }, 0)).toEqual({ ok: true, cancelled: 0 });
    // As the database logs them: no address, and no line for a cancellation of nothing.
    expect(log.record.mock.calls).toEqual([
      ["elke@example.com", "booking.find", ""],
      ["elke@example.com", "booking.contact_viewed", "LY-4K7QX2"],
      ["elke@example.com", "booking.resend", "LY-4K7QX2"],
      ["elke@example.com", "booking.cancel", "LY-4K7QX2"],
      ["elke@example.com", "booking.cancel_future", "leawagner"],
    ]);
    await vi.waitFor(() => expect(seen.mock.calls.length).toBeGreaterThanOrEqual(6));
    expect(posts).toEqual([]);
    expect(db.calls).toEqual([]);
    expect(live.refreshLive).not.toHaveBeenCalled();
  });

  it("says that a person is gone, as the database does", async () => {
    config.real = false;
    expect(await bookingsTeam.contact("LY-9T6XE1", "legal")).toEqual({ ok: false, error: "gone" });
    expect(log.record).not.toHaveBeenCalled();
  });
});
