import { bookingsEnabled, manualPublishingEnabled, paymentsMode } from "@/lib/flags";

import { everyMinutes, type CronJob, type SystemAnswer } from "./state";

const MINUTE = 60_000;

/** The tasks a database has once every migration is applied, with their schedules. */
const TASKS: readonly [job: string, schedule: string][] = [
  ["linkyo-ai-cleanup", "*/5 * * * *"],
  ["linkyo-booking-calendars", "*/15 * * * *"],
  ["linkyo-booking-notify", "*/5 * * * *"],
  ["linkyo-booking-purge", "57 3 * * *"],
  ["linkyo-booking-tick", "* * * * *"],
  ["linkyo-cron-history", "13 4 * * *"],
  ["linkyo-event-feeds-sweep", "33 3 * * *"],
  ["linkyo-fans-sweep", "23 3 * * *"],
  ["linkyo-purge-client-errors", "7 4 * * *"],
  ["linkyo-purge-form-limits", "37 3 * * *"],
  ["linkyo-purge-mcp", "43 3 * * *"],
  ["linkyo-purge-page-stats", "5 * * * *"],
  ["linkyo-purge-rate-limits", "*/5 * * * *"],
  ["linkyo-purge-reports", "53 3 * * *"],
  ["linkyo-purge-sign-ins", "17 3 * * *"],
  ["linkyo-purge-unconfirmed", "27 3 * * *"],
  ["linkyo-purge-web-vitals", "17 4 * * *"],
  ["linkyo-service-maintenance", "47 3 * * *"],
  ["linkyo-settle-referrals", "41 * * * *"],
];

/** The last time a schedule was due (UTC, as pg_cron runs): "57 3 * * *" → today's 03:57, or yesterday's. */
function lastRun(schedule: string, now: number): number {
  const every = (everyMinutes(schedule) ?? 1) * MINUTE;
  const [minute = "", hour = ""] = schedule.split(" ");
  const offset = ((Number(minute) || 0) + (Number(hour) || 0) * 60) * MINUTE;
  return Math.floor((now - offset) / every) * every + offset;
}

function ran([job, schedule]: (typeof TASKS)[number], now: number): CronJob {
  const run = new Date(lastRun(schedule, now)).toISOString();
  return { job, schedule, active: true, lastRunAt: run, lastOkAt: run, lastStatus: "succeeded" };
}

/**
 * The demo's System card (features/admin/system/read.ts): made up, says so (`demo`), and nothing is asked. Without the
 * bookings flag it holds nothing of bookings: no job, no e-mail, no calendar, no task of theirs.
 */
export function sampleSystem(now: number, bookings: boolean = bookingsEnabled): SystemAnswer {
  const ago = (minutes: number) => new Date(now - minutes * MINUTE).toISOString();
  const beat = (job: string, minutes: number) => ({ job, lastRunAt: ago(minutes), lastOkAt: ago(minutes) });
  return {
    database: {
      at: new Date(now).toISOString(),
      has: { reports: true, statistics: true, publishing: true, tourDates: true, bookings, calendars: bookings, clientErrors: true },
      heartbeats: bookings ? [beat("booking-calendars", 9), beat("bookings", 2), beat("bookings-parity", 400)] : null,
      outbox: bookings
        ? {
            queued: 5,
            due: 2,
            oldestDueAt: ago(3),
            retrying: 0,
            maxAttempts: 0,
            day: { sent: 12, delivered: 11, undeliverable: 0, failed: 1, expired: 0, unknown: 0 },
            week: { sent: 74, delivered: 72, undeliverable: 1, failed: 1, expired: 0, unknown: 0 },
          }
        : null,
      calendars: bookings ? { connected: 7, stale: 1, broken: 0, brokenLately: 0 } : null,
      clientErrors: { sinceYesterday: 3, week: 11 },
      cron: TASKS.filter(([job]) => bookings || !job.startsWith("linkyo-booking-")).map((task) => ran(task, now)),
    },
    site: {
      serverKey: true,
      email: "sending",
      bookingEmail: true,
      payments: paymentsMode,
      statistics: true,
      bookings,
      reminders: bookings,
      publishing: manualPublishingEnabled,
      tourDates: true,
      errorReports: true,
    },
  };
}
