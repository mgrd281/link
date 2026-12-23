import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { REMINDERS_HEARTBEAT_MINUTES } from "@/features/bookings/server/reminders";

import { everyMinutes, judge, judgeBookingJobs, LIMITS, readSystem, type CronJob, type SystemAnswer, type SystemDatabase, type SystemSite } from "./state";

/**
 * The owner's System card (H3.3, contract 4.3 and 4.4): what is red, amber, green and grey, one change per case from a
 * base in which all is well. Every age is measured against `at`, the database's clock.
 */

const AT = "2026-12-24T12:00:00.000Z";
const ago = (minutes: number, seconds = 0) => new Date(Date.parse(AT) - minutes * 60_000 - seconds * 1000).toISOString();

const task = (job: string, schedule: string, minutes: number | null, change: Partial<CronJob> = {}): CronJob => ({
  job,
  schedule,
  active: true,
  lastRunAt: minutes === null ? null : ago(minutes),
  lastOkAt: minutes === null ? null : ago(minutes),
  lastStatus: minutes === null ? null : "succeeded",
  ...change,
});

const SITE: SystemSite = {
  serverKey: true,
  email: "sending",
  bookingEmail: true,
  payments: "live",
  statistics: true,
  bookings: true,
  reminders: true,
  publishing: true,
  tourDates: true,
  errorReports: true,
};
const NONE = { sent: 0, delivered: 0, undeliverable: 0, failed: 0, expired: 0, unknown: 0 };
const OUTBOX: NonNullable<SystemDatabase["outbox"]> = {
  queued: 3,
  due: 0,
  oldestDueAt: null,
  retrying: 0,
  maxAttempts: 0,
  day: { ...NONE, sent: 12, delivered: 11 },
  week: { ...NONE, sent: 74, delivered: 72 },
};
const DATABASE: SystemDatabase = {
  at: AT,
  has: { reports: true, statistics: true, publishing: true, tourDates: true, bookings: true, calendars: true, clientErrors: true },
  heartbeats: [
    { job: "booking-calendars", lastRunAt: ago(9), lastOkAt: ago(9) },
    { job: "bookings", lastRunAt: ago(2), lastOkAt: ago(2) },
    { job: "bookings-parity", lastRunAt: ago(400), lastOkAt: ago(400) },
  ],
  outbox: OUTBOX,
  calendars: { connected: 6, stale: 1, broken: 1, brokenLately: 0 },
  clientErrors: { sinceYesterday: 3, week: 9 },
  cron: [
    task("linkyo-booking-tick", "* * * * *", 1),
    task("linkyo-ai-cleanup", "*/5 * * * *", 4),
    task("linkyo-booking-notify", "*/5 * * * *", 4),
    task("linkyo-purge-page-stats", "5 * * * *", 55),
    task("linkyo-purge-reports", "53 3 * * *", 487),
  ],
};

const well = (database: Partial<SystemDatabase> = {}, site: Partial<SystemSite> = {}): SystemAnswer => ({ database: { ...DATABASE, ...database }, site: { ...SITE, ...site } });
const beats = (job: string, run: string | null, ok: string | null) => [...(DATABASE.heartbeats ?? []).filter((beat) => beat.job !== job), { job, lastRunAt: run, lastOkAt: ok }];
const without = (job: string) => (DATABASE.heartbeats ?? []).filter((beat) => beat.job !== job);
const outbox = (change: Partial<typeof OUTBOX>) => ({ outbox: { ...OUTBOX, ...change } });
const has = (change: Partial<SystemDatabase["has"]>) => ({ has: { ...DATABASE.has, ...change } });
const lines = (answer: SystemAnswer) => judge(answer).problems.map((problem) => `${problem.level} ${problem.id}`);
const OFF = { bookings: false, reminders: false } as const;

describe("1. all is well", () => {
  it("is green, without a line", () => {
    const judged = judge(well());
    expect(judged.level).toBe("ok");
    expect(judged.problems).toEqual([]);
    expect(judged.tiles).toEqual({ job: "ok", mails: "ok", cron: "ok", errors: "ok" });
    expect(judged.cronFine).toBe(5);
    expect(judged.cronAll).toBe(5);
    for (const [id, part] of Object.entries(judged.setup)) expect(part.level, id).toBe("ok");
    expect(judged.setup.payments).toEqual({ level: "ok", state: "live" });
    expect(judged.setup.reports).toEqual({ level: "ok", state: "on" });
    expect(judged.setup.bookingEmail).toEqual({ level: "ok", state: "set" });
  });

  it("measures freshness as the site does", () => {
    expect(LIMITS.bookingsJobMinutes).toBe(REMINDERS_HEARTBEAT_MINUTES);
  });
});

