import "server-only";

import { after } from "next/server";

import type { SafeFetch } from "@/features/ai/server/safe-fetch";
import { BOOKING_LIMITS } from "@/features/bookings/limits";
import type { AvailabilityRows } from "@/features/bookings/slots";
import type { Database, Json } from "@/lib/supabase/database.types";
import { serviceSupabase, type Db } from "@/lib/supabase/server";

import { calendarFetcher, readCalendar, type CalendarError, type CalendarRead } from "./calendar-fetch";
import { sqlCode, type DatabaseError } from "./respond";

/**
 * Who reads the creators' own calendars, and when (ADR 0110 §13; plan B7 item 2). Each read is one calendar under one
 * claim (`booking_calendars_claim`): fetched and parsed (calendar-fetch.ts), then written under that claim as its busy
 * times, as unchanged or as failed with a code. Three callers:
 * - the job (`runCalendarJob`, /api/maintenance/booking-calendars, woken by pg_cron every 15 minutes): every calendar of
 *   an account whose bookings are on, CALENDAR_PARALLEL at a time, one whose last read failed or was slow an hour later;
 * - a visitor's slot read whose copy is old (`scheduleCalendarRefresh`): the answer is made from the copy, and the
 *   calendars are read after it has gone. A slot request never waits for a calendar;
 * - the owner's "Neu lesen" (`readOneForOwner`): one calendar, at once, at most once a minute.
 * A suspended account's calendars are read by none of them (the claim hands none out).
 *
 * A calendar is claimed only when its read starts, so a claim never lapses while it waits for a turn. The parser blocks
 * the thread for up to CALENDAR_PARSE_MS, so the longest a read can take is its fetch and the parsing of everything read
 * beside it: 15 s and 4 × 3 s, well inside the claim's 60 s. A run claims nothing after CALENDAR_CLAIM_BUDGET_MS, so its
 * last reads end, and the heartbeat is written, before the route's 60 s are over.
 *
 * Logs hold counts and codes only: never an address, a host, a label or an account.
 */

/** The job's name in `booking_heartbeat`. */
export const CALENDAR_JOB = "booking-calendars";
/** Calendars one run of the job reads at the same time. */
export const CALENDAR_PARALLEL = 4;
export const CALENDAR_LEASE_SECONDS = 60;
/** A little less than the 15 minutes between two runs, so each run reads every calendar again. */
export const CALENDAR_JOB_MIN_AGE_SECONDS = 14 * 60;
/** No calendar is claimed after this much of a run. */
export const CALENDAR_CLAIM_BUDGET_MS = 25_000;
/** A visitor's slot read takes an account's calendars from this age on (`calendarsDue` says so too). */
export const CALENDAR_VISITOR_MIN_AGE_SECONDS = BOOKING_LIMITS.calendarReadMinutes * 60;
/** An account's calendars are read together: there are never more. */
export const CALENDAR_VISITOR_MAX = BOOKING_LIMITS.maxCalendars;
/** How often one server process schedules a read for the same account, and how many accounts it remembers. */
const ASK_EVERY_MS = 60_000;
const ASK_ACCOUNTS = 500;

/** What a read needs, injectable for the units. */
export interface CalendarEnv {
  db: Db;
  fetcher: SafeFetch;
  /** Milliseconds. */
  now: () => number;
}

/** This server's: the service client and the fetcher for calendars (one per run or request). */
export function calendarEnv(db: Db = serviceSupabase()): CalendarEnv {
  return { db, fetcher: calendarFetcher(), now: Date.now };
}

/** The database refused or did not answer. Its own words stay in `database`, out of the message. */
export class CalendarDatabaseError extends Error {
  constructor(readonly database: DatabaseError) {
    super("the calendars' database call failed");
    this.name = "CalendarDatabaseError";
  }
}

/** What a run did, in counts. */
export interface CalendarRun {
  /** False only for a database or an unexpected error: a creator's broken calendar is no failure of ours. */
  ok: boolean;
  /** Read and stored. */
  read: number;
  notModified: number;
  failed: Partial<Record<CalendarError, number>>;
  /** The claim was no longer ours when the read ended: removed meanwhile, or taken over after it lapsed. */
  lost: number;
  /** Database and unexpected errors by code or name. */
  errors: Record<string, number>;
  /** Busy times stored. */
  spans: number;
  /** Repeating events whose rule the parser does not know: only their first date blocks. */
  unsupported: number;
  /** Events in a time zone nobody knows, read in the account's. */
  zoneGuessed: number;
  /** Calendars with more busy times than are kept. */
  truncated: number;
}

