#!/usr/bin/env node
/**
 * The restore drill (docs/BACKUPS.md): it proves on the local stack that a dump of our database becomes a complete copy.
 *
 *   pnpm db:drill                                                                  # the whole drill, about 15 seconds
 *   node apps/web/scripts/restore-drill.mjs --keep                                 # leaves the copy's container for a look
 *   node apps/web/scripts/restore-drill.mjs --compare <original.csv> <copy.csv>    # the owner's drill on a real backup
 *
 * It reads the local stack (`pnpm db:start`) and nothing else: no hosted project, no address as an argument, no settings
 * from the environment. The copy lives in a container of its own without a network. That container and the dump are
 * removed at the end, also after an error or Ctrl+C. In the copy no scheduled job may run (`cron.launch_active_jobs=off`).
 *
 * The steps: dump the roles and the database; restore both; compare every line of restore-check.sql; lose seven things in
 * the copy, one after the other, and see that the comparison names each; stop the jobs as the owner does it on a real
 * backup; run supabase/tests/access.test.sql (who may read what). `docker exec` runs all of it: the tools of the image
 * fit its server, those of this machine may be older.
 */
import { spawn } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const CHECK = path.join(here, "restore-check.sql");
const ACCESS_TEST = path.resolve(here, "../../../supabase/tests/access.test.sql");
const STACK = "supabase_db_linkyo";
/** The local stack's public default, and the copy's. */
const PASSWORD = "postgres";
const READY_MS = 180_000;

/** Stops our jobs: the owner's words in docs/BACKUPS.md. `update cron.job` is refused to the SQL editor's role. */
export const STOP_JOBS = "select cron.alter_job(jobid, active := false) from cron.job;";
/** Answers `t` once no job is left running. */
export const JOBS_STOPPED = "select count(*) = 0 from cron.job where active;";

/**
 * What the comparison must notice: each is done to the copy inside a transaction that is taken back. `kinds` are the
 * kinds of line that must then differ, and no other.
 */
export const LOSSES = [
  { what: "a lost row", kinds: ["rows"], sql: "delete from public.reserved_usernames where username = (select min(username) from public.reserved_usernames);" },
  { what: "a lost policy", kinds: ["policy"], sql: 'drop policy "media insert own" on storage.objects;' },
  { what: "a right too many", kinds: ["table"], sql: "grant select on public.team_settings to anon;" },
  { what: "a lost function", kinds: ["function"], sql: "drop function public.purge_old_sign_ins();" },
  { what: "a stopped job", kinds: ["job"], sql: "update cron.job set active = false where jobname = 'linkyo-purge-sign-ins';" },
  { what: "a lost migration", kinds: ["migration"], sql: "delete from supabase_migrations.schema_migrations where version = (select max(version) from supabase_migrations.schema_migrations);" },
  {
    what: "a changed migration",
    kinds: ["migration"],
    sql: "update supabase_migrations.schema_migrations set statements = array_append(statements, 'select 1') where version = (select max(version) from supabase_migrations.schema_migrations);",
  },
];

/** The lines only the original has, and those only the copy has. */
export function compareLines(before, after) {
  const [was, is] = [new Set(before), new Set(after)];
  return { missing: before.filter((line) => !is.has(line)), extra: after.filter((line) => !was.has(line)) };
}

const kindOf = (line) => line.slice(0, line.indexOf("|"));

/** How many lines of each kind there are: `{ extension: 9, table: 97, … }`. */
export function summary(lines) {
  const counts = {};
  for (const line of lines) counts[kindOf(line)] = (counts[kindOf(line)] ?? 0) + 1;
  return counts;
}

/** Whether nothing was cut off: the lines come sorted with the tables last, and every table has its line of rows. */
export function isWhole(lines) {
  const counts = summary(lines);
  return ["extension", "function", "policy", "rows", "table"].every((kind) => counts[kind] > 0) && counts.rows === counts.table;
}

/** The lines of a CSV file from Supabase's SQL editor: one column with its name on top, quoted where a line has a comma. */
export function csvLines(text) {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => (line.startsWith('"') ? line.slice(1, line.lastIndexOf('"')).replaceAll('""', '"') : line))
    .filter((line) => line.includes("|"));
}

