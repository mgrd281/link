#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints what it does. */
/**
 * The launch check of the bookings (ADR 0110 §26 step 11, owner step O.7f). It only reads, and ends with one word the
 * owner can act on: "ready", "waiting" (only what the owner decides is missing) or "not ready".
 *
 *   node apps/web/scripts/check-bookings-live.mjs --site=https://<the live site>   # the hosted project
 *   node apps/web/scripts/check-bookings-live.mjs --local [--site=http://localhost:3100]
 *
 * The site half is five public pages, seven once bookings are on, read as any visitor reads them. The database half is
 * SELECTs:
 * - hosted: Supabase's Management API, `POST /v1/projects/<ref>/database/query/read-only`, which runs each statement as
 *   `supabase_read_only_user` and refuses every write. The key is a scoped access token with "Database: Read" for this
 *   one project (docs/SUPABASE_SETUP.md, "The launch check"), read from SUPABASE_ACCESS_TOKEN and from nowhere else: an
 *   argument that looks like a key is refused, because arguments stay in the shell's history. The project is the one the
 *   live site itself names, so nobody can check one project and launch another;
 * - local: `psql` against LINKYO_LOCAL_DB_URL, read-only (check-zone-parity.mjs `psql`).
 * It prints no key, no answer of the server as it came, no Vault value and nothing about a person: of Vault it reads the
 * names of three entries, never `vault.decrypted_secrets`, and of the team only how many members may handle bookings and
 * how many of them lack the second step.
 *
 * A line says "ok" only for something it saw: a page that does not answer, a table whose rows this database user may not
 * all see, or anything unexpected ends the check with "not checked", and what a missing piece hides is a line without a mark.
 *
 * What a migration leaves behind is read from supabase/migrations themselves (`expectedSchema`), so a new migration needs
 * no change here: the newest body of each function by its MD5, the tables, the pg_cron jobs and the reserved usernames.
 * An older body on the project means a file was skipped or applied out of order. A missing file that only creates new names
 * (`independentFiles`) is never out of order: it can run any time after the last one it builds on, and its line says so.
 *
 * Exit: 0 ready · 1 not ready · 2 it could not check (usage, no key, no answer) · 3 waiting for the owner.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { aliasTargets, firstDifference, literal, nodeTransitions, offeredZones, psql } from "./check-zone-parity.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(here, "..");
export const MIGRATIONS_DIR = path.resolve(here, "../../../supabase/migrations");

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const API = "https://api.supabase.com/v1/projects";
const TIMEOUT_MS = 30_000;
const HOUR_MS = 3_600_000;
const PARITY_DAYS = 400;
/** The hosted answer to a parity question stays small and quick: this many zones at a time. */
const PARITY_ZONES = 40;

/** The System card's limits (features/admin/system/state.ts `LIMITS`; the test holds them equal). */
export const BOOKINGS_JOB_MINUTES = 15;
export const CALENDARS_JOB_MINUTES = 45;
export const PARITY_HOURS = 48;

/** The site lines that must be there once bookings are on (features/help/articles.ts, features/marketing/pages/features-page.tsx). */
export const SITE_LINES = [
  { page: "/de/hilfe", mark: 'data-help-article="buchungszeiten"', what: "the help group Buchungen" },
  { page: "/de/funktionen", mark: 'id="terminbuchung"', what: "the group Terminbuchung on /funktionen" },
];

/** The word of the text on bookings on its live page. */
const LEGAL_WORD = "Terminbuchung";
/** A legal page that is not released yet: its banner, a mark in a sentence, or the mark's former words on an older deployment. */
const DRAFT = /Entwurf: Dieser Text|\[vom Anwalt|noch nicht freigegeben\]/;
/** What a legal page says while its build has bookings off (features/legal/options.ts). */
const NOT_OPEN = "noch nicht freigeschaltet";
/** What a creator accepts names its version: the contract and the part of the AGB (features/legal/avv.ts, booking-terms.ts). */
const ACCEPTED = ["/de/avv", "/de/agb"];
const VERSION = /\bFassung (\d{4}-\d{2}-\d{2})\b/;
/** The legal texts the flag waits for (O.7g): the page each one is on, and what is said while nobody has written it. */
export const LEGAL_TEXTS = [
  { page: "/de/avv", missing: "the AVV has no page (/avv)" },
  { page: "/de/datenschutz", missing: 'the Datenschutz has no section "Terminbuchung auf Creator-Seiten"' },
  { page: "/de/agb", missing: "the AGB have no paragraph on Terminbuchung" },
];

/** What the team calls for a creator's bookings (20261225100000_booking_team.sql): signed-in members only. */
export const TEAM_FUNCTIONS = [
  "admin_booking",
  "admin_booking_cancel",
  "admin_booking_contact",
  "admin_booking_find",
  "admin_booking_resend",
  "admin_bookings_account",
  "admin_bookings_cancel_future",
  "admin_bookings_summary",
];
/** The rows of role_permissions on bookings (the same migration; ROLE_PERMISSIONS in features/admin/types.ts). */
export const TEAM_ROWS = ["admin bookings.manage", "admin bookings.view", "owner bookings.manage", "owner bookings.view", "viewer bookings.view"];

export const EXIT = { ready: 0, notReady: 1, unchecked: 2, waiting: 3 };

/** Something that keeps the check itself from running (exit 2): a wrong call, no key, no answer. */
export class Unchecked extends Error {}

// ── What the repository expects ─────────────────────────────────────────────────────────────

const md5 = (text) => createHash("md5").update(text).digest("hex");

/** Each migration's file name and text, in the order Supabase applies them. */
export function migrationFiles(dir = MIGRATIONS_DIR) {
  return readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => [file, readFileSync(path.join(dir, file), "utf8")]);
}

