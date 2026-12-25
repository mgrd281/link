import { beforeEach, describe, expect, it, vi } from "vitest";

import { TemEmailLister, TemEmailSender } from "@/features/email/tem-sender";
import { emailTranslator, type EmailLocale } from "@/features/email/templates/render";
import { COMPANY } from "@/features/legal/company";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { BookingTransport } from "./mail-transport";
import { JOB_CLAIM_BUDGET_MS, processRow, renderRow, runOutboxJob, sendClaimed, sendHeld, type OutboxEnv, type OutboxRow } from "./outbox";
import type { BookingSecrets } from "./tokens";

vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/supabase/server", () => ({ serviceSupabase: () => null }));

/**
 * The outbox's sender (ADR 0110 §12; plan B5 items 3, 7 and 9) against a fake clock, a fake TEM (the real
 * TemEmailSender and TemEmailLister over a fetch that plays TEM) and an in-memory outbox that keeps the SQL's rules
 * (claims and leases, `booking_notification_done`'s outcomes and backoff, the attempt marker of MAIL-1b, the sender's
 * last word `booking_notification_start` and the ids of earlier attempts), as 20261221110000_booking_scheduler.sql and
 * 20261222100000_booking_send_review.sql do; pgTAP proves the SQL itself (bookings_scheduler.test.sql).
 */

const MINUTE = 60_000;
const MESSAGES = { de, en, ar } as const;
const SECRETS: BookingSecrets = { current: "s".repeat(40), previous: null };
const ID = "0f0e0d0c-0b0a-4908-8706-050403020100";

let clock = Date.parse("2027-03-01T08:00:00Z");
const now = () => new Date(clock);

function snapshot(kind: string, recipient: "visitor" | "owner", extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind,
    recipient,
    booking: {
      id: ID, reference: "LY-7K2M9Q", status: "confirmed", sequence: 0, tokenVersion: 1,
      startsAt: "2027-03-10T09:00:00+00:00", endsAt: "2027-03-10T10:00:00+00:00", minutes: 60,
      serviceTitle: "Klassische Massage", priceMode: "fixed", priceCents: 6900, currency: "EUR",
      placeKind: "studio", placeLabel: "Studio Neustadt", placeDetail: "Lange Reihe 5, 20099 Hamburg",
      expiresAt: null, source: "visitor",
    },
    visitor: { name: "Ana Lima", email: "ana@example.com", phone: null, address: null, note: null, locale: "de", timeZone: "Europe/Berlin" },
    owner: {
      username: "chili", displayName: "Chili Massagen", email: "chili@example.com", locale: "de", timeZone: "Europe/Berlin",
      discreet: false, replyTo: null, policy: "", paymentNote: "", cancelUntilMinutes: 1440,
      legal: { name: "Chili Rossi", address: "Lange Reihe 5, 20099 Hamburg", email: "hallo@chili.example" },
    },
    ...extra,
  };
}

// ── The in-memory outbox: the SQL's rules for claims, leases and done ──────────────────────────
interface Row extends OutboxRow {
  provider_id: string | null;
  delivery: string | null;
  last_error: string | null;
  permanent: boolean;
  sent_at: string | null;
  previous_provider_ids: string[];
  reminder_starts?: number;
}

const iso = (ms: number) => new Date(ms).toISOString();
let rows: Row[] = [];
let heartbeat: Record<string, { ok: boolean; at: number }> = {};
let nextId = 1;

