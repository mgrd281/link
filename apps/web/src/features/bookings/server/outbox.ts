import "server-only";

import { after } from "next/server";

import { EmailSendError, type EmailMessage } from "@/features/email/types";
import { BookingMailError, bookingEmail, bookingMailLocale, isBookingMailKind, type BookingMailInput, type ManageAccess } from "@/features/email/templates/booking-mail";
import { emailTranslator, type EmailLocale, type EmailT } from "@/features/email/templates/render";
import { siteUrl } from "@/lib/site-url";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase, type Db } from "@/lib/supabase/server";

import { manageLink } from "./invite";
import { bookingTransport, type BookingTransport } from "./mail-transport";
import { remindersSwitchOn } from "./reminders";
import { zoneParity } from "./zone-parity";
import { bookingSecrets, manageCode, manageToken, type BookingSecrets } from "./tokens";

/**
 * The sender side of the outbox (ADR 0110 §11, §12; plan B5 items 2, 3, 7 and 9). Three ways a row leaves:
 * - inline: the visitor functions insert their first sends already claimed, and the route (or the form's server action)
 *   sends them in `after()` under that claim (`sendInline`); the owner's route claims its rows by id (`sendClaimed`);
 * - the job (`runOutboxJob`, `/api/maintenance/bookings`, woken by pg_cron every 5 minutes): batches of 5 under a
 *   60-second lease, no new batch after 45 seconds, then the delivery polling, the daily zone parity, the heartbeat;
 * - never twice: `booking_notification_done` changes nothing without the row's live claim, and an attempt nobody heard
 *   back from (a timeout, a lost connection, a gateway's 500, 502, 504 or 408, a sender that stopped before its done:
 *   `unsettled_at`) is settled through the transport's list before the row may go again (MAIL-1, MAIL-1b). One match:
 *   sent with that id. Nothing on two looks a minute apart: due again. A failing list or several matches: 'unknown',
 *   for a person to check. Only 429 and 503 (TEM said it did not take the mail) back off without settling;
 * - right before each send, `booking_notification_start` has the last word under the row's lock (B5 review R3, R4): the
 *   row is still queued under this claim with the margin left (a reminder: its booking still confirmed, unmoved, before
 *   the cut-off). It starts the attempt and keeps the exact subject, which settling matches against (R6). No: released;
 * - a refusal of the account rather than the message (TEM's 401, 403 or 404, its quota) fails no row (R2): every held
 *   row is released untried and the run stops, not ok, so the heartbeat goes stale and the reminder settings hide. So
 *   does a database without the sender's functions (code deployed ahead of 20261222100000; R9).
 * Logs hold counts and codes only: never an address, a name, a code or a subject.
 */

/** A first send's lease is 120 s and TEM's timeout 8 s: no send starts with less than this left on the claim. */
export const SEND_MARGIN_MS = 15_000;
/** The job's batches (ADR §12). */
export const JOB_BATCH = 5;
export const JOB_LEASE_SECONDS = 60;
/** No batch is claimed after this much of a run (the route's maxDuration is 60 s). */
export const JOB_CLAIM_BUDGET_MS = 45_000;
/** No send starts after this much of a run: a TEM call takes up to 8 s (plus its mark), and the function ends at 60 s. Rows still held
 * then are released untried (no attempt, no try counted), so the next run takes them at once without settling. */
export const JOB_SEND_DEADLINE_MS = 46_000;
/** The delivery polling and the daily parity run only when this much of the run is left over. */
export const JOB_EXTRAS_BEFORE_MS = 30_000;
/** Rows whose delivery one run asks about. */
export const POLL_ROWS = 50;
/** How far around an unanswered attempt the list is read: from its start (attempted_at, written right before the send)
 * less a few seconds of clock skew, until five minutes after it (the request may have been accepted until its timeout).
 * Never a minute before: an earlier attempt's e-mail must not count as this one's (B5-R5). */