const COMMENTS = /--[^\n]*|\/\*[\s\S]*?\*\//g;
const STRINGS = /'(?:[^']|'')*'/g;
/** A statement that makes something, by its first words: a table, a function, a pg_cron job. */
const MAKES = [/^create table (?:if not exists )?public\.([a-z0-9_]+)/i, /^create (?:or replace )?function public\.([a-z0-9_]+)/i, /^select cron\.schedule\( ?'([^']+)'/i];
/** A statement that changes something of a table or a function: what it names is in the group (a grant names several). */
const CHANGES = [
  /^create (?:unique )?index [a-z0-9_]+ on (public\.[a-z0-9_]+)/i,
  /^create (?:policy "[^"]+"|trigger [a-z0-9_]+ .*?) on (public\.[a-z0-9_]+)/i,
  /^alter table (?:only )?(public\.[a-z0-9_]+)/i,
  /^insert into (public\.[a-z0-9_]+)/i,
  /^comment on (?:table|function|column) (public\.[a-z0-9_]+)/i,
  /^(?:grant|revoke) .*? on (?:table |function )?(public\..*) (?:to|from) /i,
];
/** Reserving a username again does no harm. */
const RESERVES = /^insert into public\.reserved_usernames \(username\) values .* on conflict do nothing$/i;
/** A `do` block without these words only looks and refuses: the guard at a file's start. */
const DOES = /\b(?:create|alter|drop|insert|update|delete|truncate|grant|revoke|execute|perform)\b/i;
/** The extensions the files make, by the schema their functions are called in. */
const EXTENSIONS = { cron: /^create extension (?:if not exists )?pg_cron\b/i, net: /^create extension (?:if not exists )?pg_net\b/i };
const names = (text) => [...text.matchAll(/\bpublic\.([a-z0-9_]+)/g)].map((match) => match[1]);

/** A migration's statements, each on one line and without comments; a dollar-quoted body stands beside its statement. */
function statementsOf(source) {
  const all = [];
  let now = { text: "", body: "" };
  let from = 0;
  const close = () => {
    const text = now.text.replace(/\s+/g, " ").trim();
    if (text !== "") all.push({ text, body: now.body });
    now = { text: "", body: "" };
  };
  for (const { 0: token, 1: quote, index } of source.matchAll(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|(\$[a-z_]*\$)[\s\S]*?\1|;/gi)) {
    now.text += source.slice(from, index);
    from = index + token.length;
    if (token === ";") close();
    else if (quote !== undefined) now = { text: `${now.text}$$`, body: now.body + token };
    else now.text += token.startsWith("'") ? token : " ";
  }
  now.text += source.slice(from);
  close();
  return all;
}

/** What one migration makes (`own`), changes (`touched`) and needs (`uses`); `known`: every statement was understood. */
function footprint([file, source]) {
  const own = new Set();
  const touched = new Set();
  let known = true;
  for (const { text, body: block } of statementsOf(source)) {
    const made = MAKES.map((form) => form.exec(text)?.[1]).find((name) => name !== undefined);
    if (made !== undefined) own.add(made);
    else if (RESERVES.test(text)) continue;
    else if (/^do \$\$$/i.test(text)) {
      if (!DOES.test(block.replace(COMMENTS, " ").replace(STRINGS, " "))) continue;
      known = false;
      for (const name of names(block)) touched.add(name);
    } else {
      const changed = CHANGES.map((form) => form.exec(text)?.[1]).find((list) => list !== undefined);
      if (changed === undefined) known = false;
      for (const name of names(changed ?? text)) touched.add(name);
      for (const [schema, form] of Object.entries(EXTENSIONS)) if (form.test(text)) touched.add(schema);
    }
  }
  const code = source.replace(COMMENTS, " ");
  const uses = [...names(code), ...Object.keys(EXTENSIONS).filter((schema) => new RegExp(`\\b${schema}\\.[a-z]`).test(code))];
  return { file, own: [...own], touched: [...touched], uses, known };
}

/**
 * The migrations that only create new names (tables, functions and jobs no other file makes, reserved usernames), with the
 * last earlier file that made or changed something they use (null: none did). Any time after it will do, also when later
 * files are there already: nothing old is put back. Careful on purpose: a file with a statement not known here, one that
 * changes what an earlier file made, and one whose own things a later file changes keep their place in the order.
 */
export function independentFiles(files) {
  const read = files.map(footprint);
  const concerns = (entry, name) => entry.own.includes(name) || entry.touched.includes(name);
  const onlyNew = (entry) => entry.known && entry.touched.every((name) => entry.own.includes(name)) && !read.some((other) => other !== entry && entry.own.some((name) => concerns(other, name)));
  const before = (index) => read.slice(0, index).findLast((other) => read[index].uses.some((name) => concerns(other, name)))?.file ?? null;
  return new Map(read.flatMap((entry, index) => (onlyNew(entry) ? [[entry.file, before(index)]] : [])));
}

/**
 * What the migrations leave behind, each thing under the last file that made it: `functions` (name → MD5 of the body as
 * `pg_proc.prosrc` holds it), `tables`, `jobs` (pg_cron), `usernames` (reserved) and `versions` (of the contract for data
 * processing: version → the file with its row). A name has one function at the end:
 * where a file changes a signature it drops the old one, and the judge below refuses a leftover. `independent`: the files
 * that can run out of their turn (`independentFiles`). `rowsOnly`: the files that make none of these, only rows or changes
 * of what is there (the version of the contract has its own line).
 */