/**
 * A real backup is compared with a database that went on living: the numbers of rows may differ, and the jobs of the copy
 * are stopped. `rows` lists the tables with another number; `missing` and `extra` are what must not differ.
 */
export function compareBackup(before, after) {
  const rowsOf = (lines) => new Map(lines.filter((line) => kindOf(line) === "rows").map((line) => line.split("|").slice(1)));
  const restOf = (lines) => lines.filter((line) => kindOf(line) !== "rows").map((line) => (kindOf(line) === "job" ? line.replace(/\|[tf]$/, "") : line));
  const [was, is] = [rowsOf(before), rowsOf(after)];
  const rows = [...was].filter(([table, count]) => is.has(table) && is.get(table) !== count).map(([table, count]) => ({ table, before: count, after: is.get(table) }));
  return { rows, ...compareLines(restOf(before), restOf(after)) };
}

const say = (text) => process.stdout.write(`${text}\n`);
const listed = (counts) => Object.entries(counts).map(([kind, count]) => `${count} ${kind}`).join(", ");
const tail = (text) => text.trim().split("\n").slice(-20).join("\n");
const differences = ({ missing, extra }) => [...missing.map((line) => `  only in the original: ${line}`), ...extra.map((line) => `  only in the copy:     ${line}`)].join("\n");

const stop = new AbortController();