describe("2. the bookings job", () => {
  it("is fresh for less than 15 minutes, then red", () => {
    expect(lines(well({ heartbeats: beats("bookings", ago(14, 59), ago(14, 59)) }))).toEqual([]);
    const judged = judge(well({ heartbeats: beats("bookings", ago(15), ago(15)) }));
    expect(judged.problems).toEqual([{ id: "bookingsJobStale", level: "act", when: ago(15) }]);
    expect(judged.level).toBe("act");
    expect(judged.tiles.job).toBe("act");
  });

  it("says what kind of not running it is", () => {
    expect(judge(well({ heartbeats: without("bookings") })).problems).toEqual([{ id: "bookingsJobNever", level: "act" }]);
    expect(judge(well({ heartbeats: beats("bookings", ago(2), ago(40)) })).problems).toEqual([{ id: "bookingsJobFailing", level: "act", when: ago(40) }]);
    expect(judge(well({ heartbeats: beats("bookings", ago(2), null) })).problems).toEqual([{ id: "bookingsJobNeverOk", level: "act" }]);
    // It failed once, long ago, and has not run since: there is no good run to name.
    expect(judge(well({ heartbeats: beats("bookings", ago(90), null) })).problems).toEqual([{ id: "bookingsJobStale", level: "act" }]);
  });

  it("is unknown when the heartbeats cannot be read", () => {
    const judged = judge(well({ heartbeats: null }));
    expect(judged.tiles.job).toBe("unknown");
    expect(judged.problems).toEqual([]);
  });
});

describe("3. bookings off", () => {
  it.each([
    ["no row", without("bookings")],
    ["a stale row", beats("bookings", ago(15), ago(15))],
    ["a failing row", beats("bookings", ago(2), ago(40))],
    ["a row that never ended well", beats("bookings", ago(2), null)],
  ])("leaves the job grey, never amber or red: %s", (_, heartbeats) => {
    const judged = judge(well({ heartbeats }, OFF));
    expect(judged.tiles.job).toBe("idle");
    expect(judged.problems).toEqual([]);
  });

  it("shows a rehearsed heartbeat green", () => {
    expect(judge(well({}, OFF)).tiles.job).toBe("ok");
  });

  it("judges neither the queue, the calendars nor the sender", () => {
    const judged = judge(
      well(
        {
          ...outbox({ due: 9, oldestDueAt: ago(600), retrying: 4, maxAttempts: 5, day: { ...NONE, failed: 30 } }),
          heartbeats: without("booking-calendars"),
          calendars: { connected: 9, stale: 9, broken: 0, brokenLately: 0 },
        },
        { ...OFF, bookingEmail: false },
      ),
    );
    expect(judged.problems).toEqual([]);
    expect(judged.tiles.mails).toBe("idle");
    expect(judged.setup.bookingEmail).toEqual({ level: "idle", state: "unset" });
    expect(judged.setup.bookings).toEqual({ level: "idle", state: "off" });
    expect(judged.setup.reminders).toEqual({ level: "idle", state: "off" });
  });
});

describe("4. a switch that is on without its tables", () => {
  it("says so for bookings, in one line", () => {
    const judged = judge(well({ ...has({ bookings: false, calendars: false }), heartbeats: null, outbox: null, calendars: null }));
    expect(judged.problems).toEqual([{ id: "switchNoDatabase", level: "look", what: "bookings" }]);
    expect(judged.setup.bookings).toEqual({ level: "look", state: "missing" });
    expect(judged.tiles.job).toBe("idle");
    expect(judged.tiles.mails).toBe("idle");
    expect(judged.setup.reminders).toEqual({ level: "idle", state: "on" });
  });

  it.each(["statistics", "publishing", "tourDates"] as const)("says so for %s, and nothing while it is off", (what) => {
    expect(judge(well(has({ [what]: false }))).problems).toEqual([{ id: "switchNoDatabase", level: "look", what }]);
    const off = judge(well(has({ [what]: false }), { [what]: false }));
    expect(off.problems).toEqual([]);
    expect(off.setup[what]).toEqual({ level: "idle", state: "off" });
  });
});