export function expectedSchema(files) {
  const functions = new Map();
  const tables = new Map();
  const jobs = new Map();
  const usernames = new Map();
  const versions = new Map();
  for (const [file, source] of files) {
    const plain = source.replace(/^\s*--.*$/gm, "");
    for (const [, name] of plain.matchAll(/^create table (?:if not exists )?public\.([a-z0-9_]+)/gim)) tables.set(name, file);
    for (const [, name] of plain.matchAll(/cron\.schedule\(\s*'([^']+)'/g)) jobs.set(name, file);
    for (const [statement] of plain.matchAll(/^insert into public\.reserved_usernames\b[^;]*;/gim)) {
      for (const [, name] of statement.slice(statement.search(/\bvalues\b/i)).matchAll(/\('([^']+)'\)/g)) usernames.set(name, file);
    }
    for (const [, version] of plain.matchAll(/^insert into public\.booking_dpa_versions \(version, published_at\) values \('([^']+)'/gim)) versions.set(version, file);
    // A drop takes away what earlier files made; what this file makes itself stands (it drops old signatures only).
    for (const [, list] of plain.matchAll(/^drop function (?:if exists )?([^;]+);/gim)) {
      for (const [, name] of list.matchAll(/public\.([a-z0-9_]+)\s*\(/g)) functions.delete(name);
    }
    for (const [, name] of plain.matchAll(/^drop table (?:if exists )?public\.([a-z0-9_]+)/gim)) tables.delete(name);
    for (const match of source.matchAll(/^create\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)\s*\(/gim)) {
      const rest = source.slice(match.index);
      const quote = /\bas\s+(\$[a-z_]*\$)/i.exec(rest);
      if (quote === null) throw new Unchecked(`${file}: the body of public.${match[1]} is not dollar-quoted`);
      const start = quote.index + quote[0].length;
      functions.set(match[1], { file, md5: md5(rest.slice(start, rest.indexOf(quote[1], start))) });
    }
  }
  const rowsOnly = files.filter((entry) => footprint(entry).own.length === 0 && ![...usernames.values()].includes(entry[0])).map(([file]) => file);
  return { files: files.map(([file]) => file), functions, tables, jobs, usernames, versions, independent: independentFiles(files), rowsOnly };
}

/**
 * The migrations against what the project has (`catalog`: `functions` name → MD5s, `tables`, `jobs`, `usernames`).
 * `missing` names, per file, what is not there or is an older version. `after` stands with a gap that needs no turn: a file
 * that only creates new names, none of them there, and the file it builds on (`independentFiles`). `outOfOrder` are the files
 * that are there although an earlier one that does need its turn (`due`) is not. A file whose every part was replaced by
 * later ones cannot be told apart from them (`replaced`).
 */
export function judgeMigrations(expected, catalog) {
  const missing = new Map(expected.files.map((file) => [file, []]));
  const made = new Map(expected.files.map((file) => [file, 0]));
  const seen = new Set();
  const note = (file, there, text, trace = there) => {
    made.set(file, made.get(file) + 1);
    if (trace) seen.add(file);
    if (!there) missing.get(file).push(text);
  };
  for (const [name, { file, md5: body }] of expected.functions) {
    const found = catalog.functions[name] ?? [];
    note(file, found.length === 1 && found[0] === body, found.length === 0 ? `function ${name} is missing` : found.includes(body) ? `function ${name} has an old version beside it` : `function ${name} is an older version`, found.length > 0);
  }
  for (const [name, file] of expected.tables) note(file, catalog.tables.includes(name), `table ${name} is missing`);
  for (const [name, file] of expected.jobs) note(file, catalog.jobs.includes(name), `the job ${name} is not scheduled`);
  for (const [name, file] of expected.usernames) note(file, catalog.usernames.includes(name), `the name ${name} is not reserved`);
  const gaps = expected.files.filter((file) => missing.get(file).length > 0);
  const anyTime = (file) => expected.independent.has(file) && !seen.has(file);
  const due = gaps.find((file) => !anyTime(file)) ?? null;
  return {
    gaps: gaps.map((file) => ({ file, missing: missing.get(file), ...(anyTime(file) ? { after: expected.independent.get(file) } : {}) })),
    replaced: expected.files.filter((file) => made.get(file) === 0 && !expected.rowsOnly.includes(file)),
    due,
    outOfOrder: due === null ? [] : expected.files.slice(expected.files.indexOf(due) + 1).filter((file) => made.get(file) > 0 && missing.get(file).length === 0),
  };
}

/** A file of apps/web, or null. */
const webFile = (file) => (existsSync(path.join(WEB, file)) ? readFileSync(path.join(WEB, file), "utf8") : null);

/** The legal texts on bookings this repository does not have, each as LEGAL_TEXTS says it. `read` returns a file's text, or null. */
export function legalSupply(read = webFile) {
  const texts = read("src/features/legal/texts.ts") ?? "";
  const there = (file) => read(file) !== null;
  // A file that is not there, or cannot be taken apart any more, counts as missing, never as done.
  const agb = texts.indexOf("export function agb(");
  const after = texts.indexOf("export function widerrufsbelehrung(");
  const written = {
    "/de/avv": there("src/app/[locale]/(legal)/avv/page.tsx"),
    "/de/datenschutz": there("src/features/legal/booking-privacy.ts") && texts.slice(0, Math.max(agb, 0)).includes("bookingPrivacy("),
    "/de/agb": there("src/features/legal/booking-terms.ts") && agb >= 0 && texts.slice(agb, after).includes("bookingTerms("),
  };
  return LEGAL_TEXTS.filter(({ page }) => !written[page]).map((entry) => entry.missing);
}

/** The newest version of the contract for data processing this checkout has a text for, or null. */
export const newestAvv = (read = webFile) => /^export const AVV_NEWEST: AvvVersion = "([^"]+)";$/m.exec(read("src/features/legal/avv-versions.ts") ?? "")?.[1] ?? null;

// ── SELECTs ─────────────────────────────────────────────────────────────────────────────────

/** Statement 1: the catalog only, so it answers on a project without a single booking table. One row, one column `facts`. */
export const CATALOG_SQL = `select pg_catalog.jsonb_build_object(
  'functions', (select coalesce(pg_catalog.jsonb_object_agg(f.name, f.bodies), '{}'::jsonb) from (
    select p.proname::text as name, pg_catalog.jsonb_agg(pg_catalog.md5(p.prosrc)) as bodies
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' group by 1) f),
  'tables', (select coalesce(pg_catalog.jsonb_agg(c.relname::text), '[]'::jsonb)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p')),
  'team', (select coalesce(pg_catalog.jsonb_object_agg(p.proname::text, pg_catalog.jsonb_build_object(
      'anon', pg_catalog.has_function_privilege('anon', p.oid, 'execute'),
      'service_role', pg_catalog.has_function_privilege('service_role', p.oid, 'execute'),
      'authenticated', pg_catalog.has_function_privilege('authenticated', p.oid, 'execute'))), '{}'::jsonb)
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (${TEAM_FUNCTIONS.map(literal).join(", ")})),
  'cron', pg_catalog.to_regclass('cron.job') is not null,
  'vault', pg_catalog.to_regclass('vault.secrets') is not null) as facts;`;

/** Whether a member (`m`) has the registered second step still, as public.team_mfa_state judges "registered" and "lost". */
const HAS_STEP = "exists (select 1 from auth.mfa_factors f where f.id = m.mfa_factor_id and f.user_id = m.user_id and f.factor_type = 'totp' and f.status = 'verified')";

/**
 * Statement 2: the rows, asked only of the tables statement 1 found. Counts, names and ages; never a value or a person.
 * `hidden` names the tables of which row level security shows this user only a part: their counts would mean nothing.
 */
export function stateSql(catalog) {
  const has = (table) => catalog.tables.includes(table);
  const team = has("team_members") && has("role_permissions") && has("team_settings");
  const read = [
    ...(catalog.cron ? ["cron.job"] : []),
    ...(catalog.vault ? ["vault.secrets"] : []),
    ...["reserved_usernames", "role_permissions", "team_settings", "booking_heartbeat", "booking_settings", "booking_dpa_versions"].filter(has).map((table) => `public.${table}`),
    ...(team ? ["public.team_members", "auth.mfa_factors"] : []),
  ];
  const handlers = "(select pg_catalog.count(*) from public.team_members m join public.role_permissions r on r.role = m.role where r.permission = 'bookings.manage'";
  return `select pg_catalog.jsonb_build_object(
  'jobs', ${catalog.cron ? "(select coalesce(pg_catalog.jsonb_agg(j.jobname::text), '[]'::jsonb) from cron.job j where j.active and j.jobname like 'linkyo-%')" : "'[]'::jsonb"},
  'usernames', ${has("reserved_usernames") ? "(select coalesce(pg_catalog.jsonb_agg(r.username::text), '[]'::jsonb) from public.reserved_usernames r)" : "'[]'::jsonb"},
  'vault', ${catalog.vault ? "(select coalesce(pg_catalog.jsonb_agg(s.name), '[]'::jsonb) from vault.secrets s where s.name in ('worker_origin', 'worker_secret', 'worker_env'))" : "'[]'::jsonb"},
  'mfa', ${has("team_settings") ? "(select t.mfa_required from public.team_settings t)" : "null"},
  'teamRows', ${has("role_permissions") ? "(select coalesce(pg_catalog.jsonb_agg(pg_catalog.concat(r.role, ' ', r.permission)), '[]'::jsonb) from public.role_permissions r where r.permission in ('bookings.view', 'bookings.manage'))" : "'[]'::jsonb"},
  'members', ${team ? `${handlers})` : "null"},
  'withoutStep', ${team ? `${handlers} and not ${HAS_STEP})` : "null"},
  'heartbeats', ${has("booking_heartbeat") ? "(select coalesce(pg_catalog.jsonb_object_agg(h.job, pg_catalog.jsonb_build_object('run', extract(epoch from pg_catalog.now() - h.last_run_at) / 60, 'ok', extract(epoch from pg_catalog.now() - h.last_ok_at) / 60)), '{}'::jsonb) from public.booking_heartbeat h)" : "'{}'::jsonb"},
  'zones', ${has("booking_settings") ? "(select coalesce(pg_catalog.jsonb_agg(distinct s.time_zone), '[]'::jsonb) from public.booking_settings s)" : "'[]'::jsonb"},
  'avvNewest', ${has("booking_dpa_versions") ? "(select v.version from public.booking_dpa_versions v where v.published_at <= pg_catalog.now() order by v.published_at desc, v.version desc limit 1)" : "null"},
  'avvNext', ${has("booking_dpa_versions") ? "(select pg_catalog.jsonb_build_object('version', v.version, 'day', pg_catalog.to_char(v.published_at at time zone 'UTC', 'YYYY-MM-DD')) from public.booking_dpa_versions v where v.published_at > pg_catalog.now() order by v.published_at desc, v.version desc limit 1)" : "null"},
  'stopped', ${has("team_settings") ? "(select (pg_catalog.to_jsonb(t) ->> 'bookings_stopped')::boolean from public.team_settings t)" : "null"},
  'hidden', ${read.length > 0 ? `(select coalesce(pg_catalog.jsonb_agg(t.name), '[]'::jsonb) from pg_catalog.unnest(array[${read.map(literal).join(", ")}]::text[]) t(name) where pg_catalog.row_security_active(t.name))` : "'[]'::jsonb"},
  'postgres', pg_catalog.current_setting('server_version')) as facts;`;
}

