#!/usr/bin/env node
/**
 * Zone parity (ADR 0110 §6, EG14): Node's tzdata (Vercel) and Postgres's (Supabase) can differ for zones whose rules
 * changed lately (Mexico 2022, Greenland 2023, Kazakhstan and Paraguay 2024), and then a slot the engine offers would
 * be refused by SQL, or the other way round. For every offered zone (the rows of src/features/bookings/zone-names.ts,
 * the primary names of zones.ts's aliases, and every zone an account uses) this lists the offsets for the next 400 days on both sides, Node's through Intl and
 * Postgres's through public.booking_zone_offsets, and fails on the first difference.
 *
 *   node apps/web/scripts/check-zone-parity.mjs [--from=YYYY-MM-DD] [--days=400]
 *
 * It talks to the local stack (`pnpm db:start`; LINKYO_LOCAL_DB_URL, default postgresql://postgres:postgres@127.0.0.1:54322/postgres)
 * through `psql`, read-only. `--remote` allows another host for the launch check (owner step O.7f: against the hosted
 * project, read-only, only with the founder's go-ahead); CI runs it against the local stack after the migrations.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ZONE_NAMES_FILE = path.resolve(here, "../src/features/bookings/zone-names.ts");
export const ZONES_FILE = path.resolve(here, "../src/features/bookings/zones.ts");
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

/** The zone ids of zone-names.ts: one row per line, `["Area/City", "CC", …]`. */
export function offeredZones(source = readFileSync(ZONE_NAMES_FILE, "utf8")) {
  return [...source.matchAll(/^\s*\["([A-Za-z0-9_+\-/]+)", "([A-Z]{2})?"/gm)].map((match) => match[1]);
}

/** The IANA primary names zones.ts maps legacy ids to (`"Europe/Kiev": "Europe/Kyiv",`): stored names, so offered too. */
export function aliasTargets(source = readFileSync(ZONES_FILE, "utf8")) {
  return [...source.matchAll(/^\s*"[A-Za-z0-9_+\-/]+": "([A-Za-z0-9_+\-/]+)",$/gm)].map((match) => match[1]);
}

const formatters = new Map();

/** Minutes `zone` is ahead of UTC at `ms` (Intl; the same arithmetic as lib/time/zoned.ts `offsetMinutes`). */
export function nodeOffset(zone, ms) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((wall - Math.floor(ms / 1000) * 1000) / MINUTE_MS);
}

/**
 * The offsets of a zone from `fromMs` for `days` days, as booking_zone_offsets lists them: the offset at `fromMs`, then
 * the first minute of each new offset (probed hour by hour, then minute by minute inside the hour of a change).
 */
export function nodeTransitions(zone, fromMs, days) {
  let previous = nodeOffset(zone, fromMs);
  const rows = [{ at: fromMs, offset: previous }];
  for (let step = 1; step <= days * 24; step++) {
    const offset = nodeOffset(zone, fromMs + step * HOUR_MS);
    if (offset === previous) continue;
    let probe = fromMs + (step - 1) * HOUR_MS;
    do probe += MINUTE_MS;
    while (nodeOffset(zone, probe) !== offset);
    rows.push({ at: probe, offset });
    previous = offset;
  }
  return rows;
}

const format = (row) => `${new Date(row.at).toISOString()} ${String(row.offset)}`;

/** The first difference of two offset lists ("Node … , Postgres …"), or null when they are equal. */
export function firstDifference(node, sql) {
  for (let index = 0; index < Math.max(node.length, sql.length); index++) {
    const a = node[index];
    const b = sql[index];
    if (!a || !b || a.at !== b.at || a.offset !== b.offset) return `Node ${a ? format(a) : "nothing"}, Postgres ${b ? format(b) : "nothing"}`;
  }
  return null;
}

/** A string as an SQL literal. */
export const literal = (value) => `'${String(value).replaceAll("'", "''")}'`;

export function psql(url, sql) {
  const run = spawnSync("psql", [url, "--no-psqlrc", "--quiet", "--tuples-only", "--no-align", "--set=ON_ERROR_STOP=1", "--command", sql], {
    encoding: "utf8",
    env: { ...process.env, PGOPTIONS: "-c default_transaction_read_only=on" },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error) throw new Error(`psql could not start (is the PostgreSQL client installed?): ${run.error.message}`);
  if (run.status !== 0) throw new Error(run.stderr.trim());
  return run.stdout.split("\n").filter((line) => line !== "");
}

function main() {
  const option = (name, fallback) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  const url = process.env.LINKYO_LOCAL_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const host = new URL(url).hostname;
  if (!LOCAL_HOSTS.has(host) && !process.argv.includes("--remote")) {
    console.error(`check-zone-parity talks to the local stack only, not to ${host} (--remote for the launch check).`);
    process.exit(2);
  }
  const days = Number(option("days", "400"));
  const fromDay = option("from", new Date().toISOString().slice(0, 10));
  const fromMs = Date.parse(`${fromDay}T00:00:00Z`);
  if (!Number.isInteger(days) || days < 1 || days > 800 || Number.isNaN(fromMs)) {
    console.error("--days must be 1–800 and --from a date (YYYY-MM-DD).");
    process.exit(2);
  }

  const inUse = psql(url, "select distinct s.time_zone from public.booking_settings s order by 1;");
  const zones = [...new Set([...offeredZones(), ...aliasTargets(), "Europe/Berlin", ...inUse])].sort();
  const failures = [];
  const unknown = psql(url, `select z from unnest(array[${zones.map(literal).join(", ")}]) z where not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = z) order by z;`);
  for (const zone of unknown) failures.push(`${zone}: Postgres does not know this zone`);
  const known = zones.filter((zone) => !unknown.includes(zone));
  const sqlRows = psql(
    url,
    `select z, (extract(epoch from o.valid_from) * 1000)::bigint, o.offset_minutes
       from unnest(array[${known.map(literal).join(", ")}]) z, public.booking_zone_offsets(z, ${literal(new Date(fromMs).toISOString())}, ${String(days)}) o
       order by z, o.valid_from;`,
  );
  const sqlByZone = new Map();
  for (const line of sqlRows) {
    const [zone, at, offset] = line.split("|");
    sqlByZone.set(zone, [...(sqlByZone.get(zone) ?? []), { at: Number(at), offset: Number(offset) }]);
  }
  let transitions = 0;
  for (const zone of known) {
    let node;
    try {
      node = nodeTransitions(zone, fromMs, days);
    } catch {
      failures.push(`${zone}: Node does not know this zone`);
      continue;
    }
    transitions += node.length - 1;
    const difference = firstDifference(node, sqlByZone.get(zone) ?? []);
    if (difference) failures.push(`${zone}: ${difference}`);
  }
  const node = process.versions.node;
  const icu = process.versions.tz ?? "?";
  const pg = psql(url, "select current_setting('server_version');")[0] ?? "?";
  process.stdout.write(
    `Zone parity from ${fromDay} for ${String(days)} days: ${String(zones.length)} zones (${String(inUse.length)} in use), ${String(transitions)} offset changes; Node ${node} (tzdata ${icu}), Postgres ${pg}.\n`,
  );
  if (failures.length > 0) {
    console.error(`${String(failures.length)} zone(s) differ:\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  process.stdout.write("Every zone agrees.\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
