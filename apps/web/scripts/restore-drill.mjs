#!/usr/bin/env node
/**
 * The restore drill (docs/BACKUPS.md): it proves on the local stack that a dump of our database becomes a complete copy.
 *
 *   pnpm db:drill                                                                  # the whole drill, about 20 seconds
 *   node apps/web/scripts/restore-drill.mjs --keep                                 # leaves the copy's container for a look
 *   node apps/web/scripts/restore-drill.mjs --compare <original.csv> <copy.csv>    # the owner's drill on a real backup
 *
 * It reads the local stack (`pnpm db:start`) and nothing else: no hosted project, no address as an argument, no settings
 * of ours from the environment. Which docker it asks is docker's own setting, the same as for `pnpm db:start`. The copy
 * lives in a container of its own without a network. That container and the dump are removed at the end, also after an
 * error, after Ctrl+C and when nobody reads the output any more; only `kill -9` leaves them, and the next run names them.
 * In the copy no scheduled job may run (`cron.launch_active_jobs=off`).
 *
 * The steps: dump the roles and the database; restore both; compare every line of restore-check.sql, and every entry of
 * the dump with a dump of the copy; damage the copy, one thing after the other, and see that the comparison names each;
 * stop the jobs as the owner does it on a real backup; run supabase/tests/access.test.sql (who may read what).
 * `docker exec` runs all of it: the tools of the image fit its server, those of this machine may be older.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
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
 * kinds of line that must then differ, and no other. Every kind of line restore-check.sql writes has at least one.
 */
export const LOSSES = [
  { what: "a lost row", kinds: ["rows"], sql: "delete from public.reserved_usernames where username = (select min(username) from public.reserved_usernames);" },
  { what: "another number of Vault entries", kinds: ["rows"], sql: "insert into vault.secrets (secret) values ('drill');" },
  { what: "a counter that moved", kinds: ["counter"], sql: "alter sequence public.order_number_seq restart with 999998; do $$ begin perform nextval('public.order_number_seq'); end $$;" },
  { what: "a counter with another limit", kinds: ["sequence"], sql: "alter sequence public.order_number_seq cycle;" },
  { what: "a right too many", kinds: ["table"], sql: "grant select on public.team_settings to anon;" },
  { what: "a column that may be empty now", kinds: ["table"], sql: "alter table public.orders alter column customer_email drop not null;" },
  { what: "a lost default", kinds: ["table"], sql: "alter table public.sites alter column updated_at drop default;" },
  { what: "a rule that allows everything", kinds: ["table"], sql: "alter table public.orders drop constraint amount_positive, add constraint amount_positive check (true);" },
  { what: "an index on another column", kinds: ["table"], sql: "drop index public.orders_status_due; create index orders_status_due on public.orders (due_at);" },
  { what: "a view of the Vault for everybody", kinds: ["view"], sql: "grant select on vault.decrypted_secrets to anon;" },
  { what: "a schema nobody may use", kinds: ["schema"], sql: "revoke usage on schema public from anon, authenticated;" },
  { what: "a role that passes every access rule", kinds: ["role"], sql: "alter role anon bypassrls;" },
  { what: "a lost setting of a role", kinds: ["setting"], sql: "alter role anon reset statement_timeout;" },
  { what: "another word in a list of values", kinds: ["type"], sql: "alter type public.team_role rename value 'viewer' to 'reader';" },
  { what: "a lost function", kinds: ["function"], sql: "drop function public.purge_old_sign_ins();" },
  { what: "a function with another owner", kinds: ["function"], sql: "alter function public.purge_old_sign_ins() owner to supabase_admin;" },
  { what: "the lost trigger that gives a new account its profile", kinds: ["trigger"], sql: "drop trigger on_auth_user_created on auth.users;" },
  { what: "a trigger that calls something else", kinds: ["trigger"], sql: "drop trigger on_auth_user_created on auth.users; create trigger on_auth_user_created after insert on auth.users for each row execute function pg_catalog.suppress_redundant_updates_trigger();" },
  { what: "a stopped trigger of the database", kinds: ["event trigger"], sql: "alter event trigger pgrst_ddl_watch disable;" },
  { what: "a lost policy", kinds: ["policy"], sql: 'drop policy "media insert own" on storage.objects;' },
  { what: "a policy that forbids instead of allowing", kinds: ["policy"], sql: "update pg_catalog.pg_policy set polpermissive = false where polname = 'media insert own';" },
  { what: "a lost publication", kinds: ["publication"], sql: "drop publication supabase_realtime;" },
  { what: "another version of an extension", kinds: ["extension"], sql: "update pg_catalog.pg_extension set extversion = '0' where extname = 'pg_cron';" },
  { what: "a stopped job", kinds: ["job"], sql: "update cron.job set active = not active where jobname = 'linkyo-purge-sign-ins';" },
  { what: "a job that does something else", kinds: ["job"], sql: "update cron.job set command = 'select 1' where jobname = 'linkyo-purge-sign-ins';" },
  { what: "a bucket without a size limit", kinds: ["bucket"], sql: "update storage.buckets set file_size_limit = null where id = 'media';" },
  { what: "a lost migration", kinds: ["migration"], sql: "delete from supabase_migrations.schema_migrations where version = (select max(version) from supabase_migrations.schema_migrations);" },
  {
    what: "a changed migration",
    kinds: ["migration"],
    sql: "update supabase_migrations.schema_migrations set statements = array_append(statements, 'select 1') where version = (select max(version) from supabase_migrations.schema_migrations);",
  },
];