/**
 * Postgres's offsets of each zone, hour by hour from `fromMs`, as the hours where they change: what
 * public.booking_zone_offsets answers, written out, because the read-only user may not run our functions.
 */
export function zonesSql(zones, fromMs, days = PARITY_DAYS) {
  const from = `${literal(new Date(fromMs).toISOString())}::timestamptz`;
  return `with known as (select z.name from pg_catalog.unnest(array[${zones.map(literal).join(", ")}]::text[]) z(name)
    where exists (select 1 from pg_catalog.pg_timezone_names n where n.name = z.name)),
  hours as (select k.name, h.at, (extract(epoch from (h.at at time zone k.name) - (h.at at time zone 'UTC')) / 60)::integer as minutes
    from known k cross join pg_catalog.generate_series(${from}, ${from} + interval '${String(days)} days', interval '1 hour') h(at)),
  steps as (select o.name, o.at, o.minutes, pg_catalog.lag(o.minutes) over (partition by o.name order by o.at) as before from hours o)
  select coalesce(pg_catalog.jsonb_object_agg(z.name, z.rows), '{}'::jsonb) as facts from (
    select s.name, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('at', (extract(epoch from s.at) * 1000)::bigint, 'offset', s.minutes) order by s.at) as rows
    from steps s where s.before is distinct from s.minutes group by s.name) z;`;
}

