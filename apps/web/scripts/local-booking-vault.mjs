#!/usr/bin/env node
/**
 * The local stack's way to wake the bookings job from pg_cron (ADR 0110 §12; plan B5 item 6). Local only: it refuses any
 * database that is not on this machine, and it is the only writer of the Vault entry `worker_env = local`, which lets
 * `worker_call()` post to an http origin. No go-live step runs it.
 *
 *   node apps/web/scripts/local-booking-vault.mjs [--port=3100] [--secret=local-worker]  # check, then write Vault
 *   node apps/web/scripts/local-booking-vault.mjs --clear                                  # empty the three entries
 *
 * First it checks that the database container reaches the dev server at http://host.docker.internal:<port>: a
 * `net.http_get` to the bookings route (any answer counts, a 404 included) and its row in `net._http_response`. Under a
 * hand-started `dockerd` (cloud sessions) that name often does not resolve: then it writes nothing, says so, and points
 * to `scripts/local-booking-timer.mjs`, which calls the route every minute instead. With it, it writes `worker_origin`
 * (`http://host.docker.internal:<port>`), `worker_secret` (the dev server's BOOKING_WORKER_SECRET, which only the
 * bookings route accepts; MAINTENANCE_SECRET when that is unset) and `worker_env` = `local`.
 * It talks to LINKYO_LOCAL_DB_URL (default postgresql://postgres:postgres@127.0.0.1:54322/postgres) through `psql`.
 */
import { spawnSync } from "node:child_process";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const option = (name, fallback) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const url = process.env.LINKYO_LOCAL_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const port = Number(option("port", process.env.PORT ?? "3100"));
const secret = option("secret", process.env.BOOKING_WORKER_SECRET || process.env.MAINTENANCE_SECRET || "local-maint");
const literal = (value) => `'${String(value).replaceAll("'", "''")}'`;

function psql(sql) {
  const run = spawnSync("psql", [url, "--no-psqlrc", "--quiet", "--tuples-only", "--no-align", "--set=ON_ERROR_STOP=1", "--command", sql], { encoding: "utf8" });
  if (run.error) throw new Error(`psql could not start: ${run.error.message}`);
  if (run.status !== 0) throw new Error(run.stderr.trim());
  return run.stdout.trim();
}

const upsert = (name, value) =>
  `select case when exists (select 1 from vault.decrypted_secrets where name = ${literal(name)})
     then (select vault.update_secret((select id from vault.decrypted_secrets where name = ${literal(name)}), ${literal(value)}))::text
     else vault.create_secret(${literal(value)}, ${literal(name)})::text end;`;

function main() {
  const parsed = new URL(url);
  // libpq lets ?host= and ?hostaddr= override the address before the path: refuse both, not only a remote authority.
  if (!LOCAL_HOSTS.has(parsed.hostname) || parsed.searchParams.has("host") || parsed.searchParams.has("hostaddr") || process.env.PGHOST || process.env.PGHOSTADDR) {
    throw new Error("local-booking-vault writes only to a database on this machine");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("--port must be a port number");
  if (process.argv.includes("--clear")) {
    // postgres may not delete Vault rows; emptied entries count as unset (worker_call posts nothing).
    for (const name of ["worker_origin", "worker_secret", "worker_env"]) psql(upsert(name, ""));
    process.stdout.write("Vault: worker_origin, worker_secret and worker_env emptied\n");
    return;
  }
  const origin = `http://host.docker.internal:${String(port)}`;
  const id = psql(`select net.http_get(${literal(`${origin}/api/maintenance/bookings`)}, timeout_milliseconds := 3000);`);
  let row = "";
  for (let attempt = 0; attempt < 20 && row === ""; attempt++) {
    spawnSync("sleep", ["0.5"]);
    row = psql(`select coalesce(status_code::text, 'error: ' || coalesce(error_msg, '')) from net._http_response where id = ${id};`);
  }
  if (!/^\d{3}$/.test(row)) {
    process.stdout.write(`host.docker.internal does not reach the dev server from the database container (${row === "" ? "no answer" : row}).\n`);
    process.stdout.write("Nothing written. Wake the job with: node apps/web/scripts/local-booking-timer.mjs\n");
    process.exitCode = 2;
    return;
  }
  psql(upsert("worker_origin", origin));
  psql(upsert("worker_secret", secret));
  psql(upsert("worker_env", "local"));
  process.stdout.write(`host.docker.internal answers (${row}); Vault: worker_origin ${origin}, worker_secret set, worker_env local.\n`);
  process.stdout.write("pg_cron's linkyo-booking-notify now wakes the route every 5 minutes; test with: select public.worker_call('bookings');\n");
}

main();