export const SETTLE_BEFORE_MS = 5_000;
export const SETTLE_AFTER_MS = 5 * 60_000;
/** The heartbeat's job names. */
export const JOB_NAME = "bookings";
export const PARITY_JOB = "bookings-parity";
export const PARITY_EVERY_MS = 24 * 60 * 60_000;

/** One row as `booking_notifications_load` returns it. */
export interface OutboxRow {
  id: string;
  claim: string | null;
  claimed_until: string | null;
  state: string;
  kind: string;
  recipient: string;
  booking_id: string | null;
  profile_id: string;
  sequence: number;
  nth: number;
  attempts: number;
  due_at: string;
  expires_at: string;
  attempted_at: string | null;
  unsettled_at: string | null;
  settle_looks: number;
  /** The exact subject of the attempt in flight, written by `booking_notification_start` (B5-R6). */
  sent_subject: string | null;
  snapshot: unknown;
}

export type DoneOutcome = "sent" | "failed" | "uncertain" | "found" | "not_found" | "unknown" | "released";

/** Everything the sender needs, injectable for the units. */
export interface OutboxEnv {
  db: Db;
  transport: BookingTransport | null;
  secrets: BookingSecrets | null;
  /** Linkyo's own origin (manage and dashboard links). */
  site: string;
  ownHosts: readonly string[];
  now: () => Date;
  translator: (locale: EmailLocale) => Promise<EmailT>;
  remindersOn: boolean;
}

const MESSAGES = {
  de: () => import("@/messages/de.json"),
  en: () => import("@/messages/en.json"),
  ar: () => import("@/messages/ar.json"),
} as const;
const translators = new Map<EmailLocale, Promise<EmailT>>();

/** The e-mail words of one language, read once per server process. */
export function messagesTranslator(locale: EmailLocale): Promise<EmailT> {
  let found = translators.get(locale);
  if (found === undefined) {
    found = MESSAGES[locale]().then((module) => emailTranslator(locale, module.default as unknown as Record<string, unknown>));
    translators.set(locale, found);
  }
  return found;
}