/** Zones whose offsets differ between this Node and Postgres (`sql`: name → rows), each as one line. */
export function parityFailures(zones, sql, fromMs, days = PARITY_DAYS) {
  // Node lists the minute of a change, the statement the first full hour with it.
  const toHour = (row) => ({ ...row, at: fromMs + Math.ceil((row.at - fromMs) / HOUR_MS) * HOUR_MS });
  return zones.flatMap((zone) => {
    if (sql[zone] === undefined) return [`${zone}: Postgres does not know this zone`];
    let node;
    try {
      node = nodeTransitions(zone, fromMs, days).map(toHour);
    } catch {
      return [`${zone}: Node does not know this zone`];
    }
    const difference = firstDifference(node, sql[zone]);
    return difference === null ? [] : [`${zone}: ${difference}`];
  });
}

// ── The site ────────────────────────────────────────────────────────────────────────────────

/** The Supabase project a page's policy lets the browser talk to (lib/csp.ts `connect-src`), or null: a demo build. */
export function projectOrigin(headers) {
  const policy = headers.get("content-security-policy-report-only") ?? headers.get("content-security-policy") ?? "";
  const sources = /(?:^|;)\s*connect-src ([^;]*)/.exec(policy)?.[1]?.split(/\s+/) ?? [];
  return sources.find((source) => /^https?:\/\//.test(source)) ?? null;
}

/** The project's ref from its address (`https://<ref>.supabase.co`), or null for the local stack's. */
export const projectRef = (origin) => /^https:\/\/([a-z0-9]{20})\.supabase\.co$/.exec(origin ?? "")?.[1] ?? null;

/** What a page shows: its HTML without scripts (their data also carries words the page does not show). */
const shown = (html) => html.replace(/<script\b[\s\S]*?<\/script>/g, "");

/** The page's own part of that, without the menu and the footer every page has: they may name bookings too. */
const body = (html) => /<main\b[\s\S]*<\/main>/.exec(shown(html))?.[0] ?? "";

/**
 * What the public pages say. `get(path)` answers `{ status, headers, html }`. Stops after the first page of a demo build:
 * nothing below means anything there. A page that does not answer as a page says nothing, so it ends the check.
 */
export async function readSite(get) {
  const page = async (path, statuses = [200]) => {
    const answer = await get(path);
    if (!statuses.includes(answer.status)) throw new Unchecked(`the site answered ${String(answer.status)} for ${path}`);
    return answer;
  };
  const home = await page("/de");
  const origin = projectOrigin(home.headers);
  if (origin === null) return { origin, bookings: false, lines: [], draft: false, unpublished: [], notOpen: [], versions: {} };
  // The visitor's manage page exists only in a build with the bookings flag (a 404 without it).
  const bookings = (await page("/de/termin", [200, 404])).status === 200;
  const lines = [];
  if (bookings) for (const { page: path, mark, what } of SITE_LINES) if (!shown((await page(path)).html).includes(mark)) lines.push(what);
  let draft = false;
  const unpublished = [];
  const notOpen = [];
  const versions = {};
  for (const { page: path } of LEGAL_TEXTS) {
    // The AVV has no page until somebody writes it.
    const { status, html } = await page(path, path === "/de/avv" ? [200, 404] : [200]);
    if (status !== 200 || !(path === "/de/avv" || body(html).includes(LEGAL_WORD))) unpublished.push(path);
    else if (ACCEPTED.includes(path)) versions[path] = VERSION.exec(body(html))?.[1] ?? null;
    if (status === 200 && DRAFT.test(shown(html))) draft = true;
    if (bookings && body(html).includes(NOT_OPEN)) notOpen.push(path);
  }
  return { origin, bookings, lines, draft, unpublished, notOpen, versions };
}

// ── The verdict ─────────────────────────────────────────────────────────────────────────────

const plural = (count, one, many) => `${String(count)} ${count === 1 ? one : many}`;
const minutes = (value) => `${String(Math.round(value))} min`;

/**
 * Every line of the check. `level`: "ok", "fix" (exit 1), "owner" (exit 3: only the owner decides it) or "note".
 * Without `database` (a demo build) only the first line is judged. `avv`: the contract's newest version in this checkout.
 */
export function judge({ site, local, expected, database, legal, avv }) {
  const lines = [];
  const say = (level, text) => lines.push({ level, text });
  if (site.origin === null) {
    say("fix", "Real accounts are off: this build is the demo (O.6b). Nothing else was checked.");
    return lines;
  }
  const { catalog, state, parity } = database;
  say("ok", local ? "Real accounts are on, and the site uses a stack on this machine" : "Real accounts are on, and the project checked is the one the site uses");
  say("note", site.bookings ? "Bookings are on" : "Bookings are off (NEXT_PUBLIC_BOOKINGS comes after this check, O.7h)");

  const { gaps, replaced, due, outOfOrder } = judgeMigrations(expected, { ...catalog, jobs: state.jobs, usernames: state.usernames });
  const newest = expected.files.at(-1) ?? "";
  if (gaps.length === 0) say("ok", `Migrations: all ${String(expected.files.length)}, the newest ${newest}${replaced.length > 0 ? ` (${String(replaced.length)} replaced whole by later ones)` : ""}`);
  for (const { file, missing, after } of gaps) {
    const parts = `${missing.slice(0, 3).join("; ")}${missing.length > 3 ? `; and ${String(missing.length - 3)} more` : ""}`;
    // Run again over later files, an old one would put its old functions back; one that only creates new names cannot.
    const turn =
      after !== undefined
        ? `. Independent, any time${after === null ? "" : ` after ${after}`}: it only creates new names (its row in docs/SUPABASE_SETUP.md says what else it waits for)`
        : file === due && outOfOrder.length > 0
          ? `. Out of order: ${plural(outOfOrder.length, "later file is", "later files are")} there already, so do not run this one now; ask the build team`
          : "";
    say("fix", `Migration ${file} (O.7b): ${parts}${turn}`);
  }
  const unseen = due === null ? [] : replaced.filter((file) => file > due);
  if (unseen.length > 0) {
    const one = unseen.length === 1;
    say("note", `Whether ${unseen.join(" and ")} ${one ? "was" : "were"} applied cannot be seen, since later files replaced all ${one ? "it" : "they"} made: apply ${one ? "it" : "each"} in its turn, before the later ones`);
  }

  const vault = (name) => state.vault.includes(name);
  const unset = ["worker_origin", "worker_secret"].filter((name) => !vault(name));
  if (unset.length > 0) say("fix", `Vault has no ${unset.join(" and no ")} (O.7d)`);
  else if (vault("worker_env") && !local) say("fix", "Vault has worker_env, which only the local stack may have: ask Supabase to delete the entry (O.7d)");
  else say("ok", `Vault: ${vault("worker_env") ? "worker_origin, worker_secret and the local worker_env" : "worker_origin and worker_secret, no worker_env"} (names only)`);

  for (const [job, limit, name, unwell] of [
    ["bookings", BOOKINGS_JOB_MINUTES, "The bookings job", "O.7c: the e-mail settings; the System card says more"],
    ["booking-calendars", CALENDARS_JOB_MINUTES, "The calendars job", "the System card says more; ask the build team"],
  ]) {
    const beat = state.heartbeats[job];
    if (beat === undefined || beat.run === null) say("fix", `${name} never ran (O.7d: Vault's secret, the redeploy after O.7c)`);
    else if (beat.ok === null) say("fix", `${name} runs but never went well (${unwell})`);
    else if (beat.ok > limit) say("fix", `${name} last went well ${minutes(beat.ok)} ago (at most ${String(limit)}): ${beat.run > limit ? "nothing wakes it any more (O.7d: Vault's entries, the last deployment)" : `it runs, but not well (${unwell})`}`);
    else say("ok", `${name} went well ${minutes(beat.ok)} ago`);
  }
  const daily = state.heartbeats["bookings-parity"];
  if (site.bookings && (daily === undefined || daily.run === null)) say("note", "The daily time zone check has not run yet");
  else if (site.bookings && (daily.ok === null || daily.ok - daily.run > 1)) say("fix", "The daily time zone check found a difference: see the line on time zones; its next run clears this one (O.7f)");
  else if (site.bookings && daily.run > PARITY_HOURS * 60) {
    // It runs inside the bookings job: one that stands still has its line above.
    const job = state.heartbeats.bookings;
    if (job !== undefined && job.ok !== null && job.ok <= BOOKINGS_JOB_MINUTES) say("fix", `The daily time zone check last ran ${String(Math.round(daily.run / 60))} h ago (at most ${String(PARITY_HOURS)}), though its job runs: ask the build team (O.7f)`);
    else say("note", "Whether the daily time zone check runs was not judged: the bookings job it is part of does not run well");
  }

  if (state.mfa === true) say("ok", "The team's second step is a must");
  else say("fix", "The team's second step is not a must yet: select public.team_mfa_require(true); (O.7e, docs/TEAM_MFA.md)");

  // A missing or older function is a migration's line above; here only who may call it, and who can use it.
  const there = TEAM_FUNCTIONS.filter((name) => catalog.team[name] !== undefined);
  const others = there.flatMap((name) => {
    const { anon, service_role: server, authenticated } = catalog.team[name];
    const open = [...(anon ? ["anon"] : []), ...(server ? ["service_role"] : [])];
    return [...(open.length > 0 ? [`${name} is open to ${open.join(" and ")}`] : []), ...(authenticated ? [] : [`${name} is closed to authenticated`])];
  });
  const lost = TEAM_ROWS.filter((row) => !state.teamRows.includes(row));
  const extra = state.teamRows.filter((row) => !TEAM_ROWS.includes(row));
  const rows = [...(lost.length > 0 ? [`missing ${lost.join(", ")}`] : []), ...(extra.length > 0 ? [`not wanted: ${extra.join(", ")}`] : [])].join("; ");
  if (others.length > 0) say("fix", `Only signed-in members may call the team's booking functions, but ${others.join(", ")}: run the grants of 20261225100000_booking_team.sql again (O.7b)`);
  if (there.length < TEAM_FUNCTIONS.length) say("note", `Who may call the team's booking functions was not judged: ${String(TEAM_FUNCTIONS.length - there.length)} of the ${String(TEAM_FUNCTIONS.length)} are missing`);
  if (rows !== "") say("fix", `The roles' rights on bookings (role_permissions) are not those of 20261225100000_booking_team.sql: ${rows}. ${lost.length === 0 ? "Delete what is not wanted" : `Run its insert again${extra.length > 0 ? " and delete what is not wanted" : ""}`} (O.7b)`);
  if (state.members === null) say("note", "Who on the team can handle bookings was not judged: the second step's migration is missing");
  else if (!(state.members > 0)) say("fix", "Nobody on the team may handle bookings: a first owner (docs/SUPABASE_SETUP.md, step 5) with the second step (O.7e)");
  else if (state.withoutStep !== 0) say("fix", `${plural(state.withoutStep, "member", "members")} who may handle bookings ${state.withoutStep === 1 ? "has" : "have"} no second step: they can neither cancel nor see a contact (O.7e, docs/TEAM_MFA.md)`);
  if (others.length === 0 && there.length === TEAM_FUNCTIONS.length && rows === "" && state.members > 0 && state.withoutStep === 0) say("ok", `The team can handle bookings: the functions are for signed-in members only, and ${state.members === 1 ? "the one who may use them has" : `all ${String(state.members)} who may use them have`} the second step`);

  if (state.stopped === true) say("owner", "New bookings are stopped (team_settings.bookings_stopped), every booking page says closed. To open them: update public.team_settings set bookings_stopped = false;");

  if (parity.zones > 0 && parity.failures.length === 0) say("ok", `Time zones: ${String(parity.zones)} agree for ${String(PARITY_DAYS)} days (Node's tzdata ${process.versions.tz ?? "?"}, Postgres ${state.postgres})`);
  else say("fix", `Time zones: ${plural(parity.failures.length, "zone differs", "zones differ")}: ${parity.failures.slice(0, 5).join("; ")}. Ask the build team (O.7f)`);

  if (site.bookings && site.lines.length > 0) say("fix", `Bookings are on, but the site does not say so (${site.lines.join(", ")}): redeploy without the build cache`);
  else if (site.bookings) say("ok", "The site's booking lines are there");

  // A creator accepts the database's newest version: its text must be the one of this checkout.
  const row = expected.versions.get(avv);
  if (avv !== null && state.avvNewest === avv) say("ok", `The contract's version ${avv} is the database's newest`);
  else if (avv !== null && state.avvNext?.version === avv) say("owner", `The contract's version ${avv} counts from ${state.avvNext.day} on. Until then creators accept ${state.avvNewest ?? "none"}: open the bookings after that day`);
  else say("fix", `The contract's newest version is ${state.avvNewest ?? "none"} in the database and ${avv ?? "none"} in this checkout: ${row !== undefined && (state.avvNewest ?? "") < avv ? `run ${row} once the live site shows the text (O.7b)` : "merge and redeploy the text"}`);
  // And the site must show that text, or its creators read another one than they accept.
  const stale = avv === null ? [] : Object.entries(site.versions).filter(([, version]) => version !== avv);
  if (stale.length > 0) say("fix", `The contract's version on the live site is ${[...new Set(stale.map(([, version]) => version ?? "none"))].join(" and ")} (${stale.map(([path]) => path).join(", ")}), in this checkout ${avv}: merge and redeploy without the build cache (O.7g)`);

  for (const text of legal) say("owner", text.charAt(0).toUpperCase() + text.slice(1));
  if (site.draft) say("owner", "The live legal pages still show the draft banner or an open mark (O.2, LEGAL_RELEASED)");
  // Written is not published: a text this checkout has must stand on the live site too before the flag.
  const late = LEGAL_TEXTS.filter(({ page, missing }) => site.unpublished.includes(page) && !legal.includes(missing)).map(({ page }) => page);
  if (late.length > 0) say("fix", `This checkout has legal texts the live site does not show (${late.join(", ")}): merge them and redeploy without the build cache (O.7g)`);
  if (site.notOpen.length > 0) say("fix", `The site says that bookings are not open yet (${site.notOpen.join(", ")}): redeploy without the build cache`);
  if (legal.length === 0 && !site.draft && late.length === 0 && stale.length === 0 && site.notOpen.length === 0) say("ok", "The legal texts are on the live site and released by the owner");
  return lines;
}

/** The exit code and the last line for these lines. */
export function verdict(lines) {
  const count = (level) => lines.filter((line) => line.level === level).length;
  if (count("fix") > 0) return { code: EXIT.notReady, text: `not ready: ${plural(count("fix"), "thing", "things")} to fix${count("owner") > 0 ? `, ${String(count("owner"))} for the owner` : ""}` };
  if (count("owner") > 0) return { code: EXIT.waiting, text: `waiting: everything technical is ready, ${plural(count("owner"), "thing", "things")} only the owner decides` };
  return { code: EXIT.ready, text: "ready" };
}

// ── Running it ──────────────────────────────────────────────────────────────────────────────

/** Text without anything that could be a key: access tokens, API keys, JWTs, bearer headers, passwords in addresses. */
export const redact = (text) =>
  String(text)
    .replace(/\b(sbp|sb_secret|sb_publishable)_[\w-]+/g, "$1_…")
    .replace(/\beyJ[\w.-]+/g, "eyJ…")
    .replace(/\bBearer\s+\S+/gi, "Bearer …")
    .replace(/\b([a-z]+:\/\/)[^\s/@]+@/gi, "$1…@");

const looksSecret = (arg) => /sbp_|sb_secret_|eyJ|postgres(ql)?:|:\/\/[^/]*@|^-*(token|key|secret|password)/i.test(arg);

/** The call: `{ local, site }`. Refuses anything else, and names a refused argument only by its flag. */
export function readArguments(argv) {
  let local = false;
  let site = null;
  for (const arg of argv) {
    if (looksSecret(arg)) throw new Unchecked("a key never goes on the command line: type it into SUPABASE_ACCESS_TOKEN as docs/SUPABASE_SETUP.md shows");
    if (arg === "--local") local = true;
    else if (arg.startsWith("--site=")) site = arg.slice("--site=".length);
    // Repeated only when it is a flag: anything else could be what was meant for the key.
    else throw new Unchecked(`unknown argument${/^--[a-z][a-z-]*(=|$)/.test(arg) ? ` ${arg.split("=")[0]}` : ""}; use --site=https://<the live site>, or --local`);
  }
  site ??= local ? "http://localhost:3100" : null;
  if (site === null) throw new Unchecked("say which site: --site=https://<the live site>");
  let url;
  try {
    url = new URL(site);
  } catch {
    throw new Unchecked("--site must be an address, such as https://example.com");
  }
  if (local !== LOCAL_HOSTS.has(url.hostname)) throw new Unchecked(local ? "--local checks a site on this machine only" : "a site on this machine needs --local");
  if (!local && url.protocol !== "https:") throw new Unchecked("--site must start with https://");
  return { local, site: url.origin };
}

/** Runs one SELECT and answers its `facts`. */
function hosted(ref, token, request = fetch) {
  return async (sql) => {
    const response = await request(`${API}/${ref}/database/query/read-only`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: sql }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((error) => {
      throw new Unchecked(`Supabase did not answer (${redact(error instanceof Error ? error.name : "error")})`);
    });
    if (response.status === 401 || response.status === 403) throw new Unchecked(`Supabase refused the key (${String(response.status)}): it needs "Database: Read" for this project and must not have expired`);
    if (response.status === 429) throw new Unchecked("Supabase asks for a pause (429): try again in a minute");
    // The body of an error may repeat what was sent: only its status is said.
    if (!response.ok) throw new Unchecked(`Supabase answered ${String(response.status)} to a read`);
    const rows = await response.json().catch(() => {
      throw new Unchecked("Supabase's answer could not be read");
    });
    const facts = Array.isArray(rows) && rows.length === 1 ? rows[0]?.facts : undefined;
    if (typeof facts !== "object" || facts === null) throw new Unchecked("Supabase's answer had another shape than one row of facts");
    return facts;
  };
}

const localDatabase = (url) => (sql) => {
  const parsed = new URL(url);
  // libpq lets ?host= and ?hostaddr= override the address before the path.
  if (!LOCAL_HOSTS.has(parsed.hostname) || parsed.searchParams.has("host") || parsed.searchParams.has("hostaddr") || process.env.PGHOST || process.env.PGHOSTADDR) throw new Unchecked("--local reads a database on this machine only");
  try {
    return Promise.resolve(JSON.parse(psql(url, sql).join("\n")));
  } catch (error) {
    throw new Unchecked(redact(error instanceof Error ? error.message : "psql failed").split("\n")[0]);
  }
};

/** Everything the database says, statement by statement (`query`: SELECT → its `facts`; `offered`: the zones we offer). */
async function readDatabase(query, fromMs, offered) {
  const catalog = await query(CATALOG_SQL);
  const state = await query(stateSql(catalog));
  if (state.hidden.length > 0) throw new Unchecked(`this database user does not see every row of ${state.hidden.join(", ")}, so nothing was judged`);
  const zones = [...new Set([...offered, ...state.zones])].sort();
  const failures = [];
  for (let index = 0; index < zones.length; index += PARITY_ZONES) {
    const part = zones.slice(index, index + PARITY_ZONES);
    failures.push(...parityFailures(part, await query(zonesSql(part, fromMs)), fromMs));
  }
  return { catalog, state, parity: { zones: zones.length, failures } };
}

const siteReader = (site) => async (page) => {
  try {
    const response = await fetch(`${site}${page}`, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    return { status: response.status, headers: response.headers, html: await response.text() };
  } catch {
    throw new Unchecked(`${site} did not answer for ${page}`);
  }
};

/** What an error nobody foresaw is called: its kind and where in these scripts, never its text, which may hold an address or a key. */
const unexpected = (error) => {
  const at = error instanceof Error ? /check-[\w-]+\.mjs:\d+/.exec(error.stack ?? "")?.[0] : undefined;
  return `something unexpected went wrong (${error instanceof Error ? error.name : "error"}${at === undefined ? "" : `, ${at}`})`;
};

/** The whole check: prints its lines and answers the exit code. `ports` stand in for the network and the database in tests. */
export async function run(argv, env, ports = {}) {
  const print = ports.print ?? ((line) => console.log(line));
  try {
    const { local, site: address } = readArguments(argv);
    const migrations = ports.migrations ?? migrationFiles();
    if (migrations.length === 0) throw new Unchecked("this checkout has no migrations (supabase/migrations)");
    const now = ports.now ?? Date.now();
    print(`Linkyo's bookings before launch: ${address}, ${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC. It only reads.`);
    const site = await readSite(ports.get ?? siteReader(address));
    let database;
    if (site.origin !== null) {
      const ref = projectRef(site.origin);
      if (local !== LOCAL_HOSTS.has(new URL(site.origin).hostname) || (!local && ref === null)) throw new Unchecked(local ? "the local site uses a hosted project: this check reads only the local stack" : "the site's project is not a hosted Supabase project");
      const token = env.SUPABASE_ACCESS_TOKEN?.trim() ?? "";
      if (!local && token === "") throw new Unchecked("no key: type it into SUPABASE_ACCESS_TOKEN as docs/SUPABASE_SETUP.md shows");
      const query = ports.query ?? (local ? localDatabase(env.LINKYO_LOCAL_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres") : hosted(ref, token, ports.request));
      const midnight = Math.floor(now / (24 * HOUR_MS)) * 24 * HOUR_MS;
      database = await readDatabase(query, midnight, ports.zones ?? [...offeredZones(), ...aliasTargets(), "Europe/Berlin"]);
    }
    const lines = judge({ site, local, expected: expectedSchema(migrations), database, legal: (ports.legal ?? legalSupply)(), avv: newestAvv() });
    const label = { ok: "ok     ", fix: "FIX    ", owner: "OWNER  ", note: "       " };
    for (const line of lines) print(redact(`${label[line.level]} ${line.text}`));
    const { code, text } = verdict(lines);
    print(text);
    return code;
  } catch (error) {
    // Never exit 1 here: "not ready" is a judgement, and there was none.
    print(`not checked: ${error instanceof Unchecked ? redact(error.message) : unexpected(error)}`);
    return EXIT.unchecked;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await run(process.argv.slice(2), process.env);