/** The same for the comparison of the dumps: a change inside a row, which no number shows. A dump sees only what is really there, so this one stays in the copy. */
export const CHANGED_ROW = {
  entry: "schema_migrations; Type: TABLE DATA; Schema: supabase_migrations; Owner: postgres",
  sql: "update supabase_migrations.schema_migrations set name = name || '.' where version = (select max(version) from supabase_migrations.schema_migrations);",
};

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

/** The lines without the last one, which says how many there must be; undefined if some are missing. */
export function wholeList(lines) {
  const list = lines.filter((line) => kindOf(line) !== "whole");
  return list.length > 0 && lines.length === list.length + 1 && lines.includes(`whole|${list.length}`) ? list : undefined;
}

/**
 * What a dump holds, as text of `pg_restore -f -`: one line for each entry, its name and a checksum, never its content.
 * Left out are pg_dump's random marks and, in everything but the rows, brackets and spaces: Postgres writes some rules
 * differently after a restore.
 */
export function entries(text) {
  const found = new Map();
  let name = "the database";
  for (const line of text.split("\n")) {
    if (/^\\(un)?restrict /.test(line)) continue;
    name = /^-- (?:Data for )?Name: (.+)$/.exec(line)?.[1] ?? name;
    if (!found.has(name)) found.set(name, createHash("sha256"));
    found.get(name).update(`${name.includes("; Type: TABLE DATA;") ? line : line.replaceAll(/[() ]/g, "")}\n`);
  }
  return [...found].map(([entry, hash]) => `entry|${entry}|${hash.digest("hex").slice(0, 12)}`);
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
 * A real backup is compared with a database that went on living: the numbers of rows and the counters may differ
 * (`numbers`), and the jobs of the copy are stopped (`running` names those that are not). `missing` and `extra` are what
 * must not differ.
 */
export function compareBackup(before, after) {
  const lives = (line) => ["rows", "counter"].includes(kindOf(line));
  const numbersOf = (lines) => new Map(lines.filter(lives).map((line) => line.split("|").slice(1)));
  const restOf = (lines) => lines.filter((line) => !lives(line)).map((line) => (kindOf(line) === "job" ? line.replace(/\|[tf]$/, "") : line));
  const [was, is] = [numbersOf(before), numbersOf(after)];
  const numbers = [...was].filter(([name, count]) => is.has(name) && is.get(name) !== count).map(([name, count]) => ({ name, before: count, after: is.get(name) }));
  const running = after.filter((line) => /^job\|.*\|t$/.test(line)).map((line) => line.split("|")[1]);
  return { numbers, running, ...compareLines(restOf(before), restOf(after)) };
}

const say = (text) => process.stdout.write(`${text}\n`);
const listed = (counts) => Object.entries(counts).map(([kind, count]) => `${count} ${kind}`).join(", ");
const tail = (text) => text.trim().split("\n").slice(-20).join("\n");
const differences = ({ missing, extra }) => [...missing.map((line) => `  only in the original: ${line}`), ...extra.map((line) => `  only in the copy:     ${line}`)].join("\n");

const stop = new AbortController();
/** Why nobody can read what we print any more: the pipe was closed (EPIPE), or the disk under it is full (ENOSPC). */
let unheard;

/**
 * Runs a program and answers what it printed. `from` and `to` are files, `input` is text. Ctrl+C ends it, unless
 * `always`: then it has a process group of its own, where a second Ctrl+C does not reach it either.
 */
function run(command, args, { input, from, to, always = false } = {}) {
  return new Promise((resolve, reject) => {
    const files = [from === undefined ? null : openSync(from, "r"), to === undefined ? null : openSync(to, "w", 0o600)];
    const child = spawn(command, args, { stdio: [files[0] ?? "pipe", files[1] ?? "pipe", "pipe"], ...(always ? { detached: true } : { signal: stop.signal }) });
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
      else reject(new Error(`${command} ${args.find((arg) => /^(psql|pg_\w+|run|cp|logs|inspect|ps|rm)$/.test(arg)) ?? args[0]} failed (${code}):\n${tail(err || out) || "It said nothing. Its container has probably ended."}`));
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

/** The lines of restore-check.sql. */
async function check(container, { readOnly = false } = {}) {
  const { out } = await inside(container, psql("supabase_admin", "postgres", ...STRICT, "-f", "-"), { readOnly, input: readFileSync(CHECK, "utf8") });
  const lines = linesOf(out);
  const list = wholeList(lines);
  if (!list) throw new Error(`restore-check.sql gave no whole list for ${container}: ${listed(summary(lines)) || "nothing"}`);
  return list;
}

/** What the comparison says to each of LOSSES in the copy: the kinds of line that differ. All in one session, each taken back. */
async function lose(copy, original) {
  const sql = readFileSync(CHECK, "utf8");
  const { out } = await inside(copy, psql("supabase_admin", "postgres", ...STRICT, "-f", "-"), { input: LOSSES.map((loss) => `begin;\n${loss.sql}\n${sql}\nrollback;\n`).join("") });
  const lines = linesOf(out);
  const ends = lines.flatMap((line, index) => (kindOf(line) === "whole" ? [index + 1] : []));
  return LOSSES.map((_, index) => {
    const list = wholeList(lines.slice(ends[index - 1] ?? 0, ends[index] ?? 0));
    if (!list) throw new Error(`restore-check.sql gave no whole list after ${LOSSES[index].what} in the copy`);
    const { missing, extra } = compareLines(original, list);
    return Object.keys(summary([...missing, ...extra]));
  });
}

/** The entries of a dump that lies in the copy's container. */
const entriesOf = async (copy, file) => entries((await inside(copy, ["pg_restore", "--create", "-f", "-", file])).out);

/** The entries of a dump of the copy, made now. */
async function dumpAgain(copy) {
  await inside(copy, ["pg_dump", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", "postgres", "-Fc", "-f", "/tmp/again.dump"]);
  return entriesOf(copy, "/tmp/again.dump");
}

/** Containers and folders of other runs: a drill beside this one, or what `kill -9` left. */
async function others() {
  const { out } = await run("docker", ["ps", "-a", "--filter", "name=linkyo-restore-", "--format", "{{.Names}}   # {{.Status}}"]);
  return [...linesOf(out).map((line) => `docker rm -f -v ${line}`), ...readdirSync(tmpdir()).filter((name) => name.startsWith("linkyo-restore-")).map((name) => `rm -r ${path.join(tmpdir(), name)}`)];
}

/** Removes the copy's container. What is gone already is fine; anything else must be said, with the way to do it by hand. */
async function remove(copy) {
  await run("docker", ["rm", "-f", "-v", copy], { always: true }).catch((error) => {
    if (/no such container|already in progress/i.test(error.message)) return;
    process.exitCode = 1;
    process.stderr.write(`\nThe copy could not be removed, and it holds everything the local database holds. Remove it: docker rm -f -v ${copy}\n${error.message}\n`);
  });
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
      if (/no such (object|container)/i.test(error.message)) return undefined;
      throw error; // docker itself did not answer: its own words help more than ours
    },
  );
  if (image === undefined) throw new Error(`the local stack is not running (no container ${STACK}). Start it with: pnpm db:start`);
  const left = await others();
  if (left.length > 0) say(`Another drill is running, or an earlier one was killed or kept its copy (--keep). If no other is running, remove:\n${left.map((line) => `  ${line}`).join("\n")}\n`);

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
    ], { always: true }); // cut off in the middle, docker could still start it after we removed it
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

    const saved = await entriesOf(copy, "/tmp/database.dump");
    const again = compareLines(saved, await dumpAgain(copy));
    if (again.missing.length + again.extra.length > 0) throw new Error(`a dump of the copy differs from the dump it was made from:\n${differences(again)}`);
    step(`compared: all ${saved.length} entries of the dump are equal, with every row of every table`);

    const blind = (what, kinds, seen) => new Error(`the comparison is blind: ${what} in the copy should change ${kinds}, it changed ${seen || "nothing (or the local database has no such thing: try again after pnpm db:reset)"}`);
    for (const [index, seen] of (await lose(copy, original)).entries()) {
      const { what, kinds } = LOSSES[index];
      if (seen.join(", ") !== kinds.join(", ")) throw blind(what, kinds.join(", "), seen.join(", "));
    }
    await inside(copy, psql("supabase_admin", "postgres", ...STRICT, "-c", CHANGED_ROW.sql));
    const changed = compareLines(saved, await dumpAgain(copy));
    const names = [...new Set([...changed.missing, ...changed.extra].map((line) => line.split("|")[1]))].join(", ");
    if (names !== CHANGED_ROW.entry) throw blind("a changed row", CHANGED_ROW.entry, names);
    step(`tried the comparison: it names each of ${LOSSES.length + 1} losses and changes`);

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

    say(`\nThe copy is complete: every entry of the dump is there and equal. For the table in docs/BACKUPS.md:`);
    say(`| ${new Date().toISOString().slice(0, 10)} | ${(Number(seconds()) / 60).toFixed(1)} minutes (${seconds()} seconds) | ${original.length} lines and ${saved.length} entries equal, ${good} checks green |`);
  } finally {
    try {
      rmSync(folder, { recursive: true, force: true });
    } finally {
      const runs = keep && !unheard && (await run("docker", ["inspect", "-f", "{{.State.Running}}", copy], { always: true }).then(({ out }) => out.trim() === "true", () => false));
      if (runs) say(`The copy still runs. Look into it: docker exec -it ${copy} psql -U postgres\nRemove it:         docker rm -f -v ${copy}`);
      else await remove(copy);
    }
  }
}

/** The owner's drill: two CSV files of restore-check.sql, one of the live project and one of the restored one. */
function compareFiles(originalFile, copyFile) {
  const [original, copy] = [originalFile, copyFile].map((file) => {
    const lines = csvLines(readFileSync(file, "utf8"));
    const list = wholeList(lines);
    if (!list) throw new Error(`${file} is not the whole answer (${lines.length} lines). Choose "No limit" in the SQL editor, run the query again and save it again.`);
    return list;
  });
  const { numbers, running, missing, extra } = compareBackup(original, copy);
  say(`Original: ${original.length} lines. Copy: ${copy.length} lines.`);
  if (numbers.length > 0) say("\nOther numbers of rows and other counters. Normal is what happened since the backup:");
  for (const { name, before, after } of numbers) say(`  ${name}: ${before} in the original, ${after} in the copy${["0", "unused"].includes(after) ? "  <- EMPTY" : ""}`);
  const wrong = [];
  if (missing.length + extra.length > 0) wrong.push(`these must be equal and are not:\n${differences({ missing, extra })}`);
  if (running.length > 0) {
    wrong.push(`${running.length} jobs run in the copy: ${running.join(", ")}.\nIn a drill they must be stopped (docs/BACKUPS.md, section 3, step 3). Or is ${copyFile} from the live project?\nAfter a restore over the live project it is right that they run.`);
  }
  if (wrong.length > 0) throw new Error(wrong.join("\n\n"));
  say("\nEverything else in the list is equal: tables with their columns, rules, indexes and rights, views, counters' settings,");
  say("roles, functions, triggers, access rules, jobs, buckets, extensions and migrations. What stands in the rows is not in");
  say("the list: look at some of them (docs/BACKUPS.md, section 3, step 5).");
}

async function main(args) {
  const [mode, ...files] = args;
  if (mode === "--compare" && files.length === 2) compareFiles(files[0], files[1]);
  else if (args.length === 0 || (mode === "--keep" && files.length === 0)) await drill({ keep: mode === "--keep" });
  else throw new Error("usage: restore-drill.mjs [--keep] | --compare <original.csv> <copy.csv>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"]) process.on(signal, () => stop.abort());
  // Without these a closed pipe (`pnpm db:drill | head`) or a full disk would end node before it has cleaned up.
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", (error) => {
      unheard ??= error.code;
      process.exitCode = 1;
      stop.abort();
    });
  }
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`\nrestore-drill: ${unheard ? `stopped, the output cannot be written (${unheard})` : stop.signal.aborted ? "stopped" : error.message}\n`);
    process.exitCode = 1;
  });
}
