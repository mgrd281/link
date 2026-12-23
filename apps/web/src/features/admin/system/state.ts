import type { PaymentsMode } from "@/lib/flags";

/**
 * The owner's System card (programme H3.3), the part without React and without a clock: what the route answers
 * (`readSystem`) and what it means (`judge`: red, amber, green or grey). Every age is `at` minus the time, the
 * database's clock on both sides, never the reader's device.
 */

/** What only this server knows, as yes, no or a word (features/admin/system/server.ts). */
export interface SystemSite {
  serverKey: boolean;
  email: "sending" | "test" | "off" | "broken";
  bookingEmail: boolean;
  payments: PaymentsMode;
  statistics: boolean;
  bookings: boolean;
  reminders: boolean;
  publishing: boolean;
  tourDates: boolean;
  errorReports: boolean;
}

export interface MailCounts {
  /** Taken by the provider; `delivered` and `undeliverable` are what became of some of them. */
  sent: number;
  delivered: number;
  undeliverable: number;
  failed: number;
  expired: number;
  unknown: number;
}
export interface Heartbeat {
  job: string;
  lastRunAt: string | null;
  lastOkAt: string | null;
}
export interface CronJob {
  job: string;
  schedule: string;
  active: boolean;
  lastRunAt: string | null;
  lastOkAt: string | null;
  lastStatus: "succeeded" | "failed" | null;
}

const HAS = ["reports", "statistics", "publishing", "tourDates", "bookings", "calendars", "clientErrors"] as const;

/** `admin_system_state()`. A part is null while its tables are missing, or when it cannot be read. */
export interface SystemDatabase {
  at: string;
  has: Record<(typeof HAS)[number], boolean>;
  heartbeats: Heartbeat[] | null;
  outbox: { queued: number; due: number; oldestDueAt: string | null; retrying: number; maxAttempts: number; day: MailCounts; week: MailCounts } | null;
  /** `brokenLately`: those of `broken` that were read well within the last two days. */
  calendars: { connected: number; stale: number; broken: number; brokenLately: number } | null;
  /** Sums of hits: Berlin's yesterday and today; the last seven Berlin days. */
  clientErrors: { sinceYesterday: number; week: number } | null;
  cron: CronJob[] | null;
}
export interface SystemAnswer {
  /** "missing": the database does not have the card's migration yet. */
  database: SystemDatabase | "missing";
  site: SystemSite;
}

export const LEVELS = ["ok", "look", "act", "idle", "unknown"] as const;
/** ok green · look amber · act red · idle grey (not in use here) · unknown (cannot be read, never a claim). */
export type Level = (typeof LEVELS)[number];

export const SETUP_IDS = ["reports", "email", "bookingEmail", "payments", "statistics", "bookings", "reminders", "publishing", "tourDates", "errorReports"] as const;
export type SetupId = (typeof SETUP_IDS)[number];

export const STATE_IDS = ["on", "off", "test", "live", "sending", "broken", "missing", "noKey", "set", "unset", "unknown"] as const;
export type StateId = (typeof STATE_IDS)[number];

/** Every line the card can say, in the order it says them. */
export const PROBLEM_IDS = [
  "schedulerDown",
  "bookingsJobNever",
  "bookingsJobFailing",
  "bookingsJobNeverOk",
  "bookingsJobStale",
  "cronTick",
  "calendarsJobNever",
  "calendarsJobStale",
  "bookingEmailOff",
  "emailBroken",
  "emailOff",
  "emailTest",
  "mailsRetrying",
  "mailsWaiting",
  "mailsFailed",
  "parityMismatch",
  "parityNever",
  "parityLate",
  "databaseOld",
  "calendarsStale",
  "reportsNoDatabase",
  "reportsNoKey",
  "switchNoDatabase",
  "cronLate",
  "clientErrors",
] as const;
export type ProblemId = (typeof PROBLEM_IDS)[number];