function addRow(kind: string, recipient: "visitor" | "owner", options: { claim?: string; due?: number; expires?: number; extra?: Record<string, unknown> } = {}): Row {
  const id = `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;
  const row: Row = {
    id, claim: options.claim ?? null, claimed_until: options.claim ? iso(clock + 2 * MINUTE) : null, state: "queued", kind, recipient,
    booking_id: ID, profile_id: "p", sequence: 0, nth: 0, attempts: 0, due_at: iso(options.due ?? clock),
    expires_at: iso(options.expires ?? clock + 24 * 60 * MINUTE), attempted_at: options.claim ? iso(clock) : null, unsettled_at: null,
    settle_looks: 0, sent_subject: null, snapshot: snapshot(kind, recipient, options.extra), provider_id: null, delivery: null, last_error: null,
    permanent: false, sent_at: null, previous_provider_ids: [],
  };
  rows.push(row);
  return row;
}

/** A claim, with the trigger's attempt marker: a row whose earlier claim no done cleared becomes unsettled. */
function take(row: Row, leaseSeconds: number): { id: string; claim: string } {
  if (row.claim !== null && row.attempted_at !== null) row.unsettled_at ??= row.attempted_at;
  row.claim = crypto.randomUUID();
  row.claimed_until = iso(clock + leaseSeconds * 1000);
  row.attempted_at = iso(clock);
  return { id: row.id, claim: row.claim };
}
const leased = (row: Row) => row.claimed_until !== null && Date.parse(row.claimed_until) >= clock;
const finish = (row: Row, state: string, error?: string) => {
  row.state = state === "expired" && row.unsettled_at !== null ? "unknown" : state;
  if (error !== undefined) row.last_error = row.state === "unknown" && state === "expired" ? "unsettled" : error;
  row.claim = null;
  row.claimed_until = null;
  if (row.state !== "queued") {
    row.snapshot = {};
    row.sent_subject = null;
  }
};

/** The owner's "Erneut senden" (booking_notify's reset): queued again, the id it drops kept among the earlier ones. */
function reset(row: Row): void {
  if (row.provider_id !== null) row.previous_provider_ids.push(row.provider_id);
  Object.assign(row, { state: "queued", provider_id: null, delivery: null, sent_at: null, attempts: 0, due_at: iso(clock), unsettled_at: null, settle_looks: 0, attempted_at: null });
  row.snapshot = snapshot(row.kind, row.recipient === "owner" ? "owner" : "visitor");
}

/** booking_notification_start: queued under this claim with the margin left, no unsettled attempt, not expired. */
function start(args: { notification: string; start_claim: string; subject: string; margin_seconds: number }): boolean {
  const row = rows.find((candidate) => candidate.id === args.notification && candidate.claim === args.start_claim && candidate.state === "queued");
  const until = row?.claimed_until ?? null;
  if (!row || until === null || Date.parse(until) < clock + args.margin_seconds * 1000) return false;
  if (row.unsettled_at !== null || Date.parse(row.expires_at) <= clock) return false;
  if (row.kind === "reminder" && row.reminder_starts !== undefined && clock >= row.reminder_starts - 15 * MINUTE) return false;
  row.attempted_at = iso(clock);
  row.sent_subject = args.subject;
  return true;
}

function done(args: { notification: string; done_claim: string; outcome: string; provider_id?: string; error_code?: string; permanent?: boolean }): string | null {
  const row = rows.find((candidate) => candidate.id === args.notification && candidate.claim === args.done_claim && candidate.state === "queued");
  if (!row) {
    // A send whose row a cancel or a reset took over still records its id (B5-R5).
    const lost = rows.find((candidate) => candidate.id === args.notification);
    if (lost && (args.outcome === "sent" || args.outcome === "found") && args.provider_id && lost.provider_id !== args.provider_id) lost.previous_provider_ids.push(args.provider_id);
    return null;
  }
  const expires = Date.parse(row.expires_at);
  switch (args.outcome) {
    case "sent":
    case "found":
      row.provider_id = args.provider_id ?? null;
      row.delivery = "accepted";
      row.sent_at = iso(args.outcome === "found" && row.unsettled_at ? Date.parse(row.unsettled_at) : clock);
      if (args.outcome === "sent") row.attempts += 1;
      row.unsettled_at = null;
      finish(row, "sent");
      return "sent";
    case "unknown":
      finish(row, "unknown", args.error_code ?? "unsettled");
      return "unknown";
    case "released":
      row.attempted_at = null;
      finish(row, "queued");
      return "queued";
    case "uncertain": {
      row.attempts += 1;
      row.unsettled_at ??= row.attempted_at;
      row.settle_looks = 0;
      row.due_at = iso(clock + MINUTE);
      if (clock + MINUTE >= expires) finish(row, "unknown", "unsettled");
      else finish(row, "queued", args.error_code ?? "timeout");
      return row.state;
    }
    case "not_found":
      if (row.settle_looks === 0) {
        row.settle_looks = 1;
        row.due_at = iso(clock + MINUTE);
        finish(row, clock + MINUTE >= expires ? "unknown" : "queued");
        return row.state;
      }
      row.unsettled_at = null;
      row.settle_looks = 0;
      row.attempted_at = null;
      if (row.attempts >= 6) {
        finish(row, "failed", "tries");
        return "failed";
      }
      row.due_at = iso(clock + (row.attempts === 0 ? 0 : ([1, 5, 15, 60, 60][Math.min(row.attempts, 5) - 1] ?? 60) * MINUTE));
      finish(row, "queued");
      return "queued";
    default: {
      row.attempts += 1;
      row.last_error = args.error_code ?? "failed";
      if (args.permanent === true || row.attempts >= 6) {
        row.permanent = args.permanent === true;
        finish(row, "failed");
        return "failed";
      }
      const wait = [1, 5, 15, 60, 60][Math.min(row.attempts, 5) - 1] ?? 60;
      if (clock + wait * MINUTE >= expires) {
        finish(row, "expired");
        return "expired";
      }
      row.due_at = iso(clock + wait * MINUTE);
      finish(row, "queued");
      return "queued";
    }
  }
}

function claim(max: number, leaseSeconds: number, remindersOn: boolean) {
  for (const row of rows) {
    if (row.state !== "queued" || leased(row)) continue;
    if (Date.parse(row.expires_at) <= clock) finish(row, "expired");
    else if (row.kind === "reminder" && Date.parse(row.due_at) <= clock && !remindersOn) finish(row, "superseded", "reminders_off");
    else if (row.kind === "reminder" && row.reminder_starts !== undefined && clock >= row.reminder_starts - 15 * MINUTE) finish(row, "superseded", "stale");
  }
  return rows
    .filter((row) => row.state === "queued" && Date.parse(row.due_at) <= clock && Date.parse(row.expires_at) > clock && !leased(row))
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))
    .slice(0, max)
    .map((row) => take(row, leaseSeconds));
}

const db = {
  rpc(name: string, args: Record<string, unknown>) {
    const answer = (data: unknown) => Promise.resolve({ data, error: null });
    switch (name) {
      case "booking_notifications_load":
        return answer(rows.filter((row) => (args.ids as string[]).includes(row.id)).map((row) => ({ ...row })));
      case "booking_notification_done":
        return answer(done(args as Parameters<typeof done>[0]));
      case "booking_notification_start":
        starts.push(args.notification as string);
        return answer(start(args as Parameters<typeof start>[0]));
      case "booking_notification_owned":
        return answer((args.ids as string[]).filter((id) => rows.some((row) => row.provider_id === id || row.previous_provider_ids.includes(id))));
      case "booking_notifications_claim":
        return answer(claim(args.max_rows as number, args.lease_seconds as number, args.reminders_on as boolean));
      case "booking_notifications_claim_ids":
        return answer(rows.filter((row) => (args.ids as string[]).includes(row.id) && row.state === "queued" && !leased(row)).map((row) => take(row, args.lease_seconds as number)));
      case "booking_notifications_polling":
        // Sent at least a minute ago (the test review's EG1 race), within 48 hours.
        return answer(
          rows
            .filter((row) => row.state === "sent" && row.delivery === "accepted" && row.sent_at !== null && Date.parse(row.sent_at) <= clock - MINUTE)
            .map((row) => ({ id: row.id, provider_id: row.provider_id })),
        );
      case "booking_notification_delivery":
        for (const row of rows) if (row.provider_id === args.sent_id && row.delivery === "accepted") row.delivery = args.delivery as string;
        return answer(1);
      case "booking_heartbeat_beat":
        heartbeat[args.job as string] = { ok: args.ok as boolean, at: clock };
        return answer(null);
      default:
        return Promise.resolve({ data: null, error: { code: "42883", message: name } });
    }
  },
  from(table: string) {
    expect(table).toBe("booking_heartbeat");
    // The daily parity's heartbeat: fresh, so the parity check does not run in these units.
    return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { last_run_at: iso(clock) }, error: null }) }) }) };
  },
};

// ── The fake TEM ─────────────────────────────────────────────────────────────────────────────
/** What the fake TEM does with one POST: take it and answer, take it and never answer (a timeout, a gateway's 502 or
 * 504), not take it (a timeout, no connection, a status), or refuse the account (401, 403, 404, a quota). */
type Plan = "accept" | "acceptThenTimeout" | "acceptThen502" | "acceptThen504" | "acceptNoId" | "timeout" | "network" | "quota" | 401 | 403 | 404 | 408 | 422 | 429 | 500 | 502 | 503 | 504;
interface TemEmail {
  id: string;
  mail_rcpt: string;
  subject: string;
  created_at: number;
  status: string;
}
let accepted: TemEmail[] = [];
let plans: Plan[] = [];
let listPlan: "ok" | "fail" | "slow" | "denied" = "ok";
let posts = 0;
let lists = 0;
/** TEM stores the subject without the bidi isolate marks (B5-R6's open question). */
let dropMarks = false;
/** Runs while TEM handles a POST: a cancel landing mid-send. */
let duringPost: (() => void) | null = null;
/** booking_notification_start calls, by row id. */
let starts: string[] = [];
const MARKS = /[\u2066-\u2069]/g;

const fakeTem = vi.fn((input: string | URL | Request, init?: RequestInit): Promise<Response> => respond(input, init));

function respond(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  expect(url.host).toBe("api.scaleway.com");
  if (init?.method === "POST") {
    posts += 1;
    const plan = plans.shift() ?? "accept";
    const body = JSON.parse(init.body as string) as { to: { email: string }[]; subject: string };
    duringPost?.();
    if (plan === "accept" || plan === "acceptThenTimeout" || plan === "acceptThen502" || plan === "acceptThen504" || plan === "acceptNoId") {
      accepted.push({ id: `tem-${String(posts)}`, mail_rcpt: body.to[0]?.email ?? "", subject: dropMarks ? body.subject.replace(MARKS, "") : body.subject, created_at: clock, status: "new" });
    }
    if (plan === "acceptThenTimeout" || plan === "timeout") return Promise.reject(new DOMException("The operation timed out.", "TimeoutError"));
    if (plan === "network") return Promise.reject(new TypeError("fetch failed"));
    if (plan === "acceptNoId") return Promise.resolve(new Response("{", { status: 200 }));
    if (plan === "acceptThen502" || plan === "acceptThen504") return Promise.resolve(new Response("<html>gateway</html>", { status: plan === "acceptThen502" ? 502 : 504 }));
    if (plan === "quota") return Promise.resolve(Response.json({ message: "quota(s) exceeded for this resource", resource: "transactional_email", type: "quotas_exceeded" }, { status: 403 }));
    if (typeof plan === "number") return Promise.resolve(new Response("{}", { status: plan }));
    return Promise.resolve(Response.json({ emails: [{ id: accepted.at(-1)?.id, message_id: "m" }] }));
  }
  const single = /\/emails\/([^/]+)$/.exec(url.pathname);
  if (!single) lists += 1;
  if (listPlan === "fail") return Promise.resolve(new Response("{}", { status: 500 }));
  if (listPlan === "denied") return Promise.resolve(Response.json({ message: "authentication is denied", type: "denied_authentication" }, { status: 401 }));
  if (single) return Promise.resolve(Response.json({ status: accepted.find((email) => email.id === single[1])?.status ?? "new" }));
  // TEM's list lags: what it accepted shows only on a look a minute later (listPlan "slow").
  const since = Date.parse(url.searchParams.get("since") ?? "");
  const until = Date.parse(url.searchParams.get("until") ?? "");
  const shown = accepted.filter((email) => email.mail_rcpt === url.searchParams.get("mail_rcpt") && email.created_at >= since && email.created_at <= until && (listPlan !== "slow" || clock - email.created_at >= MINUTE));
  return Promise.resolve(Response.json({ emails: shown.map((email) => ({ id: email.id, mail_rcpt: email.mail_rcpt, subject: email.subject })), total_count: shown.length }));
}

const config = { secretKey: "scw-test", projectId: "p", region: "fr-par" };
const transport = (): BookingTransport => ({ transport: "tem", sender: new TemEmailSender({ ...config, from: "termine@mail.linkyo.test" }, fakeTem), lister: new TemEmailLister(config, fakeTem), from: "termine@mail.linkyo.test" });
const env = (overrides: Partial<OutboxEnv> = {}): OutboxEnv => ({
  db: db as unknown as OutboxEnv["db"],
  transport: transport(),
  secrets: SECRETS,
  site: "https://linkyo.test",
  ownHosts: ["linkyo.test"],
  now,
  translator: (locale: EmailLocale) => Promise.resolve(emailTranslator(locale, MESSAGES[locale] as unknown as Record<string, unknown>)),
  remindersOn: true,
  ...overrides,
});

/** Runs the job at the clock's time. */
const job = (overrides: Partial<OutboxEnv> = {}) => runOutboxJob(env(overrides), () => clock);
const sentTo = (to: string) => accepted.filter((email) => email.mail_rcpt === to).length;

beforeEach(() => {
  clock = Date.parse("2027-03-01T08:00:00Z");
  rows = [];
  heartbeat = {};
  accepted = [];
  plans = [];
  listPlan = "ok";
  posts = 0;
  lists = 0;
  dropMarks = false;
  duringPost = null;
  starts = [];
  fakeTem.mockClear();
});

describe("first sends and the job (EW2)", () => {
  it("an inline send under its claim goes once, and the job never takes it again", async () => {
    const claimId = "11111111-1111-4111-8111-111111111111";
    const confirmation = addRow("confirmation", "visitor", { claim: claimId });
    const owner = addRow("owner_new", "owner", { claim: claimId });
    expect(await sendHeld(env(), claimId, [confirmation.id, owner.id])).toEqual({ sent: 2 });
    expect(confirmation.state).toBe("sent");
    expect(confirmation.provider_id).toBe("tem-1");
    clock += 3 * MINUTE;
    await job();
    expect(posts).toBe(2);
    expect(sentTo("ana@example.com")).toBe(1);
    expect(sentTo("chili@example.com")).toBe(1);
  });

  it("a send with a claim that is not the row's sends nothing", async () => {
    const row = addRow("confirmation", "visitor", { claim: "11111111-1111-4111-8111-111111111111" });
    expect(await sendHeld(env(), "22222222-2222-4222-8222-222222222222", [row.id])).toEqual({});
    expect(posts).toBe(0);
  });

  it("the job leaves a leased first send alone while its lease runs", async () => {
    addRow("confirmation", "visitor", { claim: "11111111-1111-4111-8111-111111111111" });
    await job();
    expect(posts).toBe(0);
  });

  it("the owner route's rows go each under its own claim", async () => {
    const row = addRow("cancelled", "visitor", { extra: { reason: "owner", message: "Ich bin krank." } });
    const [held] = claim(5, 60, true).filter((entry) => entry.id === row.id);
    expect(await sendClaimed(env(), [held ?? { id: "", claim: "" }])).toEqual({ sent: 1 });
    expect(accepted[0]?.subject).toBeTruthy();
  });

  it.each([
    ["a cancellation", "cancelled", { reason: "account_deleted" }, "bietet keine Termine mehr über Linkyo an"],
    ["a request that lapsed", "declined", { reason: "lapsed", accountDeleted: true }, "nicht rechtzeitig angenommen"],
    ["a request the creator declined", "declined", { reason: "owner", accountDeleted: true }, "hat deine Anfrage abgelehnt"],
  ])("%s that outlived the account says why and offers no link to a booking that is gone", (_what, kind, extra, words) => {
    const render = (snapshotExtra: Record<string, unknown>) =>
      renderRow(env(), addRow(kind, "visitor", { extra: snapshotExtra }), "termine@mail.linkyo.test", emailTranslator("de", de));
    const mail = render(extra);
    expect(mail.text).toContain(words);
    expect(mail.text).toContain("LY-7K2M9Q");
    expect(mail.text).not.toContain("/termin");
    expect(mail.html).not.toContain("/termin");
    // With the account still there the same e-mail leads to the booking.
    expect(render({ reason: "owner" }).text).toContain("/termin");
  });

  it("a send that would start with less than 15 s left on its lease is released untried, and the job sends it without settling (B5-R4)", async () => {
    const claimId = "11111111-1111-4111-8111-111111111111";
    const row = addRow("confirmation", "visitor", { claim: claimId });
    row.claimed_until = iso(clock + 10_000);
    expect(await sendHeld(env(), claimId, [row.id])).toEqual({ queued: 1 });
    expect(posts).toBe(0);
    expect([row.claim, row.attempted_at, row.attempts, row.unsettled_at]).toEqual([null, null, 0, null]);
    await job();
    expect(row.state).toBe("sent");
    expect(posts).toBe(1);
    expect(lists).toBe(0);
  });
});

describe("a calendar that cannot be read (calendar_stale): a row without a booking", () => {
  const stale = () =>
    Object.assign(addRow("calendar_stale", "owner"), {
      booking_id: null,
      snapshot: {
        kind: "calendar_stale",
        recipient: "owner",
        owner: { displayName: "Chili Massagen", email: "chili@example.com", locale: "ar", timeZone: "Europe/Berlin", discreet: false },
        calendar: { id: ID, label: "Privat", host: "calendar.google.com", lastOkAt: null, since: "2027-03-01T01:00:00+00:00", known: false },
        busyStale: "open",
      },
    });

  it("the job sends it once to the creator, in the creator's language, with the last word asked and no token secret needed", async () => {
    const row = stale();
    expect(await job({ secrets: null })).toMatchObject({ ok: true, states: { sent: 1 } });
    expect(starts).toEqual([row.id]);
    expect([row.state, row.provider_id, row.last_error]).toEqual(["sent", "tem-1", null]);
    expect(accepted).toMatchObject([{ mail_rcpt: "chili@example.com", subject: ar.email.booking.subject.calendar_stale }]);
    clock += 10 * MINUTE;
    await job();
    expect(posts).toBe(1);
  });

  it("an unanswered send is settled through the list, never sent again blind", async () => {
    const row = stale();
    plans = ["acceptThenTimeout"];
    await job();
    expect(row.state).toBe("queued");
    clock += 6 * MINUTE;
    await job();
    expect([row.state, row.provider_id, posts, lists]).toEqual(["sent", "tem-1", 1, 1]);
  });

  it("a row that names no calendar fails for good", async () => {
    const row = Object.assign(stale(), { snapshot: { kind: "calendar_stale", recipient: "owner", owner: { email: "chili@example.com" } } });
    await job();
    expect([row.state, row.last_error, posts]).toEqual(["failed", "snapshot", 0]);
  });
});

describe("a withdrawal's e-mails (withdrawal, owner_withdrawal): rows made from their snapshot", () => {
  const NIL = "00000000-0000-0000-0000-000000000000";
  const declared = { id: "77777777-2222-4333-8444-555555555555", receivedAt: "2027-03-01T07:59:00+00:00", name: "Ana Lima", contract: "LY-7K2M9Q", creator: null, email: "ana@example.com", locale: "de", named: true, sure: true, outcome: "cancelled", stays: false };
  const contact = { name: "Mila Sol", email: "hallo@mila.example", phone: "+49 40 1234567" };
  const row = (kind: "withdrawal" | "owner_withdrawal", extra: Record<string, unknown> = {}, claimed = false) =>
    Object.assign(
      addRow(kind, kind === "withdrawal" ? "visitor" : "owner", { expires: clock + 168 * 60 * MINUTE, ...(claimed ? { claim: crypto.randomUUID() } : {}), extra: { locale: "de", contact, dashboard: true, withdrawal: { ...declared, reference: "LY-7K2M9Q", refundBy: "2027-03-15" }, ...extra } }),
      { booking_id: null },
    );

  it("a receipt never opens the booking, although its snapshot holds one", () => {
    const visitor = renderRow(env(), row("withdrawal"), "termine@mail.linkyo.test", emailTranslator("de", de));
    expect(visitor.text + visitor.html).not.toContain("/termin#");
    expect(visitor.text).not.toContain("Code zum Verwalten");
    expect(renderRow(env({ secrets: null }), row("withdrawal"), "termine@mail.linkyo.test", emailTranslator("de", de as unknown as Record<string, unknown>)).text).toBe(visitor.text);
  });

  it("go out by the job, one to each address, once", async () => {
    const typed = row("withdrawal", { visitor: { name: "Ana Lima", email: "ana.neu@example.com", locale: "de", timeZone: null } });
    const booked = row("withdrawal");
    const owner = row("owner_withdrawal");
    expect(await job()).toMatchObject({ ok: true, states: { sent: 3 } });
    expect([typed.state, booked.state, owner.state]).toEqual(["sent", "sent", "sent"]);
    expect(accepted.map((email) => [email.mail_rcpt, email.subject])).toEqual([
      ["ana.neu@example.com", de.email.booking.subject.withdrawal],
      ["ana@example.com", de.email.booking.subject.withdrawal],
      ["chili@example.com", de.email.booking.subject.owner_withdrawal],
    ]);
    clock += 10 * MINUTE;
    await job();
    expect(posts).toBe(3);
  });

  it("a receipt whose answer was lost is found by its address, not taken for the other one of the same declaration", async () => {
    const typed = row("withdrawal", { visitor: { name: "Ana Lima", email: "ana.neu@example.com", locale: "de", timeZone: null } });
    const booked = row("withdrawal");
    plans = ["timeout", "accept"];
    await job();
    expect([typed.state, booked.state]).toEqual(["queued", "sent"]);
    // Two looks into the list, then the pause after a first try.
    for (let run = 0; run < 4; run += 1) {
      clock += 2 * MINUTE;
      await job();
    }
    expect(typed.state).toBe("sent");
    expect([sentTo("ana.neu@example.com"), sentTo("ana@example.com")]).toEqual([1, 1]);
  });

  it("a declaration nobody can be named for (the nil account) is acknowledged by Linkyo and comes to Linkyo", async () => {
    const unknown = { unknownCreator: true, owner: null, contact: null, booking: undefined, dashboard: false, withdrawal: { ...declared, sure: false, outcome: null, named: false, creator: "Studio Sommer", reference: null, refundBy: "2027-03-15" } };
    const receipt = Object.assign(row("withdrawal", unknown), { profile_id: NIL });
    const passedOn = Object.assign(row("owner_withdrawal", unknown), { profile_id: NIL });
    await job({ secrets: null });
    expect([receipt.state, passedOn.state]).toEqual(["sent", "sent"]);
    expect(accepted.map((email) => email.mail_rcpt)).toEqual(["ana@example.com", COMPANY.email]);
  });

  it("one that holds no declaration fails for good", async () => {
    const broken = row("withdrawal", { withdrawal: null });
    await job();
    expect([broken.state, broken.last_error, posts]).toEqual(["failed", "snapshot", 0]);
  });
});

describe("failures (EG13b, EG13c)", () => {
  it("a permanent 4xx fails at once and is never tried again", async () => {
    const row = addRow("confirmation", "visitor");
    plans = [422];
    await job();
    expect(row.state).toBe("failed");
    expect(row.permanent).toBe(true);
    expect(row.last_error).toBe("status_422");
    clock += 120 * MINUTE;
    await job();
    expect(posts).toBe(1);
  });

  it("a 5xx or 429 keeps its backoff (1, 5, 15, 60 minutes) and fails after 6 tries", async () => {
    const row = addRow("confirmation", "visitor", { expires: clock + 7 * 24 * 60 * MINUTE });
    plans = [503, 429, 503, 503, 503, 503];
    const waits: number[] = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      await job();
      if (row.state === "queued") {
        waits.push((Date.parse(row.due_at) - clock) / MINUTE);
        clock = Date.parse(row.due_at);
      }
    }
    expect(waits).toEqual([1, 5, 15, 60, 60]);
    expect(row.state).toBe("failed");
    expect(row.attempts).toBe(6);
    expect(row.last_error).toBe("status_503");
    expect(lists).toBe(0);
  });

  it("the backoff never waits past expires_at: the row expires instead", async () => {
    const row = addRow("confirmation", "visitor", { expires: clock + 3 * MINUTE });
    plans = [503, 503];
    await job();
    clock += MINUTE;
    await job();
    expect(row.state).toBe("expired");
    expect(posts).toBe(2);
  });

  it("a row past its expiry is expired, never sent (\"Nicht gesendet (zu spät)\")", async () => {
    const row = addRow("confirmation", "visitor", { expires: clock - 1 });
    await job();
    expect(row.state).toBe("expired");
    expect(posts).toBe(0);
  });

  it("an unusable snapshot fails the row permanently without a send", async () => {
    const row = addRow("confirmation", "visitor");
    row.snapshot = { kind: "confirmation" };
    await job();
    expect(row.state).toBe("failed");
    expect(row.last_error).toBe("snapshot");
    expect(posts).toBe(0);
  });
});

describe("MAIL-1: never resend blind", () => {
  it("a send that timed out after TEM accepted it is found through the list and never sent again", async () => {
    const row = addRow("confirmation", "visitor");
    plans = ["acceptThenTimeout"];
    await job();
    expect(row.state).toBe("queued");
    expect(row.unsettled_at).not.toBeNull();
    clock += MINUTE;
    await job();
    expect(row.state).toBe("sent");
    expect(row.provider_id).toBe("tem-1");
    clock += 120 * MINUTE;
    await job();
    expect(posts).toBe(1);
    expect(sentTo("ana@example.com")).toBe(1);
  });

  it("one TEM did not take is retried only once the second look, a minute later, finds nothing", async () => {
    const row = addRow("confirmation", "visitor");
    plans = ["timeout", "accept"];
    await job();
    clock += MINUTE;
    await job();
    expect(row.state).toBe("queued");
    expect(row.settle_looks).toBe(1);
    expect(posts).toBe(1);
    clock += MINUTE;
    await job();
    // Settled as not sent: it waits the backoff of its one try (1 minute), then goes.
    expect(row.state).toBe("queued");
    expect(posts).toBe(1);
    clock += MINUTE;
    await job();
    expect(row.state).toBe("sent");
    expect(posts).toBe(2);
    expect(lists).toBe(2);
    expect(sentTo("ana@example.com")).toBe(1);
  });

  it("a list that has not caught up on the first look still finds the e-mail on the second", async () => {
    const row = addRow("confirmation", "visitor");
    plans = ["acceptThenTimeout"];
    listPlan = "slow";
    await job();
    clock += 30_000;
    // A first look within the minute sees nothing yet; the second, a minute later, finds it.
    const [held] = claim(5, 60, true);
    if (held) await processRow(env(), { ...row, claim: held.claim, claimed_until: iso(clock + MINUTE), unsettled_at: row.unsettled_at });
    expect(row.state).toBe("queued");
    clock += MINUTE;
    await job();
    expect(row.state).toBe("sent");
    expect(posts).toBe(1);
  });

  it("a failing list leaves the row unknown, with no second send", async () => {
    const row = addRow("confirmation", "visitor");
    plans = ["network"];
    await job();
    listPlan = "fail";
    clock += MINUTE;
    await job();
    expect(row.state).toBe("unknown");
    expect(row.last_error).toBe("list_failed");
    clock += 120 * MINUTE;
    listPlan = "ok";
    await job();
    expect(posts).toBe(1);
  });

  it("two matches leave the row unknown, with no second send", async () => {
    const first = addRow("confirmation", "visitor");
    accepted.push({ id: "tem-earlier", mail_rcpt: "ana@example.com", subject: "", created_at: clock, status: "sent" });
    plans = ["acceptThenTimeout"];
    await job();
    const subject = accepted.find((email) => email.id === "tem-1")?.subject ?? "";
    const earlier = accepted.find((email) => email.id === "tem-earlier");
    if (earlier) earlier.subject = subject;
    clock += MINUTE;
    await job();
    expect(first.state).toBe("unknown");
    expect(first.last_error).toBe("list_several");
    expect(posts).toBe(1);
  });

  it("without a list (the console transport) an unanswered attempt is unknown, never resent", async () => {
    const row = addRow("confirmation", "visitor");
    row.unsettled_at = iso(clock - MINUTE);
    await job({ transport: { ...transport(), lister: null } });
    expect(row.state).toBe("unknown");
    expect(posts).toBe(0);
  });
});

describe("the review's fixes", () => {
  it("a 2xx whose body never arrived is settled through the list, never failed or resent", async () => {
    const row = addRow("confirmation", "visitor");
    plans = ["acceptNoId"];
    await job();
    expect(row.state).toBe("queued");
    expect(row.last_error).toBe("no_id");
    clock += MINUTE;
    await job();
    expect(row.state).toBe("sent");
    expect(posts).toBe(1);
  });

  it("an e-mail another row already owns is not taken as this row's (a second code a minute later)", async () => {
    const first = addRow("code", "visitor", { extra: { code: "111111" } });
    await job();
    expect(first.state).toBe("sent");
    const second = addRow("code", "visitor", { extra: { code: "111111" } });
    second.nth = 1;
    plans = ["timeout"];
    await job();
    clock += MINUTE;
    await job();
    // TEM's list shows the first code's e-mail (same recipient and subject), but that one is the first row's.
    expect(second.state).toBe("queued");
    expect(second.provider_id).toBeNull();
    clock += MINUTE;
    await job();
    clock += MINUTE;
    await job();
    expect(second.state).toBe("sent");
    expect(posts).toBe(3);
  });

  it("no send starts after 50 s of a run: the rest are released untried and go on the next run without settling", async () => {
    for (let index = 0; index < 5; index++) addRow("owner_new", "owner");
    let ticks = 0;
    // The claim happens in time, then the clock reads past the send deadline.
    await runOutboxJob(env(), () => (ticks++ <= 1 ? clock : clock + 51_000));
    expect(posts).toBe(0);
    expect(rows.every((row) => row.state === "queued" && row.claim === null && row.attempted_at === null && row.attempts === 0)).toBe(true);
    await job();
    expect(posts).toBe(5);
    expect(lists).toBe(0);
  });
});

describe("the B5 review", () => {
  it("R1: a gateway's 502 or 504 after TEM took the mail is settled through the list, never resent", async () => {
    for (const plan of ["acceptThen502", "acceptThen504"] as const) {
      rows = [];
      accepted = [];
      posts = 0;
      const row = addRow("confirmation", "visitor");
      plans = [plan];
      await job();
      expect([row.state, row.last_error, row.unsettled_at !== null]).toEqual(["queued", plan === "acceptThen502" ? "status_502" : "status_504", true]);
      clock += MINUTE;
      await job();
      expect(row.state).toBe("sent");
      expect(row.provider_id).toBe("tem-1");
      clock += 120 * MINUTE;
      await job();
      expect(posts).toBe(1);
      expect(sentTo("ana@example.com")).toBe(1);
    }
  });

  it("R1: a 500, 502, 504 or 408 TEM did not take goes again only once two looks found nothing", async () => {
    for (const status of [500, 502, 504, 408] as const) {
      rows = [];
      accepted = [];
      posts = 0;
      lists = 0;
      const row = addRow("confirmation", "visitor");
      plans = [status];
      await job();
      expect(row.unsettled_at).not.toBeNull();
      for (let look = 0; look < 3 && row.state === "queued"; look++) {
        clock += MINUTE;
        await job();
      }
      expect(row.state).toBe("sent");
      expect([posts, lists, sentTo("ana@example.com")]).toEqual([2, 2, 1]);
    }
  });

  it("R2: a 403 quotas_exceeded fails no row: the run releases them, stops, and is not ok", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const first = addRow("code", "visitor", { extra: { code: "123456" } });
    const second = addRow("owner_new", "owner");
    plans = ["quota"];
    const result = await job();
    expect(result.ok).toBe(false);
    expect(heartbeat.bookings?.ok).toBe(false);
    expect(error.mock.calls.flat().join(" ")).toContain("tem_quota");
    expect(posts).toBe(1);
    for (const row of [first, second]) expect([row.state, row.attempts, row.claim, row.attempted_at, row.unsettled_at, row.permanent]).toEqual(["queued", 0, null, null, null, false]);
    expect(first.snapshot).toMatchObject({ code: "123456" });
    // The quota is raised: the next run sends both, without settling anything.
    await job();
    expect([first.state, second.state, posts, lists]).toEqual(["sent", "sent", 3, 0]);
    error.mockRestore();
  });

  it("R2: 401, 403 and 404 are the account's or the path's (tem_auth, tem_path), never the message's", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const [status, code] of [[401, "tem_auth"], [403, "tem_auth"], [404, "tem_path"]] as const) {
      rows = [];
      error.mockClear();
      const row = addRow("confirmation", "visitor");
      plans = [status];
      expect((await job()).ok).toBe(false);
      expect([row.state, row.attempts, row.last_error]).toEqual(["queued", 0, null]);
      expect(error.mock.calls.flat().join(" ")).toContain(code);
    }
    error.mockRestore();
  });

  it("R2: a list TEM refuses (401) leaves the unsettled row to settle later, not unknown", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const row = addRow("confirmation", "visitor");
    plans = ["acceptThenTimeout"];
    await job();
    listPlan = "denied";
    clock += MINUTE;
    expect((await job()).ok).toBe(false);
    expect([row.state, row.unsettled_at !== null, row.claim]).toEqual(["queued", true, null]);
    listPlan = "ok";
    clock += 5 * MINUTE;
    await job();
    expect([row.state, row.provider_id, posts]).toEqual(["sent", "tem-1", 1]);
    error.mockRestore();
  });

  it("R9: code ahead of the database (no booking_notification_start yet) sends nothing, loses nothing, and the run is not ok", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const row = addRow("code", "visitor", { extra: { code: "123456" } });
    const behind = { ...db, rpc: (name: string, args: Record<string, unknown>) => (name === "booking_notification_start" ? Promise.resolve({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) : db.rpc(name, args)) };
    const result = await job({ db: behind as unknown as OutboxEnv["db"] });
    expect(result.ok).toBe(false);
    expect([row.state, row.attempts, row.claim, row.attempted_at, posts]).toEqual(["queued", 0, null, null, 0]);
    expect(error.mock.calls.flat().join(" ")).toContain("db_missing");
    error.mockRestore();
  });

  it("R9: without booking_notification_owned an unsettled row waits, released, instead of becoming unknown", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const row = addRow("confirmation", "visitor");
    plans = ["acceptThenTimeout"];
    await job();
    clock += MINUTE;
    const behind = { ...db, rpc: (name: string, args: Record<string, unknown>) => (name === "booking_notification_owned" ? Promise.resolve({ data: null, error: { code: "42883", message: "function does not exist" } }) : db.rpc(name, args)) };
    expect((await job({ db: behind as unknown as OutboxEnv["db"] })).ok).toBe(false);
    expect([row.state, row.unsettled_at !== null, row.claim]).toEqual(["queued", true, null]);
    error.mockRestore();
  });

  it("R3: a row a cancel superseded after the batch was loaded is never sent", async () => {
    const owner = addRow("owner_new", "owner");
    const reminder = addRow("reminder", "visitor", { extra: { reminderMinutes: 1440 } });
    // The owner's first send runs while the owner presses "Absagen": the reminder is superseded under the job's claim.
    duringPost = () => {
      if (reminder.state === "queued") finish(reminder, "superseded", "cancelled");
    };
    const result = await job();
    expect(owner.state).toBe("sent");
    expect([reminder.state, posts]).toEqual(["superseded", 1]);
    expect(result.states).toEqual({ sent: 1, left: 1 });
    expect(starts).toEqual([owner.id, reminder.id]);
  });

  it("R3: a reminder past its cut-off by the time its turn comes is not sent", async () => {
    const reminder = addRow("reminder", "visitor", { extra: { reminderMinutes: 60 } });
    reminder.reminder_starts = clock + 16 * MINUTE;
    const [held] = claim(5, 60, true);
    clock += 2 * MINUTE;
    expect(await sendClaimed(env(), [held ?? { id: "", claim: "" }])).toEqual({ queued: 1 });
    expect(posts).toBe(0);
  });

  it("R5: after the owner's resend, settling never takes the e-mail the first send left behind", async () => {
    const row = addRow("confirmation", "visitor");
    await job();
    expect(row.provider_id).toBe("tem-1");
    // Two seconds later "Erneut senden": the row is reset, and its send times out without TEM taking it.
    clock += 2000;
    reset(row);
    plans = ["timeout"];
    const [held] = claim(5, 60, true);
    expect(await sendClaimed(env(), [held ?? { id: "", claim: "" }])).toEqual({ queued: 1 });
    clock += MINUTE;
    await job();
    clock += MINUTE;
    await job();
    expect(row.provider_id).toBeNull();
    clock += MINUTE;
    await job();
    expect([row.state, row.provider_id, posts, sentTo("ana@example.com")]).toEqual(["sent", "tem-3", 3, 2]);
  });

  it("R5: the e-mail of a send whose row was superseded mid-send is that row's, not a later code's", async () => {
    const first = addRow("code", "visitor", { extra: { code: "111111" } });
    duringPost = () => {
      if (first.state === "queued") finish(first, "superseded", "replaced");
    };
    await job();
    expect([first.state, first.previous_provider_ids]).toEqual(["superseded", ["tem-1"]]);
    duringPost = null;
    const second = addRow("code", "visitor", { extra: { code: "111111" } });
    second.nth = 1;
    plans = ["timeout"];
    await job();
    clock += MINUTE;
    await job();
    clock += MINUTE;
    await job();
    expect(second.provider_id).toBeNull();
    clock += MINUTE;
    await job();
    expect([second.state, second.provider_id]).toEqual(["sent", "tem-3"]);
  });

  it("R5: the list is read from a few seconds before the attempt, not a minute", async () => {
    const row = addRow("confirmation", "visitor");
    plans = ["timeout"];
    await job();
    clock += MINUTE;
    await job();
    const url = fakeTem.mock.calls.map(([input]) => new URL(input instanceof Request ? input.url : input)).find((asked) => asked.pathname.endsWith("/emails") && asked.searchParams.has("since"));
    expect(Date.parse(row.unsettled_at ?? "") - Date.parse(url?.searchParams.get("since") ?? "")).toBe(5000);
  });

  it("R6: settling uses the subject that was sent, so a deploy that changed the words does not resend", async () => {
    const row = addRow("confirmation", "visitor");
    plans = ["acceptThenTimeout"];
    await job();
    expect(row.sent_subject).toBe(accepted[0]?.subject);
    const changed = { ...de, email: { ...de.email, booking: { ...de.email.booking, subject: { ...de.email.booking.subject, confirmation: "Gebucht: {service}" } } } };
    clock += MINUTE;
    await job({ translator: () => Promise.resolve(emailTranslator("de", changed as unknown as Record<string, unknown>)) });
    expect([row.state, row.provider_id, posts]).toEqual(["sent", "tem-1", 1]);
  });

  it("R6: an Arabic subject TEM stored without its isolate marks is still found", async () => {
    const row = addRow("confirmation", "visitor");
    row.snapshot = snapshot("confirmation", "visitor", { visitor: { name: "Ana Lima", email: "ana@example.com", phone: null, address: null, note: null, locale: "ar", timeZone: "Europe/Berlin" } });
    dropMarks = true;
    plans = ["acceptThenTimeout"];
    await job();
    expect(row.sent_subject).toMatch(/\u2068/);
    expect(accepted[0]?.subject).not.toMatch(/\u2068/);
    clock += MINUTE;
    await job();
    expect([row.state, row.provider_id, posts]).toEqual(["sent", "tem-1", 1]);
  });
});

describe("MAIL-1b: a sender that stopped between TEM and its done", () => {
  it("the lapsed claim's attempt is settled through the list first: found, so sent without a second send", async () => {
    const claimId = "11111111-1111-4111-8111-111111111111";
    const row = addRow("confirmation", "visitor", { claim: claimId });
    // The inline send reached TEM, then the function was frozen before booking_notification_done.
    accepted.push({ id: "tem-inline", mail_rcpt: "ana@example.com", subject: "", created_at: clock, status: "new" });
    const rendered = await import("./outbox").then(({ renderRow }) => renderRow(env(), row, "termine@mail.linkyo.test", emailTranslator("de", de as unknown as Record<string, unknown>)));
    const inline = accepted[0];
    if (inline) inline.subject = rendered.subject;
    clock += 3 * MINUTE;
    await job();
    expect(row.state).toBe("sent");
    expect(row.provider_id).toBe("tem-inline");
    expect(posts).toBe(0);
  });

  it("not in the list on two looks: then it is sent once", async () => {
    const row = addRow("confirmation", "visitor", { claim: "11111111-1111-4111-8111-111111111111" });
    clock += 3 * MINUTE;
    await job();
    expect(posts).toBe(0);
    expect(row.settle_looks).toBe(1);
    clock += MINUTE;
    await job();
    expect(row.state).toBe("sent");
    expect(posts).toBe(1);
  });
});

describe("reminders (EW1, EW12)", () => {
  it("two reminder values give two reminders, each sent once", async () => {
    const day = addRow("reminder", "visitor", { extra: { reminderMinutes: 1440 } });
    const hour = addRow("reminder", "visitor", { due: clock + 60 * MINUTE, extra: { reminderMinutes: 60 } });
    hour.nth = 1;
    await job();
    clock += 60 * MINUTE;
    await job();
    expect([day.state, hour.state]).toEqual(["sent", "sent"]);
    expect(posts).toBe(2);
  });

  it("none while reminders_on is false: the due reminder is superseded", async () => {
    const row = addRow("reminder", "visitor", { extra: { reminderMinutes: 1440 } });
    await job({ remindersOn: false });
    expect(row.state).toBe("superseded");
    expect(row.last_error).toBe("reminders_off");
    expect(posts).toBe(0);
  });

  it("no reminder after the start when the job resumes late", async () => {
    const row = addRow("reminder", "visitor", { extra: { reminderMinutes: 60 } });
    row.reminder_starts = clock + 10 * MINUTE;
    await job();
    expect(row.state).toBe("superseded");
    expect(posts).toBe(0);
  });
});

describe("the job's run", () => {
  it("stops claiming after 45 seconds", async () => {
    for (let index = 0; index < 12; index++) addRow("owner_new", "owner");
    let ticks = 0;
    const result = await runOutboxJob(env(), () => (ticks++ <= 1 ? clock : clock + JOB_CLAIM_BUDGET_MS));
    expect(result.batches).toBe(1);
    expect(posts).toBe(5);
  });

  it("polls delivery: TEM's sent is Zugestellt, failed is Nicht zustellbar (EG13d), from a minute after the send", async () => {
    const first = addRow("owner_new", "owner");
    const second = addRow("confirmation", "visitor");
    await job();
    expect([first.delivery, second.delivery]).toEqual(["accepted", "accepted"]);
    const [a, b] = accepted;
    if (a) a.status = "sent";
    if (b) b.status = "failed";
    // Within the first minute nobody asks (the test review's EG1 race: "Unterwegs" stays until TEM's word is final).
    expect(await job()).toMatchObject({ polled: 0 });
    clock += MINUTE;
    const result = await job();
    expect([first.delivery, second.delivery]).toEqual(["delivered", "undeliverable"]);
    expect(result).toMatchObject({ ok: true, delivered: 1, undeliverable: 1 });
  });

  it("writes the heartbeat; without a transport the run is not ok", async () => {
    await job();
    expect(heartbeat.bookings).toEqual({ ok: true, at: clock });
    await job({ transport: null });
    expect(heartbeat.bookings?.ok).toBe(false);
  });
});