const emptyRun = (): CalendarRun => ({
  ok: true,
  read: 0,
  notModified: 0,
  failed: {},
  lost: 0,
  errors: {},
  spans: 0,
  unsupported: 0,
  zoneGuessed: 0,
  truncated: 0,
});

type ClaimedCalendar = Database["public"]["Functions"]["booking_calendars_claim"]["Returns"][number];

/** An error as a log may name it: the database's code or the error's name, never a message. */
function errorName(error: unknown): string {
  if (!(error instanceof CalendarDatabaseError)) return error instanceof Error ? error.name : "unknown";
  const code = sqlCode(error.database) ?? error.database.code ?? "";
  return code === "" ? "no_answer" : code;
}

function countError(run: CalendarRun, error: unknown): void {
  const name = errorName(error);
  run.ok = false;
  run.errors[name] = (run.errors[name] ?? 0) + 1;
}

/** The errors of a read nobody waits a log line for (a refresh, "Neu lesen"). */
function logErrors(run: CalendarRun): void {
  if (!run.ok) console.error(`bookings: calendar read failed ${Object.keys(run.errors).join(" ")}`);
}

/** Claims at most `rows` calendars whose last attempt is `minAgeSeconds` old: any account's, or those of one scope. */
async function claimCalendars(
  db: Db,
  rows: number,
  minAgeSeconds: number,
  scope: { handle?: string; connection?: string; account?: string } = {},
): Promise<ClaimedCalendar[]> {
  const { data, error } = await db.rpc("booking_calendars_claim", {
    max_rows: rows,
    lease_seconds: CALENDAR_LEASE_SECONDS,
    min_age_seconds: minAgeSeconds,
    ...scope,
  });
  if (error) throw new CalendarDatabaseError(error);
  return data;
}

/** Our own code failed on this file, so it counts as one that could not be parsed this time. */
const UNREADABLE: CalendarRead = { kind: "failed", code: "parse_timeout", permanent: false };

/** Fetches and parses one claimed calendar. */
async function read(env: CalendarEnv, row: ClaimedCalendar, run: CalendarRun): Promise<CalendarRead> {
  try {
    return await readCalendar(env.fetcher, {
      url: row.url,
      etag: row.etag,
      lastModified: row.last_modified,
      zone: row.time_zone,
      windowFrom: new Date(row.window_from),
      windowTo: new Date(row.window_to),
      ownIds: new Set(row.own_ids),
    });
  } catch (error) {
    // Its owner must still hear that it is not being read.
    countError(run, error);
    return UNREADABLE;
  }
}

/** Writes what came of a read, under its claim. */
function write(db: Db, row: ClaimedCalendar, found: CalendarRead) {
  const claim = { connection: row.id, claim: row.claim };
  switch (found.kind) {
    case "ok":
      return db.rpc("booking_calendar_store", {
        ...claim,
        spans: found.spans as unknown as Json,
        // The database keeps an empty one as none.
        etag: found.etag ?? "",
        last_modified: found.lastModified ?? "",
        window_end: row.window_to,
        read_zone: row.time_zone,
      });
    case "notModified":
      return db.rpc("booking_calendar_not_modified", claim);
    case "failed":
      return db.rpc("booking_calendar_failed", { ...claim, code: found.code, permanent: found.permanent });
  }
}

/**
 * Reads one claimed calendar and writes what came of it. False when the claim was no longer ours, so nothing was
 * written; throws CalendarDatabaseError when the database did not take it (the claim then lapses and a later run reads
 * the calendar again).
 */
async function readClaimed(env: CalendarEnv, row: ClaimedCalendar, run: CalendarRun): Promise<boolean> {
  let found = await read(env, row, run);
  let written = await write(env.db, row, found);
  if (found.kind === "ok" && written.error !== null && sqlCode(written.error) === "invalid") {
    // The list itself is refused, and so would be the next one from the same file. Left at that, the calendar would
    // never be stored again, without an error on its row and without the owner's e-mail.
    countError(run, new CalendarDatabaseError(written.error));
    found = UNREADABLE;
    written = await write(env.db, row, found);
  }
  if (written.error) throw new CalendarDatabaseError(written.error);
  // The store and the unchanged read answer false, the failed one null, when another claim has the row.
  if (!written.data) {
    run.lost += 1;
    return false;
  }
  switch (found.kind) {
    case "ok":
      run.read += 1;
      run.spans += found.spans.length;
      run.unsupported += found.stats.unsupported;
      run.zoneGuessed += found.stats.zoneGuessed;
      run.truncated += found.stats.truncated ? 1 : 0;
      break;
    case "notModified":
      run.notModified += 1;
      break;
    case "failed":
      run.failed[found.code] = (run.failed[found.code] ?? 0) + 1;
  }
  return true;
}