describe("5. the time zones", () => {
  const parity = (run: string, ok: string | null) => ({ heartbeats: beats("bookings-parity", run, ok) });

  it("are red when the last comparison failed, amber while bookings are off", () => {
    expect(lines(well(parity(ago(5), ago(5))))).toEqual([]);
    expect(lines(well(parity(ago(5), ago(1445))))).toEqual(["act parityMismatch"]);
    expect(lines(well(parity(ago(5), null)))).toEqual(["act parityMismatch"]);
    expect(lines(well(parity(ago(5), ago(1445)), OFF))).toEqual(["look parityMismatch"]);
  });

  it("are asked for once the job runs: never compared, or not for two days", () => {
    expect(judge(well({ heartbeats: without("bookings-parity") })).problems).toEqual([{ id: "parityNever", level: "look" }]);
    expect(lines(well(parity(ago(47 * 60 + 59), ago(47 * 60 + 59))))).toEqual([]);
    expect(judge(well(parity(ago(49 * 60), ago(49 * 60)))).problems).toEqual([{ id: "parityLate", level: "look", when: ago(49 * 60) }]);
    expect(lines(well({ heartbeats: without("bookings-parity") }, OFF))).toEqual([]);
    expect(lines(well(parity(ago(49 * 60), ago(49 * 60)), OFF))).toEqual([]);
    // Nobody compares again while bookings are off, so an old mismatch is no news; on again, it is red until compared.
    expect(lines(well(parity(ago(49 * 60), ago(72 * 60)), OFF))).toEqual([]);
    expect(lines(well(parity(ago(49 * 60), ago(72 * 60))))).toEqual(["act parityMismatch"]);
  });

  it("stay out while the job that compares them is down", () => {
    const stale = (rows: SystemDatabase["heartbeats"]) => [...(rows ?? []).filter((beat) => beat.job !== "bookings"), { job: "bookings", lastRunAt: ago(60), lastOkAt: ago(60) }];
    for (const heartbeats of [without("bookings-parity"), beats("bookings-parity", ago(49 * 60), ago(49 * 60)), beats("bookings-parity", ago(5), null)]) {
      expect(lines(well({ heartbeats: stale(heartbeats) }))).toEqual(["act bookingsJobStale"]);
    }
  });
});

describe("6. the calendars", () => {
  const read = (minutes: number, seconds = 0) => ({ heartbeats: beats("booking-calendars", ago(minutes, seconds), ago(minutes, seconds)) });

  it("are amber from 30 minutes and red from 45", () => {
    expect(lines(well(read(29, 59)))).toEqual([]);
    expect(judge(well(read(30))).problems).toEqual([{ id: "calendarsJobStale", level: "look", when: ago(30) }]);
    expect(lines(well(read(44, 59)))).toEqual(["look calendarsJobStale"]);
    expect(lines(well(read(45)))).toEqual(["act calendarsJobStale"]);
    expect(lines(well({ heartbeats: without("booking-calendars") }))).toEqual(["act calendarsJobNever"]);
    expect(lines(well({ heartbeats: beats("booking-calendars", ago(3), null) }))).toEqual(["act calendarsJobNever"]);
  });

  it("matter only once somebody connected one", () => {
    expect(lines(well({ heartbeats: without("booking-calendars"), calendars: { connected: 0, stale: 0, broken: 0, brokenLately: 0 } }))).toEqual([]);
    expect(lines(well({ heartbeats: without("booking-calendars"), calendars: null }))).toEqual([]);
  });

  it("are ours to look at only when many went stale at once", () => {
    expect(judge(well({ calendars: { connected: 6, stale: 3, broken: 0, brokenLately: 0 } })).problems).toEqual([{ id: "calendarsStale", level: "look", stale: 3, connected: 6 }]);
    expect(lines(well({ calendars: { connected: 3, stale: 2, broken: 0, brokenLately: 0 } }))).toEqual([]);
    expect(lines(well({ calendars: { connected: 7, stale: 3, broken: 4, brokenLately: 0 } }))).toEqual([]);
    // Those that broke within two days count too: every calendar refused at once is a fault, not eight old addresses.
    expect(judge(well({ calendars: { connected: 8, stale: 0, broken: 8, brokenLately: 8 } })).problems).toEqual([{ id: "calendarsStale", level: "look", stale: 8, connected: 8 }]);
    expect(lines(well({ calendars: { connected: 6, stale: 1, broken: 4, brokenLately: 2 } }))).toEqual(["look calendarsStale"]);
    expect(lines(well({ calendars: { connected: 6, stale: 0, broken: 6, brokenLately: 2 } }))).toEqual([]);
    // The job itself is late: that is the cause, one line.
    expect(lines(well({ ...read(31), calendars: { connected: 6, stale: 6, broken: 0, brokenLately: 0 } }))).toEqual(["look calendarsJobStale"]);
  });
});