export interface Problem {
  id: ProblemId;
  level: "look" | "act";
  count?: number;
  /** The time the line names; absent where there is none ("Noch keiner"). */
  when?: string;
  /** Names of cron jobs; the card says them in the reader's language. */
  jobs?: string[];
  stale?: number;
  connected?: number;
  what?: SetupId;
}

export interface Judged {
  level: "ok" | "look" | "act";
  /** `act` first, then `look`, each in the order of PROBLEM_IDS. */
  problems: Problem[];
  tiles: { job: Level; mails: Level; cron: Level; errors: Level };
  setup: Record<SetupId, { level: Level; state: StateId }>;
  cron: (CronJob & { level: Level })[];
  /**
   * Scheduled tasks that are fine, of those that are judged. A daily task before its first run and a schedule nobody
   * knows count in neither; one that should have run long ago counts as not fine.
   */
  cronFine: number;
  cronAll: number;
}

export const LIMITS = {
  /** `booking_job_fresh('bookings', 15)`, REMINDERS_HEARTBEAT_MINUTES (the test holds them equal). */
  bookingsJobMinutes: 15,
  /** `calendar_stale_minutes`: from here creators' free times may be wrong. */
  calendarsLookMinutes: 30,
  /** Three missed runs of the job that runs every 15 minutes. */
  calendarsActMinutes: 45,
  /** It runs once in 24 hours. */
  parityHours: 48,
  /** Three runs of the job that runs every 5 minutes. */
  queueLookMinutes: 15,
  queueActMinutes: 60,
  /** The provider refused twice: about 6 minutes. */
  retryLookAttempts: 2,
  /** About 25 minutes (waits of 1, 5, 15, 60, 60 minutes, then it gives up). */
  retryActAttempts: 4,
  lostActCount: 5,
  lostActShare: 0.2,
  bouncedLookCount: 3,
  bouncedLookShare: 0.1,
  staleCalendars: 3,
  staleCalendarsShare: 0.5,
  clientErrors: 10,
  cronSlackMinutes: 10,
  cronDailyMinutes: 26 * 60,
} as const;

// ── Reading ─────────────────────────────────────────────────────────────────────────────────

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : null);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isFlag = (value: unknown): value is boolean => typeof value === "boolean";
const isTime = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const isTimeOrNull = (value: unknown): value is string | null => value === null || isTime(value);
const isOneOf = <T extends string>(known: readonly T[], value: unknown): value is T => known.some((entry) => entry === value);

/** Every entry of a list, or null when one of them does not read: half a list would hide what is missing. */
function readAll<T>(value: unknown, read: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const all = value.map(read);
  return all.every((entry): entry is T & {} => entry !== null) ? all : null;
}

/** The named fields of `value` when `is` holds for each of them, else null; what else it carries is dropped. */
function readFields<K extends string, V>(value: unknown, keys: readonly K[], is: (field: unknown) => field is V): Record<K, V> | null {
  const from = fields(value);
  if (from === null) return null;
  const read = {} as Record<K, V>;
  for (const key of keys) {
    const field = from[key];
    if (!is(field)) return null;
    read[key] = field;
  }
  return read;
}

function readHeartbeat(value: unknown): Heartbeat | null {
  const { job, lastRunAt, lastOkAt } = fields(value) ?? {};
  return typeof job === "string" && isTimeOrNull(lastRunAt) && isTimeOrNull(lastOkAt) ? { job, lastRunAt, lastOkAt } : null;
}

const STATUSES = ["succeeded", "failed"] as const;
function readCronJob(value: unknown): CronJob | null {
  const { job, schedule, active, lastRunAt, lastOkAt, lastStatus } = fields(value) ?? {};
  if (typeof job !== "string" || typeof schedule !== "string" || !isFlag(active)) return null;
  if (!isTimeOrNull(lastRunAt) || !isTimeOrNull(lastOkAt) || !(lastStatus === null || isOneOf(STATUSES, lastStatus))) return null;
  return { job, schedule, active, lastRunAt, lastOkAt, lastStatus };
}