/** Runs a program and answers what it printed. `from` and `to` are files, `input` is text; Ctrl+C ends it unless `always`. */
function run(command, args, { input, from, to, always = false } = {}) {
  return new Promise((resolve, reject) => {
    const files = [from === undefined ? null : openSync(from, "r"), to === undefined ? null : openSync(to, "w", 0o600)];
    const child = spawn(command, args, { stdio: [files[0] ?? "pipe", files[1] ?? "pipe", "pipe"], ...(always ? {} : { signal: stop.signal }) });
    let out = "";
    let err = "";
    child.stdout?.setEncoding("utf8").on("data", (part) => (out += part));
    child.stderr.setEncoding("utf8").on("data", (part) => (err += part));
    child.stdin?.on("error", () => undefined); // it ended before it had read everything: its exit code says why
    child.stdin?.end(input ?? "");
    child.on("error", (error) => reject(stop.signal.aborted && !always ? new Error("stopped") : new Error(`${command} did not start: ${error.message}`)));
    child.on("close", (code) => {
      for (const file of files) if (file !== null) closeSync(file);
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${command} ${args.find((arg) => /^(psql|pg_\w+|run|cp|logs|inspect)$/.test(arg)) ?? args[0]} failed (${code}):\n${tail(err || out)}`));
    });
  });
}

/** Runs a program inside a container. `readOnly` is how everything asks the stack. */
function inside(container, program, { readOnly = false, ...io } = {}) {
  const options = readOnly ? ["-e", "PGOPTIONS=-c search_path= -c default_transaction_read_only=on"] : ["-e", "PGOPTIONS=-c search_path="];
  return run("docker", ["exec", "-i", "-e", `PGPASSWORD=${PASSWORD}`, ...options, container, ...program], io);
}

const psql = (user, database, ...more) => ["psql", "-h", "127.0.0.1", "-U", user, "-d", database, "-XqAt", ...more];
const STRICT = ["-v", "ON_ERROR_STOP=1"];
const linesOf = (text) => text.split("\n").filter((line) => line !== "");

/** The lines of restore-check.sql; with `before`, that is done first in the same transaction, which is then taken back. */
async function check(container, { before, readOnly = false } = {}) {
  const sql = readFileSync(CHECK, "utf8");
  const { out } = await inside(container, psql("supabase_admin", "postgres", ...STRICT, "-f", "-"), {
    readOnly,
    input: before === undefined ? sql : `begin;\n${before}\n${sql}\nrollback;\n`,
  });
  const lines = linesOf(out);
  if (!isWhole(lines)) throw new Error(`restore-check.sql gave no whole list for ${container}: ${listed(summary(lines))}`);
  return lines;
}

/** Waits for the copy's server: the image starts one for its set-up first, which would take our restore and then stop. */
async function ready(container) {
  const until = Date.now() + READY_MS;
  while (Date.now() < until) {
    const { out, err } = await run("docker", ["logs", container]);
    if (`${out}${err}`.includes("PostgreSQL init process complete")) {
      const up = await inside(container, ["pg_isready", "-q", "-h", "127.0.0.1"]).then(
        () => true,
        () => false,
      );
      if (up) return;
    }
    await sleep(200, undefined, { signal: stop.signal });
  }
  throw new Error(`the copy's server was not ready after ${READY_MS / 1000} seconds`);
}

async function drill({ keep }) {
  const began = Date.now();
  const seconds = () => ((Date.now() - began) / 1000).toFixed(1);
  const step = (text) => say(`${seconds().padStart(6)} s  ${text}`);

  const image = await run("docker", ["inspect", "-f", "{{.State.Running}} {{.Config.Image}}", STACK]).then(
    ({ out }) => /^true (\S+)/.exec(out)?.[1],
    (error) => {
      if (stop.signal.aborted || error.message.includes("did not start")) throw error;
      return undefined;
    },
  );
  if (image === undefined) throw new Error(`the local stack is not running (no container ${STACK}). Start it with: pnpm db:start`);

  const copy = `linkyo-restore-${process.pid}-${Date.now()}`;
  const folder = mkdtempSync(path.join(tmpdir(), "linkyo-restore-"));
  try {
    // Memory and processors are capped: the drill runs beside other work. No scheduled job may run in the copy. pg_net's
    // worker waits in template1: started while `postgres` is dropped and not yet back, it crashes and takes the server
    // and the restore with it (seen in 2 of 8 runs; none in 17 with this line).
    await run("docker", [
      ...["run", "-d", "--rm", "--name", copy, "--network", "none", "--cpus", "2", "--memory", "1500m"],
      ...["-e", `POSTGRES_PASSWORD=${PASSWORD}`, "-e", "POSTGRES_HOST=/var/run/postgresql", "-e", "JWT_SECRET=drill", "-e", "JWT_EXP=3600"],
      ...[image, "postgres", "-D", "/etc/postgresql", "-c", "cron.launch_active_jobs=off", "-c", "pg_net.database_name=template1"],
    ]);
    await ready(copy);
    step(`an empty server is ready (${image})`);

    const [roles, dump] = [path.join(folder, "roles.sql"), path.join(folder, "database.dump")];
    const original = await check(STACK, { readOnly: true });
    await inside(STACK, ["pg_dumpall", "-h", "127.0.0.1", "-U", "supabase_admin", "--roles-only", "--no-role-passwords"], { readOnly: true, to: roles });
    await inside(STACK, ["pg_dump", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", "postgres", "-Fc"], { readOnly: true, to: dump });
    const moved = compareLines(original, await check(STACK, { readOnly: true }));
    if (moved.missing.length + moved.extra.length > 0) {
      throw new Error(`the local stack changed while it was copied, so nothing can be compared. Let nothing else use it and run the drill again:\n${differences(moved)}`);
    }
    step(`dumped the local database (${Math.ceil(statSync(dump).size / 1024)} KB)`);

    // The roles come first: without them parts of the restore fail. Those the image has already are refused, nothing else may be.
    const { err } = await inside(copy, psql("supabase_admin", "template1", "-f", "-"), { from: roles });
    const refused = linesOf(err).filter((line) => line.includes("ERROR:") && !line.endsWith("already exists"));
    if (refused.length > 0) throw new Error(`the roles were not restored:\n${tail(refused.join("\n"))}`);
    // `--clean` cannot replace the database: pg_cron and pg_net hold it. pg_cron lives only in one named `postgres`.
    await inside(copy, psql("supabase_admin", "template1", ...STRICT, "-c", "drop database postgres with (force);"));
    await run("docker", ["cp", "--quiet", dump, `${copy}:/tmp/database.dump`]);
    await inside(copy, ["pg_restore", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", "template1", "--create", "--exit-on-error", "/tmp/database.dump"]);
    step("restored it into the empty server");

    const found = compareLines(original, await check(copy));
    if (found.missing.length + found.extra.length > 0) throw new Error(`the copy differs from the original:\n${differences(found)}`);
    step(`compared: all ${original.length} lines are equal (${listed(summary(original))})`);

    for (const { what, kinds, sql } of LOSSES) {
      const { missing, extra } = compareLines(original, await check(copy, { before: sql }));
      const seen = Object.keys(summary([...missing, ...extra])).join(", ");
      if (seen !== kinds.join(", ")) throw new Error(`the comparison is blind: ${what} in the copy should change ${kinds.join(", ")}, it changed ${seen || "nothing"}`);
    }
    step(`tried the comparison: it names ${LOSSES.map(({ what }) => what).join(", ")}`);

    const jobs = await inside(copy, psql("postgres", "postgres", ...STRICT, "-c", STOP_JOBS, "-c", JOBS_STOPPED));
    if (linesOf(jobs.out).at(-1) !== "t") throw new Error("the jobs of the copy could not be stopped the way docs/BACKUPS.md says");
    step("stopped the jobs of the copy as the SQL editor's role");

    const access = await inside(
      copy,
      psql("postgres", "postgres", ...STRICT, "-c", "create extension if not exists pgtap with schema extensions", "-c", "set search_path = public, extensions", "-f", "-"),
      { input: readFileSync(ACCESS_TEST, "utf8") },
    );
    const results = linesOf(access.out);
    const bad = results.filter((line) => line.startsWith("not ok"));
    if (bad.length > 0) throw new Error(`in the copy somebody may read or change what they must not:\n${bad.join("\n")}`);
    const good = results.filter((line) => /^ok \d/.test(line)).length;
    // pgTAP names the number of checks last: without that line the file broke off and proved nothing.
    if (good === 0 || !results.includes(`1..${good}`)) throw new Error(`access.test.sql did not run to its end in the copy (${good} checks)`);
    step(`${good} checks of who may read what are green in the copy`);

    say(`\nThe copy is complete. For the table in docs/BACKUPS.md:`);
    say(`| ${new Date().toISOString().slice(0, 10)} | ${(Number(seconds()) / 60).toFixed(1)} minutes (${seconds()} seconds) | ${original.length} lines equal, ${good} checks green |`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
    if (keep) say(`The copy still runs. Look into it: docker exec -it ${copy} psql -U postgres\nRemove it:         docker rm -f -v ${copy}`);
    else await run("docker", ["rm", "-f", "-v", copy], { always: true }).catch(() => undefined); // it never started, or is gone already
  }
}

/** The owner's drill: two CSV files of restore-check.sql, one of the live project and one of the restored one. */
function compareFiles(originalFile, copyFile) {
  const [original, copy] = [originalFile, copyFile].map((file) => {
    const lines = csvLines(readFileSync(file, "utf8"));
    if (!isWhole(lines)) throw new Error(`${file} is not the whole answer (${lines.length} lines). Choose "No limit" in the SQL editor, run the query again and save it again.`);
    return lines;
  });
  const { rows, missing, extra } = compareBackup(original, copy);
  say(`Original: ${original.length} lines. Copy: ${copy.length} lines.`);
  if (rows.length > 0) say("\nTables with another number of rows. Normal is what happened since the backup:");
  for (const { table, before, after } of rows) say(`  ${table}: ${before} in the original, ${after} in the copy${after === "0" ? "  <- EMPTY" : ""}`);
  if (missing.length + extra.length > 0) throw new Error(`these must be equal and are not:\n${differences({ missing, extra })}`);
  say("\nEverything else is equal: tables, rights, functions, policies, jobs, buckets and migrations.");
}

async function main(args) {
  const [mode, ...files] = args;
  if (mode === "--compare" && files.length === 2) compareFiles(files[0], files[1]);
  else if (args.length === 0 || (mode === "--keep" && files.length === 0)) await drill({ keep: mode === "--keep" });
  else throw new Error("usage: restore-drill.mjs [--keep] | --compare <original.csv> <copy.csv>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop.abort());
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`\nrestore-drill: ${error.message}\n`);
    process.exitCode = 1;
  });
}