describe("7. the queue", () => {
  it("is amber from 15 minutes and red from 60", () => {
    const due = (oldestDueAt: string | null) => well(outbox({ due: 4, oldestDueAt }));
    expect(lines(due(null))).toEqual([]);
    expect(lines(due(ago(14, 59)))).toEqual([]);
    expect(judge(due(ago(15))).problems).toEqual([{ id: "mailsWaiting", level: "look", count: 4, when: ago(15) }]);
    expect(lines(due(ago(59, 59)))).toEqual(["look mailsWaiting"]);
    expect(lines(due(ago(60)))).toEqual(["act mailsWaiting"]);
    expect(judge(due(ago(60))).tiles.mails).toBe("act");
  });

  it("is only the job's line while the job is down, but its tile is not green", () => {
    const judged = judge(well({ ...outbox({ due: 4, oldestDueAt: ago(90), retrying: 2, maxAttempts: 4 }), heartbeats: beats("bookings", ago(90), ago(90)) }));
    expect(judged.problems.map((problem) => problem.id)).toEqual(["bookingsJobStale"]);
    expect(judged.tiles.mails).toBe("act");
  });

  it("is unknown when it cannot be read", () => {
    expect(judge(well({ outbox: null })).tiles.mails).toBe("unknown");
  });
});

describe("8. a provider that refuses", () => {
  it("counts by attempts, though nothing is due", () => {
    const tries = (maxAttempts: number) => well(outbox({ due: 0, oldestDueAt: null, retrying: 5, maxAttempts }));
    expect(lines(tries(1))).toEqual([]);
    expect(judge(tries(2)).problems).toEqual([{ id: "mailsRetrying", level: "look", count: 5 }]);
    expect(lines(tries(3))).toEqual(["look mailsRetrying"]);
    expect(lines(tries(4))).toEqual(["act mailsRetrying"]);
    expect(judge(tries(4)).tiles.mails).toBe("act");
  });
});

describe("9. e-mails that did not arrive", () => {
  const day = (change: Partial<typeof NONE>) => well(outbox({ day: { ...NONE, ...change } }));
  it("look at one of ours, at a wave of bounces, and act on a fifth", () => {
    expect(judge(day({ sent: 100, failed: 1 })).problems).toEqual([{ id: "mailsFailed", level: "look", count: 1 }]);
    expect(lines(day({ sent: 100, undeliverable: 1 }))).toEqual([]);
    expect(lines(day({ sent: 30, undeliverable: 3 }))).toEqual(["look mailsFailed"]);
    expect(lines(day({ sent: 31, undeliverable: 3 }))).toEqual([]);
    expect(lines(day({ sent: 20, failed: 3, expired: 1, unknown: 1 }))).toEqual(["act mailsFailed"]);
    expect(lines(day({ sent: 21, failed: 3, expired: 1, unknown: 1 }))).toEqual(["look mailsFailed"]);
    expect(judge(day({ sent: 20, undeliverable: 3, failed: 2 })).problems).toEqual([{ id: "mailsFailed", level: "act", count: 5 }]);
  });
});