const readMails = (value: unknown): MailCounts | null => readFields(value, ["sent", "delivered", "undeliverable", "failed", "expired", "unknown"], isCount);

function readOutbox(value: unknown): SystemDatabase["outbox"] {
  const counts = readFields(value, ["queued", "due", "retrying", "maxAttempts"], isCount);
  const { oldestDueAt, day, week } = fields(value) ?? {};
  const days = readMails(day);
  const weeks = readMails(week);
  return counts !== null && isTimeOrNull(oldestDueAt) && days !== null && weeks !== null ? { ...counts, oldestDueAt, day: days, week: weeks } : null;
}

function readDatabase(value: unknown): SystemDatabase | null {
  const from = fields(value);
  const has = readFields(from?.has, HAS, isFlag);
  if (from === null || has === null || !isTime(from.at)) return null;
  return {
    at: from.at,
    has,
    heartbeats: readAll(from.heartbeats, readHeartbeat),
    outbox: readOutbox(from.outbox),
    calendars: readFields(from.calendars, ["connected", "stale", "broken", "brokenLately"], isCount),
    clientErrors: readFields(from.clientErrors, ["sinceYesterday", "week"], isCount),
    cron: readAll(from.cron, readCronJob),
  };
}

const EMAILS = ["sending", "test", "off", "broken"] as const;
const PAYMENTS = ["off", "test", "live"] as const;
function readSite(value: unknown): SystemSite | null {
  const flags = readFields(value, ["serverKey", "bookingEmail", "statistics", "bookings", "reminders", "publishing", "tourDates", "errorReports"], isFlag);
  const { email, payments } = fields(value) ?? {};
  return flags !== null && isOneOf(EMAILS, email) && isOneOf(PAYMENTS, payments) ? { ...flags, email, payments } : null;
}

/**
 * The answer of GET /api/admin/system. A part of a wrong shape becomes null ("Unbekannt"); without `at`, `has` or
 * `site` there is no answer at all ("could not be loaded").
 */
export function readSystem(json: unknown): SystemAnswer | null {
  const from = fields(json);
  const site = readSite(from?.site);
  if (from === null || site === null) return null;
  const database = from.database === "missing" ? "missing" : readDatabase(from.database);
  return database === null ? null : { database, site };
}

// ── Judging ─────────────────────────────────────────────────────────────────────────────────

const DAY = 1440;

/** How often a cron schedule runs, in minutes: the four forms our migrations use. Anything else is null, never judged. */
export function everyMinutes(schedule: string): number | null {
  if (schedule === "* * * * *") return 1;
  const step = /^\*\/([1-9]\d?) \* \* \* \*$/.exec(schedule)?.[1];
  if (step !== undefined) return Number(step);
  if (/^\d{1,2} \* \* \* \*$/.test(schedule)) return 60;
  return /^\d{1,2} \d{1,2} \* \* \*$/.test(schedule) ? DAY : null;
}

const RANK: Record<Level, number> = { act: 4, look: 3, unknown: 2, ok: 1, idle: 0 };
const worst = (levels: readonly Level[]): Level => levels.reduce((worse, level) => (RANK[level] > RANK[worse] ? level : worse), "idle");

/** One rule's result: its colour and, where there is something to say, its line. */
interface Check {
  level: Level;
  line?: Problem;
}
const quiet = (level: Level): Check => ({ level });
const says = (level: "look" | "act", id: ProblemId, more: Omit<Problem, "id" | "level"> = {}): Check => ({ level, line: { id, level, ...more } });
/** `{ when }`, or nothing where there is no time to name. */
const at = (when: string | null) => (when === null ? {} : { when });

