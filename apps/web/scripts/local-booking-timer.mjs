#!/usr/bin/env node
/**
 * The documented fallback when the database container cannot reach the dev server (ADR 0110 §12; plan B5 item 6): calls
 * `POST /api/maintenance/bookings` with the local MAINTENANCE_SECRET every minute, as pg_cron would every 5 minutes.
 * Local only (it refuses any origin but localhost and 127.0.0.1).
 *
 *   node apps/web/scripts/local-booking-timer.mjs [--origin=http://127.0.0.1:3100] [--every=60] [--once]
 */
const option = (name, fallback) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const origin = option("origin", `http://127.0.0.1:${process.env.PORT ?? "3100"}`);
const every = Number(option("every", "60"));
const secret = process.env.MAINTENANCE_SECRET ?? "local-maint";

if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin)) throw new Error("local-booking-timer calls only a local origin");

async function tick() {
  const started = Date.now();
  try {
    const response = await fetch(`${origin}/api/maintenance/bookings`, { method: "POST", headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(5000) });
    process.stdout.write(`${new Date().toISOString()} bookings job: ${String(response.status)} in ${String(Date.now() - started)} ms\n`);
  } catch (error) {
    process.stdout.write(`${new Date().toISOString()} bookings job: ${error instanceof Error ? error.name : "failed"}\n`);
  }
}

await tick();
if (!process.argv.includes("--once")) setInterval(() => void tick(), Math.max(10, every) * 1000);