describe("10. sending e-mail", () => {
  const nobody = { ...OFF, payments: "off" } as const;
  const noReports = has({ reports: false });
  it.each<[string, Partial<SystemDatabase>, Partial<SystemSite>, { off: string[]; test: string[]; level: string }]>([
    ["nothing needs it", noReports, nobody, { off: ["look reportsNoDatabase"], test: ["look reportsNoDatabase"], level: "idle" }],
    ["the report form", {}, nobody, { off: ["look emailOff"], test: ["look emailTest"], level: "look" }],
    ["payments in test mode", noReports, { ...nobody, payments: "test" }, { off: ["look emailOff", "look reportsNoDatabase"], test: ["look emailTest", "look reportsNoDatabase"], level: "look" }],
    ["live payments", noReports, { ...nobody, payments: "live" }, { off: ["act emailOff", "look reportsNoDatabase"], test: ["act emailTest", "look reportsNoDatabase"], level: "act" }],
    ["bookings", noReports, { bookings: true, payments: "off" }, { off: ["act emailOff", "look reportsNoDatabase"], test: ["act emailTest", "look reportsNoDatabase"], level: "act" }],
  ])("is needed by: %s", (_, database, site, expected) => {
    for (const email of ["off", "test"] as const) {
      const judged = judge(well(database, { ...site, email }));
      expect(judged.problems.map((problem) => `${problem.level} ${problem.id}`), email).toEqual(expected[email]);
      expect(judged.setup.email, email).toEqual({ level: expected.level, state: email });
    }
    const fine = judge(well(database, { ...site, email: "sending" }));
    expect(fine.setup.email).toEqual({ level: "ok", state: "sending" });
    const broken = judge(well(database, { ...site, email: "broken" }));
    expect(broken.problems[0]).toEqual({ id: "emailBroken", level: "act" });
    expect(broken.setup.email).toEqual({ level: "act", state: "broken" });
  });

  it("needs a sender for the booking e-mails", () => {
    const judged = judge(well({}, { bookingEmail: false }));
    expect(judged.problems).toEqual([{ id: "bookingEmailOff", level: "act" }]);
    expect(judged.setup.bookingEmail).toEqual({ level: "act", state: "unset" });
    expect(judged.tiles.mails).toBe("act");
  });
});

describe("11. the report form", () => {
  it("needs its tables, then the server's key", () => {
    expect(judge(well(has({ reports: false }))).setup.reports).toEqual({ level: "look", state: "missing" });
    expect(lines(well(has({ reports: false })))).toEqual(["look reportsNoDatabase"]);
    expect(judge(well({}, { serverKey: false })).setup.reports).toEqual({ level: "look", state: "noKey" });
    expect(lines(well({}, { serverKey: false }))).toEqual(["look reportsNoKey"]);
    expect(lines(well(has({ reports: false }), { serverKey: false }))).toEqual(["look reportsNoDatabase"]);
  });
});

describe("12. the scheduled tasks", () => {
  const others = (DATABASE.cron ?? []).slice(1);
  const tick = task("linkyo-booking-tick", "* * * * *", 1);
  const cron = (...extra: CronJob[]) => ({ cron: [tick, ...others, ...extra] });

  it.each([
    ["* * * * *", 12],
    ["*/5 * * * *", 20],
    ["*/15 * * * *", 40],
    ["41 * * * *", 130],
    ["7 4 * * *", 26 * 60],
  ])("%s is late after %i minutes", (schedule, limit) => {
    expect(lines(well(cron(task("linkyo-x", schedule, limit - 1))))).toEqual([]);
    expect(judge(well(cron(task("linkyo-x", schedule, limit)))).problems).toEqual([{ id: "cronLate", level: "look", count: 1, jobs: ["linkyo-x"] }]);
  });

  it("is bad when switched off, failed or never run though it should have", () => {
    for (const bad of [
      task("linkyo-x", "7 4 * * *", 20, { active: false }),
      task("linkyo-x", "7 4 * * *", 20, { lastStatus: "failed" }),
      task("linkyo-x", "*/5 * * * *", null),
      task("linkyo-x", "5 * * * *", null),
    ]) {
      const judged = judge(well(cron(bad)));
      expect(judged.problems).toEqual([{ id: "cronLate", level: "look", count: 1, jobs: ["linkyo-x"] }]);
      expect(judged.tiles.cron).toBe("look");
      expect([judged.cronFine, judged.cronAll]).toEqual([5, 6]);
    }
  });

  it("leaves out a daily task before its first run and a schedule it does not know", () => {
    for (const quiet of [task("linkyo-x", "7 4 * * *", null), task("linkyo-x", "0 3 * * 1", 90_000, { lastStatus: "failed" })]) {
      const judged = judge(well(cron(quiet)));
      expect(judged.problems).toEqual([]);
      expect(judged.cron.at(-1)?.level).toBe("idle");
      expect([judged.cronFine, judged.cronAll]).toEqual([5, 5]);
    }
  });

  it("names two bad tasks in one line", () => {
    const judged = judge(well(cron(task("linkyo-x", "*/5 * * * *", 60), task("linkyo-y", "7 4 * * *", 20, { active: false }))));
    expect(judged.problems).toEqual([{ id: "cronLate", level: "look", count: 2, jobs: ["linkyo-x", "linkyo-y"] }]);
  });

  it("takes the bookings' own clock seriously while bookings are on", () => {
    const late = { cron: [task("linkyo-booking-tick", "* * * * *", 30), ...others] };
    const on = judge(well(late));
    expect(on.problems).toEqual([{ id: "cronTick", level: "act" }]);
    expect(on.tiles.cron).toBe("act");
    expect(on.cron[0]?.level).toBe("act");
    expect(judge(well(late, OFF)).problems).toEqual([{ id: "cronLate", level: "look", count: 1, jobs: ["linkyo-booking-tick"] }]);
  });

  it("says one thing when no task ever ran: the scheduler is down", () => {
    const never = { cron: [task("linkyo-booking-tick", "* * * * *", null), task("linkyo-ai-cleanup", "*/5 * * * *", null), task("linkyo-purge-reports", "53 3 * * *", null)] };
    const on = judge(well(never));
    expect(on.problems).toEqual([{ id: "schedulerDown", level: "act" }]);
    expect(on.tiles.cron).toBe("act");
    expect(judge(well(never, OFF)).problems).toEqual([{ id: "schedulerDown", level: "look" }]);
    // Only daily tasks, on their first day: nothing is due yet.
    const daily = judge(well({ cron: [task("linkyo-purge-reports", "53 3 * * *", null)] }));
    expect(daily.problems).toEqual([]);
    expect(daily.tiles.cron).toBe("idle");
  });

  it("does not know what it cannot read, and rests where there is none", () => {
    expect(judge(well({ cron: null })).tiles.cron).toBe("unknown");
    expect(judge(well({ cron: [] })).tiles.cron).toBe("idle");
    expect(lines(well({ cron: null }))).toEqual([]);
  });
});