/** The environment of this server: the service client, the booking transport, the token secret and the site. */
export function outboxEnv(): OutboxEnv {
  const site = siteUrl();
  return {
    db: serviceSupabase(),
    transport: bookingTransport(),
    secrets: bookingSecrets(),
    site: site.origin,
    ownHosts: [site.host],
    now: () => new Date(),
    translator: messagesTranslator,
    remindersOn: remindersSwitchOn(),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The manage link and code of a booking for its visitor, derived (never stored) from id and token version. */
function manageAccess(secrets: BookingSecrets, locale: EmailLocale, id: string, version: number): ManageAccess {
  return { link: manageLink(locale, manageToken(secrets, id, version)), code: manageCode(secrets, id, version) };
}

/**
 * The mail of one row. Visitor mails about a booking carry its manage link and code, except the code e-mail of a hold
 * (no booking to manage yet) and those that outlived their account: a cancellation because it was deleted, and a lapsed
 * or declined request that still waited then (`accountDeleted`, booking_profile_deleted). Those bookings are gone. A row to
 * the creator that belongs to no booking (`notify_email_code`, `calendar_stale`) is made from its snapshot alone.
 */
export function renderRow(env: Pick<OutboxEnv, "secrets" | "site" | "ownHosts" | "now">, row: OutboxRow, sender: string, t: EmailT): EmailMessage {
  if (!isBookingMailKind(row.kind) || (row.recipient !== "visitor" && row.recipient !== "owner")) throw new BookingMailError(`kind ${row.kind}`);
  const snapshot = isRecord(row.snapshot) ? row.snapshot : {};
  const base = { kind: row.kind, recipient: row.recipient, snapshot } as const;
  const locale = bookingMailLocale(base);
  const booking = isRecord(snapshot.booking) ? snapshot.booking : null;
  const secrets = env.secrets;
  let manage: ManageAccess | undefined;
  let manageFor: BookingMailInput["manageFor"];
  if (row.recipient === "visitor" && secrets !== null) {
    const gone = (row.kind === "cancelled" && snapshot.reason === "account_deleted") || snapshot.accountDeleted === true;
    if (booking !== null && row.kind !== "code" && !gone && typeof booking.id === "string" && typeof booking.tokenVersion === "number") {
      manage = manageAccess(secrets, locale, booking.id, booking.tokenVersion);
    }
    if (row.kind === "link_resend") manageFor = (id, version) => manageAccess(secrets, locale, id, version);
  }
  return bookingEmail({ ...base, manage, manageFor, site: env.site, sender, ownHosts: env.ownHosts, now: env.now() }, t);
}

/**
 * Nothing can be sent right now, whatever the row: the transport refused the account, not the message (B5-R2: its key,
 * its permissions, its quota or its path), or the database lacks the sender's functions (B5-R9). The held rows are
 * released untried and the run stops, not ok.
 */
export class RunStopped extends Error {
  constructor(readonly code: "tem_auth" | "tem_quota" | "tem_path" | "db_missing") {
    super(code);
    this.name = "RunStopped";
  }
}

/** A 401, a 403 (TEM's "quotas_exceeded" among them) or a 404 on TEM's project or region path. Releasing the row is
 * safe: TEM took nothing it answered with these. */
function refusal(error: unknown): RunStopped | null {
  if (!(error instanceof EmailSendError)) return null;
  if (error.status === 401) return new RunStopped("tem_auth");
  if (error.status === 403) return new RunStopped(error.providerCode === "quotas_exceeded" ? "tem_quota" : "tem_auth");
  if (error.status === 404) return new RunStopped("tem_path");
  return null;
}

/** HTTP answers that say the transport did not take the mail: back off and try again without settling. */
const NOT_TAKEN = new Set([429, 503]);

/** An error as a code for `last_error` (^[a-z0-9_]{1,40}$), never its message. */
function errorCode(error: unknown): { outcome: DoneOutcome; code: string; permanent: boolean } {
  if (error instanceof BookingMailError) return { outcome: "failed", code: "snapshot", permanent: true };
  if (error instanceof EmailSendError) {
    // A 2xx whose body could not be read (the connection dropped, the timeout fired mid-body): TEM may well have taken
    // it. Settled through the list like a timeout, never failed and never resent blind (review of B5).
    if (error.failure === "permanent" && error.status !== undefined && error.status >= 200 && error.status < 300) return { outcome: "uncertain", code: "no_id", permanent: false };
    if (error.failure === "permanent") return { outcome: "failed", code: error.status === undefined ? "refused" : `status_${String(error.status)}`, permanent: true };
    // TEM said it did not take the mail (429, 503): back off and try again.
    if (error.status !== undefined && NOT_TAKEN.has(error.status)) return { outcome: "failed", code: `status_${String(error.status)}`, permanent: false };
    // A 500, a gateway's 502 or 504, a 408: the backend may already have stored it (B5-R1). Settled like a timeout.
    if (error.status !== undefined) return { outcome: "uncertain", code: `status_${String(error.status)}`, permanent: false };
    // No answer: it may have gone. Never resent before the list settles it (MAIL-1).
    return { outcome: "uncertain", code: error.message.includes("timed out") ? "timeout" : "network", permanent: false };
  }
  // Anything else (the capture folder, a bug) happened before or without the transport taking it.
  return { outcome: "failed", code: "send_error", permanent: false };
}

async function done(env: OutboxEnv, row: OutboxRow, outcome: DoneOutcome, extra: { providerId?: string; code?: string; permanent?: boolean } = {}): Promise<string | null> {
  if (row.claim === null) return null;
  const { data, error } = await env.db.rpc("booking_notification_done", {
    notification: row.id,
    done_claim: row.claim,
    outcome,
    ...(extra.providerId === undefined ? {} : { provider_id: extra.providerId }),
    ...(extra.code === undefined ? {} : { error_code: extra.code }),
    ...(extra.permanent === undefined ? {} : { permanent: extra.permanent }),
  });
  if (error) {
    console.error(`bookings: outbox done failed ${error.code === "" ? "unknown" : error.code}`);
    return null;
  }
  return data;
}

/**
 * Settles an unanswered attempt through the transport's list (MAIL-1, MAIL-1b): the same recipient and the exact subject
 * that was sent (`sent_subject`; the mail rendered again only for a row that has none), accepted from a few seconds
 * before the attempt to five minutes after it. A list the transport refuses (401, 403, 404) leaves the row unsettled
 * for a later run and stops this one.
 */
async function settle(env: OutboxEnv, row: OutboxRow, message: EmailMessage): Promise<string | null> {
  const lister = env.transport?.lister ?? null;
  if (lister === null || row.unsettled_at === null) return done(env, row, "unknown", { code: "no_list" });
  const attempt = Date.parse(row.unsettled_at);
  const until = Math.min(attempt + SETTLE_AFTER_MS, env.now().getTime());
  let found;
  try {
    found = await lister.find({ to: message.to, subject: row.sent_subject ?? message.subject, since: new Date(attempt - SETTLE_BEFORE_MS), until: new Date(until) });
  } catch (error) {
    const refused = refusal(error);
    if (refused !== null) {
      await done(env, row, "released");
      throw refused;
    }
    return done(env, row, "unknown", { code: "list_failed" });
  }
  // An e-mail a row already owns, as its id or as one an earlier attempt left behind (a resend's reset, a send whose
  // row was superseded mid-send), is not this one (B5-R5).
  const ids = found.map((email) => email.id);
  let owned: Set<string>;
  if (ids.length === 0) owned = new Set();
  else {
    const { data, error } = await env.db.rpc("booking_notification_owned", { ids });
    if (error && missingInDatabase(error)) {
      await done(env, row, "released");
      throw new RunStopped("db_missing");
    }
    if (error) return done(env, row, "unknown", { code: "list_failed" });
    owned = new Set(data);
  }
  const candidates = found.filter((email) => !owned.has(email.id));
  if (candidates.length === 1 && candidates[0] !== undefined) return done(env, row, "found", { providerId: candidates[0].id });
  if (candidates.length > 1) return done(env, row, "unknown", { code: "list_several" });
  return done(env, row, "not_found");
}

/**
 * One held row: settle it if an earlier attempt is unanswered, else send it, then mark it. Answers its new state. Throws
 * `RunStopped` (after releasing the row) when nothing can be sent right now.
 */
export async function processRow(env: OutboxEnv, row: OutboxRow): Promise<string | null> {
  const transport = env.transport;
  if (row.claim === null) return null;
  if (transport === null || (row.recipient === "visitor" && env.secrets === null)) return done(env, row, "failed", { code: "config", permanent: false });
  let message: EmailMessage;
  try {
    const t = await env.translator(bookingMailLocale({ kind: isBookingMailKind(row.kind) ? row.kind : "confirmation", recipient: row.recipient === "owner" ? "owner" : "visitor", snapshot: isRecord(row.snapshot) ? row.snapshot : {} }));
    message = renderRow(env, row, transport.from, t);
  } catch (error) {
    const failure = errorCode(error);
    return done(env, row, failure.outcome === "uncertain" ? "failed" : failure.outcome, { code: failure.code, permanent: failure.permanent });
  }
  if (row.unsettled_at !== null) return settle(env, row, message);
  // The last word, under the row's lock and by the database's clock: still queued under this claim, well inside the
  // lease (one that lapses mid-send would let another sender take the row), a reminder still due. Else released
  // untried: no attempt recorded, no try counted, so nothing needs settling (B5-R3, B5-R4).
  const { data: go, error: notStarted } = await env.db.rpc("booking_notification_start", {
    notification: row.id,
    start_claim: row.claim,
    subject: message.subject,
    margin_seconds: SEND_MARGIN_MS / 1000,
  });
  if (notStarted && missingInDatabase(notStarted)) {
    await done(env, row, "released");
    throw new RunStopped("db_missing");
  }
  if (notStarted || !go) return done(env, row, "released");
  try {
    const result = await transport.sender.send(message);
    return await done(env, row, "sent", { providerId: result.id });
  } catch (error) {
    const refused = refusal(error);
    if (refused !== null) {
      await done(env, row, "released");
      throw refused;
    }
    const failure = errorCode(error);
    return done(env, row, failure.outcome, { code: failure.code, permanent: failure.permanent });
  }
}

/** The rows of these ids that this sender holds: queued under one of the given claims. */
async function heldRows(env: OutboxEnv, claims: ReadonlyMap<string, string>): Promise<OutboxRow[]> {
  if (claims.size === 0) return [];
  const { data, error } = await env.db.rpc("booking_notifications_load", { ids: [...claims.keys()] });
  if (error) {
    console.error(`bookings: outbox load failed ${error.code === "" ? "unknown" : error.code}`);
    return [];
  }
  return (data as OutboxRow[]).filter((row) => row.state === "queued" && row.claim !== null && claims.get(row.id) === row.claim);
}

/** Processes the held rows one after the other; answers how many reached each state. Past `stopAt` (a clock value)
 * the rest are released untried; so are they when nothing can be sent right now (`RunStopped`, thrown on). */
async function processAll(env: OutboxEnv, claims: ReadonlyMap<string, string>, stopAt?: () => boolean): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const held = await heldRows(env, claims);
  for (const [index, row] of held.entries()) {
    let state: string | null;
    try {
      state = stopAt?.() === true ? await done(env, row, "released") : await processRow(env, row);
    } catch (error) {
      if (error instanceof RunStopped) for (const rest of held.slice(index + 1)) await done(env, rest, "released");
      throw error;
    }
    counts[state ?? "left"] = (counts[state ?? "left"] ?? 0) + 1;
  }
  return counts;
}

/** What a log line may say about a failed send: a refusal's code, else the error's name. */
const failureName = (error: unknown) => (error instanceof RunStopped ? error.code : error instanceof Error ? error.name : "unknown");

/** The first sends one answer listed under its claim (`{ claim, notifications: [{ id }] }`), sent now. */
export function sendHeld(env: OutboxEnv, claim: string, ids: readonly string[]): Promise<Record<string, number>> {
  return processAll(env, new Map(ids.map((id) => [id, claim])));
}

/** The rows a route claimed by id (`booking_notifications_claim_ids`), each under its own claim. */
export function sendClaimed(env: OutboxEnv, mails: readonly { id: string; claim: string }[]): Promise<Record<string, number>> {
  return processAll(env, new Map(mails.map((mail) => [mail.id, mail.claim])));
}

/** The claim and the row ids of a visitor function's answer, if it wrote first sends. */
export function firstSends(answer: unknown): { claim: string; ids: string[] } | null {
  if (!isRecord(answer) || typeof answer.claim !== "string" || !Array.isArray(answer.notifications)) return null;
  const ids = answer.notifications.flatMap((note) => (isRecord(note) && typeof note.id === "string" ? [note.id] : []));
  return ids.length === 0 ? null : { claim: answer.claim, ids };
}

/**
 * Sends a visitor function's first sends after the answer has gone (`after()`), under the claim it wrote them with.
 * Outside a request (unit tests of the callers) there is nothing to schedule on, and the rows wait for their lease to
 * lapse and the job to settle and send them.
 */
export function sendInline(answer: unknown, env: () => OutboxEnv = outboxEnv): void {
  const sends = firstSends(answer);
  if (sends === null) return;
  try {
    after(async () => {
      try {
        await sendHeld(env(), sends.claim, sends.ids);
      } catch (error) {
        console.error("bookings: inline send failed", failureName(error));
      }
    });
  } catch {
    // No request scope: the job sends them.
  }
}

/** The owner's and the team's rows, claimed by id, sent after the answer. */
export function sendClaimedAfter(mails: readonly { id: string; claim: string }[], env: () => OutboxEnv = outboxEnv): void {
  if (mails.length === 0) return;
  after(async () => {
    try {
      await sendClaimed(env(), mails);
    } catch (error) {
      console.error("bookings: owner send failed", failureName(error));
    }
  });
}

/** What one run of the job did, in counts. */
export interface JobResult {
  ok: boolean;
  batches: number;
  states: Record<string, number>;
  polled: number;
  delivered: number;
  undeliverable: number;
  parity: "ok" | "mismatch" | "skipped" | "failed";
}

async function pollDeliveries(env: OutboxEnv, stop: () => boolean): Promise<{ polled: number; delivered: number; undeliverable: number }> {
  const lister = env.transport?.lister ?? null;
  const result = { polled: 0, delivered: 0, undeliverable: 0 };
  if (lister === null) return result;
  const { data, error } = await env.db.rpc("booking_notifications_polling", { max_rows: POLL_ROWS });
  if (error) throw new Error(`polling ${error.code}`);
  for (const row of data) {
    if (stop()) break;
    result.polled += 1;
    let delivery;
    try {
      delivery = await lister.delivery(row.provider_id);
    } catch {
      continue;
    }
    if (delivery === "accepted") continue;
    const { error: marked } = await env.db.rpc("booking_notification_delivery", { sent_id: row.provider_id, delivery });
    if (!marked) result[delivery] += 1;
  }
  return result;
}

/** Whether the daily parity check is due: its heartbeat is older than a day (or missing). */
async function parityDue(env: OutboxEnv): Promise<boolean> {
  const { data, error } = await env.db.from("booking_heartbeat").select("last_run_at").eq("job", PARITY_JOB).maybeSingle();
  if (error) return false;
  return !data?.last_run_at || env.now().getTime() - Date.parse(data.last_run_at) >= PARITY_EVERY_MS;
}

/**
 * One run of the job (ADR §12): batches until the queue is empty or 45 seconds have passed, then the delivery polling,
 * the daily zone parity for the zones in use, and the heartbeat ('bookings'; last_ok_at only when nothing failed).
 */
export async function runOutboxJob(env: OutboxEnv, clock: () => number = Date.now): Promise<JobResult> {
  const started = clock();
  const result: JobResult = { ok: true, batches: 0, states: {}, polled: 0, delivered: 0, undeliverable: 0, parity: "skipped" };
  try {
    if (env.transport === null) throw new Error("transport");
    while (clock() - started < JOB_CLAIM_BUDGET_MS) {
      const { data, error } = await env.db.rpc("booking_notifications_claim", { max_rows: JOB_BATCH, lease_seconds: JOB_LEASE_SECONDS, reminders_on: env.remindersOn });
      if (error) throw new Error(`claim ${error.code}`);
      if (data.length === 0) break;
      result.batches += 1;
      const states = await processAll(env, new Map(data.map((row) => [row.id, row.claim])), () => clock() - started >= JOB_SEND_DEADLINE_MS);
      for (const [state, count] of Object.entries(states)) result.states[state] = (result.states[state] ?? 0) + count;
    }
    if (clock() - started < JOB_EXTRAS_BEFORE_MS) Object.assign(result, await pollDeliveries(env, () => clock() - started >= JOB_SEND_DEADLINE_MS));
    if (clock() - started < JOB_EXTRAS_BEFORE_MS && (await parityDue(env))) {
      const parity = await zoneParity(env.db, env.now());
      result.parity = parity === null ? "ok" : parity === "failed" ? "failed" : "mismatch";
      if (parity !== null) console.error(`bookings: zone parity ${parity === "failed" ? "could not run" : "differs"}`);
      // A check that could not ask the database is tried again on the next run, not a day later.
      if (parity !== "failed") await env.db.rpc("booking_heartbeat_beat", { job: PARITY_JOB, ok: parity === null });
    }
  } catch (error) {
    result.ok = false;
    console.error("bookings: job failed", error instanceof Error ? error.message.replace(/[^a-z0-9_ ]/gi, "").slice(0, 40) : "unknown");
  }
  await env.db.rpc("booking_heartbeat_beat", { job: JOB_NAME, ok: result.ok });
  console.warn(JSON.stringify({ evt: "bookings_job", ok: result.ok, batches: result.batches, states: result.states, polled: result.polled, parity: result.parity }));
  return result;
}