/** The booking e-mails' job: 15 minutes, as the reminders' promise on the site. Never amber or red while bookings are off. */
function checkJob(db: SystemDatabase, on: boolean, age: Age): Check {
  if (on && db.heartbeats === null) return quiet("unknown");
  const beat = db.heartbeats?.find((entry) => entry.job === "bookings");
  if (age(beat?.lastOkAt) < LIMITS.bookingsJobMinutes) return quiet("ok");
  if (!on) return quiet("idle");
  if (beat === undefined) return says("act", "bookingsJobNever");
  if (age(beat.lastRunAt) >= LIMITS.bookingsJobMinutes) return says("act", "bookingsJobStale", at(beat.lastOkAt));
  return beat.lastOkAt === null ? says("act", "bookingsJobNeverOk") : says("act", "bookingsJobFailing", at(beat.lastOkAt));
}

/** The daily comparison of the time zones' rules, server against database. */
function checkParity(db: SystemDatabase, on: boolean, jobFresh: boolean, age: Age): Check {
  const beat = db.heartbeats?.find((entry) => entry.job === "bookings-parity");
  if (beat === undefined || beat.lastRunAt === null) return on && jobFresh ? says("look", "parityNever") : quiet("idle");
  // Only the real job compares, not its rehearsal: with bookings off an old answer would never change again.
  if (!on && age(beat.lastRunAt) > LIMITS.parityHours * 60) return quiet("idle");
  if (beat.lastOkAt === null || Date.parse(beat.lastOkAt) < Date.parse(beat.lastRunAt)) return says(on ? "act" : "look", "parityMismatch");
  return on && jobFresh && age(beat.lastOkAt) > LIMITS.parityHours * 60 ? says("look", "parityLate", at(beat.lastOkAt)) : quiet("ok");
}

/** The job that reads the creators' calendars, then the calendars themselves when many went stale or broke at once. */
function checkCalendars(db: SystemDatabase, on: boolean, age: Age): Check {
  if (!on || db.heartbeats === null || db.calendars === null || db.calendars.connected === 0) return quiet("idle");
  const { connected, brokenLately } = db.calendars;
  const stale = db.calendars.stale + brokenLately;
  const lastOkAt = db.heartbeats.find((entry) => entry.job === "booking-calendars")?.lastOkAt ?? null;
  if (lastOkAt === null) return says("act", "calendarsJobNever");
  const minutes = age(lastOkAt);
  if (minutes >= LIMITS.calendarsLookMinutes) return says(minutes >= LIMITS.calendarsActMinutes ? "act" : "look", "calendarsJobStale", at(lastOkAt));
  // One creator's old address is not our fault; half of all at once is.
  return stale >= LIMITS.staleCalendars && stale / connected >= LIMITS.staleCalendarsShare ? says("look", "calendarsStale", { stale, connected }) : quiet("ok");
}

type Outbox = NonNullable<SystemDatabase["outbox"]>;

/** A provider that refuses moves each e-mail into the future, so the queue looks calm: its attempts tell. */
function checkRetrying({ retrying, maxAttempts }: Outbox): Check {
  if (retrying === 0 || maxAttempts < LIMITS.retryLookAttempts) return quiet("ok");
  return says(maxAttempts >= LIMITS.retryActAttempts ? "act" : "look", "mailsRetrying", { count: retrying });
}

function checkBacklog({ due, oldestDueAt }: Outbox, age: Age): Check {
  const minutes = oldestDueAt === null ? 0 : age(oldestDueAt);
  if (minutes < LIMITS.queueLookMinutes) return quiet("ok");
  return says(minutes >= LIMITS.queueActMinutes ? "act" : "look", "mailsWaiting", { count: due, ...at(oldestDueAt) });
}

/** One e-mail we lost is worth a look; a single bounce is not (an address with a typo). */
function checkLost({ day }: Outbox): Check {
  const ours = day.failed + day.expired + day.unknown;
  const lost = ours + day.undeliverable;
  const tried = ours + day.sent;
  if (lost >= LIMITS.lostActCount && lost / tried >= LIMITS.lostActShare) return says("act", "mailsFailed", { count: lost });
  const bounced = day.undeliverable >= LIMITS.bouncedLookCount && day.undeliverable / tried >= LIMITS.bouncedLookShare;
  return ours > 0 || bounced ? says("look", "mailsFailed", { count: lost }) : quiet("ok");
}