describe("13. how often a schedule runs", () => {
  it("knows every schedule of the migrations", () => {
    const folder = path.resolve(import.meta.dirname, "../../../../../../supabase/migrations");
    const sql = readdirSync(folder).filter((file) => file.endsWith(".sql")).map((file) => readFileSync(path.join(folder, file), "utf8")).join("\n");
    const schedules = [...sql.matchAll(/^select cron\.schedule\('(linkyo-[\w-]+)',\s*'([^']+)'/gm)].map((match) => match[2] ?? "");
    expect(schedules.length).toBeGreaterThanOrEqual(15);
    for (const schedule of schedules) expect(everyMinutes(schedule), schedule).not.toBeNull();
  });

  it("reads the four forms and nothing else", () => {
    expect(["* * * * *", "*/5 * * * *", "*/15 * * * *", "41 * * * *", "7 4 * * *"].map(everyMinutes)).toEqual([1, 5, 15, 60, 1440]);
    expect(["0 3 * * 1", "0 0 1 * *", "*/0 * * * *", "1,31 * * * *", "0 */6 * * *", "30 seconds", "", "x * * * *"].map(everyMinutes)).toEqual([null, null, null, null, null, null, null, null]);
  });
});

describe("14. browser errors", () => {
  const errors = (sinceYesterday: number, site: Partial<SystemSite> = {}) => judge(well({ clientErrors: { sinceYesterday, week: sinceYesterday } }, site));
  it("are worth a look from ten, never red", () => {
    expect(errors(9).problems).toEqual([]);
    expect(errors(9).tiles.errors).toBe("ok");
    expect(errors(10).problems).toEqual([{ id: "clientErrors", level: "look", count: 10 }]);
    expect(errors(10_000).level).toBe("look");
  });

  it("are grey while reports are off, whatever the number", () => {
    const off = errors(10_000, { errorReports: false });
    expect(off.tiles.errors).toBe("idle");
    expect(off.problems).toEqual([]);
    expect(off.setup.errorReports).toEqual({ level: "idle", state: "off" });
  });

  it("are unknown without their table, or when they cannot be read", () => {
    const missing = judge(well({ ...has({ clientErrors: false }), clientErrors: null }));
    expect(missing.problems).toEqual([{ id: "switchNoDatabase", level: "look", what: "errorReports" }]);
    expect(missing.tiles.errors).toBe("unknown");
    const unread = judge(well({ clientErrors: null }));
    expect(unread.tiles.errors).toBe("unknown");
    expect(unread.problems).toEqual([]);
  });
});

describe("15. a database without this card's migration", () => {
  it("says that one thing and shows what the server knows", () => {
    const judged = judge({ database: "missing", site: SITE });
    expect(judged.level).toBe("look");
    expect(judged.problems).toEqual([{ id: "databaseOld", level: "look" }]);
    expect(judged.tiles).toEqual({ job: "unknown", mails: "unknown", cron: "unknown", errors: "unknown" });
    expect(judged.cron).toEqual([]);
    expect(judged.setup).toEqual({
      reports: { level: "unknown", state: "unknown" },
      email: { level: "ok", state: "sending" },
      bookingEmail: { level: "ok", state: "set" },
      payments: { level: "ok", state: "live" },
      statistics: { level: "unknown", state: "on" },
      bookings: { level: "unknown", state: "on" },
      reminders: { level: "unknown", state: "on" },
      publishing: { level: "unknown", state: "on" },
      tourDates: { level: "unknown", state: "on" },
      errorReports: { level: "unknown", state: "on" },
    });
  });

  it("still says what the server itself knows to be broken", () => {
    const quiet = { ...SITE, ...OFF, payments: "off", statistics: false, errorReports: false } as const;
    expect(lines({ database: "missing", site: { ...quiet, email: "broken" } })).toEqual(["act emailBroken", "look databaseOld"]);
    expect(lines({ database: "missing", site: { ...quiet, email: "off" } })).toEqual(["look databaseOld"]);
    const judged = judge({ database: "missing", site: { ...quiet, email: "off" } });
    expect(judged.setup.email).toEqual({ level: "idle", state: "off" });
    expect(judged.setup.statistics).toEqual({ level: "idle", state: "off" });
    expect(judged.tiles.errors).toBe("idle");
  });
});

describe("16. the order", () => {
  it("puts what needs acting first, each group in the order of the causes", () => {
    const judged = judge(
      well({ ...has({ statistics: false, publishing: false }), heartbeats: beats("bookings", ago(60), ago(60)), clientErrors: { sinceYesterday: 12, week: 12 } }, { email: "broken", serverKey: false }),
    );
    expect(judged.problems.map((problem) => `${problem.level} ${problem.id} ${problem.what ?? ""}`.trim())).toEqual([
      "act bookingsJobStale",
      "act emailBroken",
      "look reportsNoKey",
      "look switchNoDatabase statistics",
      "look switchNoDatabase publishing",
      "look clientErrors",
    ]);
    expect(judged.level).toBe("act");
    expect(judge(well({ clientErrors: { sinceYesterday: 12, week: 12 } })).level).toBe("look");
  });
});

describe("17. readSystem", () => {
  const answer = () => JSON.parse(JSON.stringify({ ok: true, database: { v: 1, ...DATABASE }, site: SITE })) as { database: Record<string, unknown>; site: Record<string, unknown> };
  const read = (change: (json: ReturnType<typeof answer>) => void) => {
    const json = answer();
    change(json);
    return readSystem(json);
  };
  const database = (change: (part: Record<string, unknown>) => void) => read((json) => change(json.database))?.database as SystemDatabase | undefined;

  it("reads a good answer, and drops what it does not know", () => {
    expect(readSystem(answer())).toEqual({ database: DATABASE, site: SITE });
    expect(
      read((json) => {
        json.database.extra = "x";
        json.site.extra = "x";
        (json.database.has as Record<string, unknown>).extra = true;
      }),
    ).toEqual({ database: DATABASE, site: SITE });
    expect(readSystem({ ok: true, database: "missing", site: SITE })).toEqual({ database: "missing", site: SITE });
  });

  it("keeps a heartbeat it has no rule for", () => {
    const beat = { job: "bookings-new", lastRunAt: ago(1), lastOkAt: null };
    expect(database((part) => (part.heartbeats as unknown[]).push(beat))?.heartbeats).toEqual([...(DATABASE.heartbeats ?? []), beat]);
  });

  it.each<[string, (part: Record<string, unknown>) => void, keyof SystemDatabase]>([
    ["a negative count", (part) => ((part.outbox as Record<string, unknown>).due = -1), "outbox"],
    ["a fraction", (part) => ((part.calendars as Record<string, unknown>).stale = 1.5), "calendars"],
    ["a count as text", (part) => ((part.clientErrors as Record<string, unknown>).week = "9"), "clientErrors"],
    ["a day without a count", (part) => delete ((part.outbox as { day: Record<string, unknown> }).day.expired), "outbox"],
    ["a bad date", (part) => ((part.heartbeats as Record<string, unknown>[])[0] = { job: "bookings", lastRunAt: "soon", lastOkAt: null }), "heartbeats"],
    ["an unknown status", (part) => ((part.cron as Record<string, unknown>[])[0] = { ...(DATABASE.cron ?? [])[0], lastStatus: "running" }), "cron"],
    ["a list that is none", (part) => (part.cron = {}), "cron"],
    ["a missing part", (part) => delete part.calendars, "calendars"],
  ])("does not know a part with %s", (_, change, part) => {
    const read = database(change);
    expect(read?.[part]).toBeNull();
    expect({ ...read, [part]: null }).toEqual({ ...DATABASE, [part]: null });
  });

  it.each<[string, (json: ReturnType<typeof answer>) => void]>([
    ["at", (json) => delete json.database.at],
    ["a readable at", (json) => (json.database.at = "now")],
    ["has", (json) => delete json.database.has],
    ["a whole has", (json) => delete (json.database.has as Record<string, unknown>).bookings],
    ["site", (json) => delete (json as { site?: unknown }).site],
    ["a known e-mail state", (json) => (json.site.email = "smtp")],
    ["a known payments mode", (json) => (json.site.payments = "maybe")],
    ["a yes or no", (json) => (json.site.serverKey = "sb_secret")],
  ])("is no answer without %s", (_, change) => {
    expect(read(change)).toBeNull();
  });

  it("is no answer at all for anything else", () => {
    for (const json of [null, undefined, "missing", [], {}, { database: null, site: SITE }, { database: "old", site: SITE }]) expect(readSystem(json)).toBeNull();
  });
});

describe("the booking jobs alone (judgeBookingJobs), as Buchungen in the console shows them", () => {
  const cases: [name: string, change: Partial<SystemDatabase>, wanted: ReturnType<typeof judgeBookingJobs>][] = [
    ["all three fresh", {}, { job: "ok", calendars: "ok", parity: "ok" }],
    ["the e-mails' job stands still", { heartbeats: beats("bookings", ago(40), ago(40)) }, { job: "act", calendars: "ok", parity: "ok" }],
    ["the e-mails' job runs and fails", { heartbeats: beats("bookings", ago(1), ago(40)) }, { job: "act", calendars: "ok", parity: "ok" }],
    ["the e-mails' job never ran", { heartbeats: without("bookings") }, { job: "act", calendars: "ok", parity: "ok" }],
    ["the calendars were read half an hour ago", { heartbeats: beats("booking-calendars", ago(31), ago(31)) }, { job: "ok", calendars: "look", parity: "ok" }],
    ["the calendars were read an hour ago", { heartbeats: beats("booking-calendars", ago(60), ago(60)) }, { job: "ok", calendars: "act", parity: "ok" }],
    ["the calendars were never read", { heartbeats: without("booking-calendars") }, { job: "ok", calendars: "act", parity: "ok" }],
    ["nobody connected a calendar", { calendars: { connected: 0, stale: 0, broken: 0, brokenLately: 0 } }, { job: "ok", calendars: "idle", parity: "ok" }],
    ["half of the calendars broke lately", { calendars: { connected: 6, stale: 1, broken: 2, brokenLately: 2 } }, { job: "ok", calendars: "look", parity: "ok" }],
    ["the time zones differ", { heartbeats: beats("bookings-parity", ago(10), ago(1500)) }, { job: "ok", calendars: "ok", parity: "act" }],
    ["the time zones were compared three days ago", { heartbeats: beats("bookings-parity", ago(72 * 60), ago(72 * 60)) }, { job: "ok", calendars: "ok", parity: "look" }],
    ["the time zones were never compared", { heartbeats: without("bookings-parity") }, { job: "ok", calendars: "ok", parity: "look" }],
    ["the heartbeats cannot be read", { heartbeats: null }, { job: "unknown", calendars: "idle", parity: "idle" }],
  ];

  it.each(cases)("%s: as wanted, and as the owner's card judges it", (_name, change, wanted) => {
    const database = { ...DATABASE, ...change };
    const own = judgeBookingJobs({ at: database.at, heartbeats: database.heartbeats, calendars: database.calendars });
    expect(own).toEqual(wanted);

    const card = judge(well(change));
    expect(own.job).toBe(card.tiles.job);
    const loud = (level: string) => (level === "look" || level === "act" ? level : "quiet");
    const line = (ids: string) => card.problems.find((problem) => problem.id.startsWith(ids))?.level ?? "quiet";
    expect(loud(own.calendars)).toBe(line("calendars"));
    // The card leaves the comparison out while the job that makes it stands still: one cause, one line.
    if (own.job !== "act") expect(loud(own.parity)).toBe(line("parity"));
  });
});
