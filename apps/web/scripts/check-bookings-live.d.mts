/** Types of check-bookings-live.mjs for its test (features/bookings/check-bookings-live.test.ts) and e2e/launch-bookings-real.spec.ts. */
import type { OffsetRow } from "./check-zone-parity.mjs";

export type Level = "ok" | "fix" | "owner" | "note";
export interface Line {
  level: Level;
  text: string;
}

export interface Expected {
  files: string[];
  functions: Map<string, { file: string; md5: string }>;
  tables: Map<string, string>;
  jobs: Map<string, string>;
  usernames: Map<string, string>;
  /** The versions of the contract for data processing, each with the file that has its row. */
  versions: Map<string, string>;
  /** The files that only create new names, with the last file they build on (null: none). */
  independent: Map<string, string | null>;
  /** The files that make no function, table, job or reserved name of their own: rows alone. */
  rowsOnly: string[];
}

export interface Catalog {
  functions: Record<string, string[]>;
  tables: string[];
  /** The team's booking functions that are there, and who may call each. */
  team: Record<string, { anon: boolean; service_role: boolean; authenticated: boolean }>;
  cron: boolean;
  vault: boolean;
}

export interface State {
  jobs: string[];
  usernames: string[];
  vault: string[];
  mfa: boolean | null;
  /** The rows of role_permissions on bookings, each "role permission". */
  teamRows: string[];
  /** Members who may handle bookings; null on a database without the second step. */
  members: number | null;
  /** Those of them without a registered second step, or whose factor is gone; null likewise. */
  withoutStep: number | null;
  /** Ages in minutes by the database's clock. */
  heartbeats: Record<string, { run: number | null; ok: number | null }>;
  zones: string[];
  /** The newest version of the contract for data processing published by now; null without its table. */
  avvNewest: string | null;
  /** The last version whose day is still to come, and that day. */
  avvNext: { version: string; day: string } | null;
  /** New bookings are stopped (team_settings.bookings_stopped); null on a database without the switch. */
  stopped: boolean | null;
  /** Tables it read of which row level security shows this database user only a part. */
  hidden: string[];
  postgres: string;
}

export interface Site {
  origin: string | null;
  bookings: boolean;
  lines: string[];
  draft: boolean;
  /** The pages of LEGAL_TEXTS that do not show their text on bookings. */
  unpublished: string[];
  /** With bookings on: the pages of LEGAL_TEXTS that say bookings are not open yet. */
  notOpen: string[];
}

export interface Page {
  status: number;
  headers: Headers;
  html: string;
}

export interface Ports {
  print?: (line: string) => void;
  now?: number;
  get?: (path: string) => Promise<Page>;
  query?: (sql: string) => Promise<unknown>;
  /** Stands in for `fetch` towards Supabase. */
  request?: typeof fetch;
  migrations?: [string, string][];
  legal?: () => string[];
  /** The zones we offer; a test names a few, because Node's side takes seconds for all of them. */
  zones?: string[];
}

export declare const MIGRATIONS_DIR: string;
export declare const BOOKINGS_JOB_MINUTES: number;
export declare const CALENDARS_JOB_MINUTES: number;
export declare const PARITY_HOURS: number;
export declare const SITE_LINES: { page: string; mark: string; what: string }[];
export declare const LEGAL_TEXTS: { page: string; missing: string }[];
export declare const TEAM_FUNCTIONS: readonly string[];
export declare const TEAM_ROWS: readonly string[];
export declare const EXIT: { ready: 0; notReady: 1; unchecked: 2; waiting: 3 };
export declare const CATALOG_SQL: string;
export declare class Unchecked extends Error {}

export declare function migrationFiles(dir?: string): [string, string][];
export declare function independentFiles(files: readonly (readonly [string, string])[]): Map<string, string | null>;
export declare function expectedSchema(files: readonly (readonly [string, string])[]): Expected;
export declare function judgeMigrations(
  expected: Expected,
  catalog: Pick<Catalog, "functions" | "tables"> & Pick<State, "jobs" | "usernames">,
): { gaps: { file: string; missing: string[]; after?: string | null }[]; replaced: string[]; due: string | null; outOfOrder: string[] };
export declare function legalSupply(read?: (file: string) => string | null): string[];
export declare function newestAvv(read?: (file: string) => string | null): string | null;
export declare function stateSql(catalog: Catalog): string;
export declare function zonesSql(zones: readonly string[], fromMs: number, days?: number): string;
export declare function parityFailures(zones: readonly string[], sql: Record<string, OffsetRow[]>, fromMs: number, days?: number): string[];
export declare function projectOrigin(headers: Headers): string | null;
export declare function projectRef(origin: string | null): string | null;
export declare function readSite(get: (path: string) => Promise<Page>): Promise<Site>;
export declare function judge(facts: {
  site: Site;
  local: boolean;
  expected: Expected;
  database?: { catalog: Catalog; state: State; parity: { zones: number; failures: string[] } } | undefined;
  legal: string[];
  avv: string | null;
}): Line[];
export declare function verdict(lines: readonly Line[]): { code: number; text: string };
export declare function redact(text: string): string;
export declare function readArguments(argv: readonly string[]): { local: boolean; site: string };
export declare function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>, ports?: Ports): Promise<number>;