/** One scheduled task: late, switched off, failed, or never run though it runs every hour or more often. */
function taskLevel(job: CronJob, age: Age): Level {
  const every = everyMinutes(job.schedule);
  if (every === null) return "idle";
  if (!job.active || job.lastStatus === "failed") return "look";
  if (job.lastRunAt === null) return every <= 60 ? "look" : "idle";
  return age(job.lastRunAt) >= (every < DAY ? 2 * every + LIMITS.cronSlackMinutes : LIMITS.cronDailyMinutes) ? "look" : "ok";
}

interface Tasks {
  jobs: Judged["cron"];
  level: Level;
  lines: Problem[];
}

function checkTasks(cron: readonly CronJob[] | null, on: boolean, age: Age): Tasks {
  if (cron === null) return { jobs: [], level: "unknown", lines: [] };
  const isTick = (job: CronJob) => job.job === "linkyo-booking-tick";
  const jobs = cron.map((job) => {
    const level = taskLevel(job, age);
    return { ...job, level: level === "look" && on && isTick(job) ? ("act" as const) : level };
  });
  const frequent = jobs.filter((job) => (everyMinutes(job.schedule) ?? DAY) <= 60);
  if (frequent.length > 0 && jobs.every((job) => job.lastRunAt === null)) {
    const level = on ? "act" : "look";
    return { jobs, level, lines: [{ id: "schedulerDown", level }] };
  }
  const late = jobs.filter((job) => job.level === "look").map((job) => job.job);
  const lines: Problem[] = [];
  if (jobs.some((job) => job.level === "act")) lines.push({ id: "cronTick", level: "act" });
  if (late.length > 0) lines.push({ id: "cronLate", level: "look", count: late.length, jobs: late });
  return { jobs, level: worst(jobs.map((job) => job.level)), lines };
}

type Setup = Check & { state: StateId };

/** Linkyo's own e-mail: a test folder or none is fine until something needs it. */
function checkEmail(site: SystemSite, on: boolean, reports: boolean): Setup {
  if (site.email === "sending") return { level: "ok", state: "sending" };
  if (site.email === "broken") return { ...says("act", "emailBroken"), state: "broken" };
  const needed = on || site.payments === "live" ? "act" : reports || site.payments === "test" ? "look" : null;
  return { ...(needed === null ? quiet("idle") : says(needed, site.email === "off" ? "emailOff" : "emailTest")), state: site.email };
}

/** The form at /melden: its tables, and the key the server writes with. */
function checkReports(db: SystemDatabase | null, site: SystemSite): Setup {
  if (db === null) return { level: "unknown", state: "unknown" };
  if (!db.has.reports) return { ...says("look", "reportsNoDatabase"), state: "missing" };
  return site.serverKey ? { level: "ok", state: "on" } : { ...says("look", "reportsNoKey"), state: "noKey" };
}

/** A switch of the environment and the tables it needs. */
function checkSwitch(what: SetupId, on: boolean, tables: boolean | undefined): Setup {
  if (!on) return { level: "idle", state: "off" };
  if (tables === undefined) return { level: "unknown", state: "on" };
  return tables ? { level: "ok", state: "on" } : { ...says("look", "switchNoDatabase", { what }), state: "missing" };
}

function checkErrors(db: SystemDatabase | null, site: SystemSite): Check {
  if (!site.errorReports) return quiet("idle");
  const count = db?.has.clientErrors ? db.clientErrors?.sinceYesterday : undefined;
  if (count === undefined) return quiet("unknown");
  return count >= LIMITS.clientErrors ? says("look", "clientErrors", { count }) : quiet("ok");
}

/** Minutes from a time to `at`; no time at all is older than every limit. */
type Age = (time: string | null | undefined) => number;

