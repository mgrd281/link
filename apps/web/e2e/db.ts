import { spawn } from "node:child_process";

/**
 * Sessions of their own on the local database, for `@real` specs that need two at once (a race, a held lock): each
 * call is one `psql` process, so one connection, and a script that holds its transaction open with `pg_sleep` keeps
 * its locks until it ends. The local stack only (`pnpm db:start`); the address must be on this machine. Needs `psql`,
 * the PostgreSQL client (GitHub's Ubuntu runners have it).
 */
export const LOCAL_DB_URL =
  process.env.LINKYO_LOCAL_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export interface Session {
  /** psql's exit code: 0, or 3 when a statement failed (ON_ERROR_STOP). */
  code: number;
  /** One line per result row, fields joined by "|". */
  rows: string[];
  /** psql's messages; an error carries its SQLSTATE ("ERROR:  55P03: canceling statement due to lock timeout"). */
  messages: string;
  /** When the process started and ended (Date.now()). */
  started: number;
  ended: number;
}

/** Runs a script in a session of its own, statement by statement; resolves when psql exits, whatever happened. */
export function session(script: string): Promise<Session> {
  const host = new URL(LOCAL_DB_URL).hostname;
  if (!LOCAL_HOSTS.has(host))
    return Promise.reject(new Error(`e2e/db.ts talks to the local stack only, not to ${host}`));
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(
      "psql",
      [
        LOCAL_DB_URL,
        "--no-psqlrc",
        "--quiet",
        "--tuples-only",
        "--no-align",
        "--set=ON_ERROR_STOP=1",
        "--set=VERBOSITY=verbose",
        "--file=-",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let out = "";
    let messages = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (out += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (messages += chunk));
    child.on("error", (error) =>
      reject(new Error(`psql could not start (is the PostgreSQL client installed?): ${error.message}`)),
    );
    child.on("close", (code) =>
      resolve({
        code: code ?? -1,
        rows: out.split("\n").filter((line) => line !== ""),
        messages,
        started,
        ended: Date.now(),
      }),
    );
    child.stdin.end(script);
  });
}

/** A string as an SQL literal. */
export const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** The value of the row labelled `label` (scripts select `'<label>', <value>`); throws when there is none. */
export function field(result: Session, label: string): string {
  const row = result.rows.find((line) => line.startsWith(`${label}|`));
  if (row === undefined)
    throw new Error(`no row "${label}" in ${JSON.stringify(result.rows)}; ${result.messages}`);
  return row.slice(label.length + 1);
}

/** Resolves once a session whose current statement contains `marker` waits in pg_sleep, so its locks are held. */
export async function sleeping(marker: string, timeout = 10_000): Promise<void> {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const probe = await session(
      `select 'sleeping', count(*) from pg_stat_activity where wait_event = 'PgSleep' and pid <> pg_backend_pid() and query like ${literal(`%${marker}%`)};`,
    );
    if (field(probe, "sleeping") === "1") return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`no session with "${marker}" reached pg_sleep within ${String(timeout)} ms`);
}