/** `readClaimed` for a run of several calendars: what goes wrong with one is counted and stops no other. */
async function readCounted(env: CalendarEnv, row: ClaimedCalendar, run: CalendarRun): Promise<void> {
  try {
    await readClaimed(env, row, run);
  } catch (error) {
    countError(run, error);
  }
}

/**
 * One run of the job: CALENDAR_PARALLEL workers, each claiming one calendar, reading it and claiming the next, until
 * none is due or the time for claims is over; then the heartbeat and one line for the log.
 */
export async function runCalendarJob(env: CalendarEnv): Promise<CalendarRun> {
  const run = emptyRun();
  const started = env.now();
  const worker = async (): Promise<void> => {
    try {
      while (env.now() - started < CALENDAR_CLAIM_BUDGET_MS) {
        const [row] = await claimCalendars(env.db, 1, CALENDAR_JOB_MIN_AGE_SECONDS);
        if (row === undefined) return;
        await readCounted(env, row, run);
      }
    } catch (error) {
      countError(run, error);
    }
  };
  await Promise.all(Array.from({ length: CALENDAR_PARALLEL }, worker));
  const { error } = await env.db.rpc("booking_heartbeat_beat", { job: CALENDAR_JOB, ok: run.ok });
  if (error) countError(run, new CalendarDatabaseError(error));
  console.warn(JSON.stringify({ evt: "booking_calendars_job", ...run }));
  return run;
}

/** Reads an account's calendars whose copy is old, all at once, after a visitor's answer has gone. Never throws. */
export async function refreshForVisitor(env: CalendarEnv, username: string): Promise<void> {
  const run = emptyRun();
  try {
    const rows = await claimCalendars(env.db, CALENDAR_VISITOR_MAX, CALENDAR_VISITOR_MIN_AGE_SECONDS, {
      handle: username,
    });
    await Promise.all(rows.map((row) => readCounted(env, row, run)));
  } catch (error) {
    countError(run, error);
  }
  logErrors(run);
}

/**
 * The owner's "Neu lesen", and the first read of a calendar just added: at once, whether bookings are on or not. "read"
 * says that it was tried: what came of it is the calendar's own state (`my_booking_calendars`). "tooSoon": its last
 * attempt is less than a minute old, or somebody is reading it now. "notFound": the account has no such calendar.
 * "forbidden": the account is suspended, so nothing of it is read. Throws CalendarDatabaseError.
 */
export async function readOneForOwner(
  env: CalendarEnv,
  account: string,
  connection: string,
): Promise<"read" | "tooSoon" | "notFound" | "forbidden"> {
  const [row] = await claimCalendars(env.db, 1, BOOKING_LIMITS.calendarManualReadSeconds, {
    connection,
    account,
  });
  if (row !== undefined) {
    const run = emptyRun();
    const written = await readClaimed(env, row, run);
    logErrors(run);
    if (written) return "read";
  }
  const active = await env.db.rpc("is_active", { account });
  if (active.error) throw new CalendarDatabaseError(active.error);
  if (!active.data) return "forbidden";
  const { data, error } = await env.db
    .from("connections")
    .select("id")
    .eq("id", connection)
    .eq("profile_id", account)
    .maybeSingle();
  if (error) throw new CalendarDatabaseError(error);
  return data === null ? "notFound" : "tooSoon";
}

/** When this process last scheduled a read for an account, the longest ago first. */
const asked = new Map<string, number>();

/** Forgets who was asked for (tests). */
export function resetCalendarRefreshes(): void {
  asked.clear();
}

/**
 * After a visitor's slot read: when the rows say that a calendar's copy is old (`calendarsDue`), its account's calendars
 * are read once the answer has gone (`after()`). At most once a minute per account and process; where several processes
 * ask, the claim lets one of them read. Never throws and never waits.
 */
export function scheduleCalendarRefresh(username: string, rows: AvailabilityRows): void {
  if (rows.calendarsDue !== true) return;
  const key = username.toLowerCase();
  const now = Date.now();
  if (now - (asked.get(key) ?? -Infinity) < ASK_EVERY_MS) return;
  try {
    after(async () => {
      try {
        await refreshForVisitor(calendarEnv(), key);
      } catch (error) {
        console.error(`bookings: calendar read failed ${errorName(error)}`);
      }
    });
  } catch {
    // Outside a request there is nothing to run after: the job reads the calendar.
    return;
  }
  asked.delete(key);
  asked.set(key, now);
  for (const oldest of asked.keys()) {
    if (asked.size <= ASK_ACCOUNTS) break;
    asked.delete(oldest);
  }
}