/** Everything of the card that stands on the bookings' tables. While bookings are off nothing of it is amber or red, but for the time zones. */
function checkBookings(db: SystemDatabase, on: boolean, site: SystemSite, age: Age): { job: Level; mails: Level; sender: Check; lines: Check[] } {
  const job = checkJob(db, on, age);
  const parity = checkParity(db, on, job.level === "ok", age);
  const sender: Check = on && !site.bookingEmail ? says("act", "bookingEmailOff") : quiet(site.bookingEmail ? "ok" : "idle");
  if (!on) return { job: job.level, mails: "idle", sender, lines: [parity] };
  const retrying = db.outbox === null ? quiet("unknown") : checkRetrying(db.outbox);
  const backlog = db.outbox === null ? quiet("unknown") : checkBacklog(db.outbox, age);
  const lost = db.outbox === null ? quiet("unknown") : checkLost(db.outbox);
  // The job that stands still is the cause of a full queue and a missing comparison: one line for it, not four.
  const causes = job.level === "act" ? [] : [retrying, backlog, parity];
  return {
    job: job.level,
    mails: worst([retrying, backlog, lost, sender].map((check) => check.level)),
    sender,
    lines: [job, checkCalendars(db, on, age), sender, lost, ...causes],
  };
}

export function judge({ database, site }: SystemAnswer): Judged {
  const db = database === "missing" ? null : database;
  const now = db === null ? 0 : Date.parse(db.at);
  const age: Age = (time) => (time === null || time === undefined ? Number.POSITIVE_INFINITY : (now - Date.parse(time)) / 60_000);
  const on = site.bookings && db?.has.bookings === true;

  const bookings = db === null ? null : checkBookings(db, on, site, age);
  const tasks = db === null ? checkTasks(null, on, age) : checkTasks(db.cron, on, age);
  const errors = checkErrors(db, site);
  const setup: Record<SetupId, Setup> = {
    reports: checkReports(db, site),
    email: checkEmail(site, on, db?.has.reports === true && site.serverKey),
    bookingEmail: { level: bookings?.sender.level ?? (site.bookingEmail ? "ok" : site.bookings ? "unknown" : "idle"), state: site.bookingEmail ? "set" : "unset" },
    payments: { level: site.payments === "off" ? "idle" : "ok", state: site.payments },
    statistics: checkSwitch("statistics", site.statistics, db?.has.statistics),
    bookings: checkSwitch("bookings", site.bookings, db?.has.bookings),
    reminders: { level: site.reminders && on ? "ok" : site.reminders && site.bookings && db === null ? "unknown" : "idle", state: site.reminders ? "on" : "off" },
    publishing: checkSwitch("publishing", site.publishing, db?.has.publishing),
    tourDates: checkSwitch("tourDates", site.tourDates, db?.has.tourDates),
    errorReports: checkSwitch("errorReports", site.errorReports, db?.has.clientErrors),
  };

  const lines = [...(bookings?.lines ?? [says("look", "databaseOld")]), ...Object.values(setup), errors].flatMap((check) => check.line ?? []).concat(tasks.lines);
  const inOrder = (level: "act" | "look") => PROBLEM_IDS.flatMap((id) => lines.filter((line) => line.level === level && line.id === id));
  const problems = [...inOrder("act"), ...inOrder("look")];
  const judged = tasks.jobs.filter((job) => job.level !== "idle");

  return {
    level: problems[0]?.level ?? "ok",
    problems,
    tiles: { job: bookings?.job ?? "unknown", mails: bookings?.mails ?? "unknown", cron: tasks.level, errors: errors.level },
    setup: Object.fromEntries(SETUP_IDS.map((id) => [id, { level: setup[id].level, state: setup[id].state }])) as Judged["setup"],
    cron: tasks.jobs,
    cronFine: judged.filter((job) => job.level === "ok").length,
    cronAll: judged.length,
  };
}
