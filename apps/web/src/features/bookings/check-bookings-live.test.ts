import { describe, expect, it } from "vitest";

import { FEATURE_GROUP_IDS } from "@/features/marketing/pages/feature-points";
import { LIMITS } from "@/features/admin/system/state";
import { HELP_ARTICLES } from "@/features/help/articles";
import { AVV_NEWEST, AVV_VERSIONS } from "@/features/legal/avv-versions";
import { REVIEW } from "@/features/legal/texts";
import { contentSecurityPolicy, CSP_HEADER } from "@/lib/csp";
import de from "@/messages/de.json";

import {
  BOOKINGS_JOB_MINUTES,
  CALENDARS_JOB_MINUTES,
  CATALOG_SQL,
  EXIT,
  LEGAL_TEXTS,
  PARITY_HOURS,
  SITE_LINES,
  TEAM_FUNCTIONS,
  TEAM_ROWS,
  expectedSchema,
  independentFiles,
  judgeMigrations,
  legalSupply,
  migrationFiles,
  newestAvv,
  parityFailures,
  projectOrigin,
  projectRef,
  readArguments,
  redact,
  run,
  stateSql,
  zonesSql,
  type Catalog,
  type Page,
  type Ports,
  type State,
} from "../../../scripts/check-bookings-live.mjs";
import { nodeTransitions } from "../../../scripts/check-zone-parity.mjs";

/**
 * scripts/check-bookings-live.mjs without a network and without a database: what it reads from the migrations, what it
 * says, its exit codes and that no key is ever printed. That its statements run is e2e/launch-bookings-real.spec.ts.
 */

const REF = "abcdefghijklmnopqrst";
const HOSTED = `https://${REF}.supabase.co`;
const TOKEN = `sbp_fc${"0123456789abcdef".repeat(3)}`;
const NOW = Date.parse("2027-01-04T10:30:00Z");
const MIDNIGHT = Date.parse("2027-01-04T00:00:00Z");
const files = migrationFiles();
const expected = expectedSchema(files);

/** A project that has every migration, as statement 1 and 2 answer. */
const catalog = {
  functions: Object.fromEntries([...expected.functions].map(([name, { md5 }]) => [name, [md5]])),
  tables: [...expected.tables.keys()],
  team: Object.fromEntries(TEAM_FUNCTIONS.map((name) => [name, { anon: false, service_role: false, authenticated: true }])),
  cron: true,
  vault: true,
};
const state = (change: Partial<State> = {}): State => ({
  jobs: [...expected.jobs.keys()],
  usernames: [...expected.usernames.keys()],
  vault: ["worker_origin", "worker_secret"],
  mfa: true,
  teamRows: [...TEAM_ROWS],
  members: 2,
  withoutStep: 0,
  heartbeats: { bookings: { run: 3, ok: 3 }, "booking-calendars": { run: 9, ok: 9 } },
  zones: ["Europe/Berlin", "Asia/Dubai"],
  avvNewest: AVV_NEWEST,
  avvNext: null,
  stopped: false,
  hidden: [],
  postgres: "17.6",
  ...change,
});

/** Postgres's answer to `zonesSql`, computed by Node: full hours, as the statement lists them; it knows no zone on Mars. */
function zoneRows(sql: string) {
  const names = [...(/array\[([^\]]*)\]/.exec(sql)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((match) => match[1] ?? "").filter((zone) => !zone.startsWith("Mars/"));
  const hour = (at: number) => MIDNIGHT + Math.ceil((at - MIDNIGHT) / 3_600_000) * 3_600_000;
  return Object.fromEntries(names.map((zone) => [zone, nodeTransitions(zone, MIDNIGHT, 400).map((row) => ({ ...row, at: hour(row.at) }))]));
}

/** A project on which one file never ran. */
const without = (file: string) => {
  const kept = (made: Map<string, string>) => [...made].filter(([, from]) => from !== file).map(([name]) => name);
  return {
    ...catalog,
    functions: Object.fromEntries(Object.entries(catalog.functions).filter(([name]) => expected.functions.get(name)?.file !== file)),
    tables: kept(expected.tables),
    ...state({ jobs: kept(expected.jobs), usernames: kept(expected.usernames) }),
  };
};
const answers =
  ({ functions, tables, jobs, usernames }: ReturnType<typeof without>) =>
  (sql: string) =>
    sql === CATALOG_SQL ? Promise.resolve({ ...catalog, functions, tables }) : query({ jobs, usernames })(sql);

const query =
  (change: Partial<State> = {}, functions: Record<string, string[]> = {}, team: Catalog["team"] = {}) =>
  (sql: string) =>
    Promise.resolve(sql === CATALOG_SQL ? { ...catalog, functions: { ...catalog.functions, ...functions }, team: { ...catalog.team, ...team } } : sql.includes("generate_series") ? zoneRows(sql) : state(change));

/** Statement 1 of a project without some of the team's functions. */
const withoutTeam =
  (...gone: string[]) =>
  (sql: string) => {
    const kept = <T,>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([name]) => !gone.includes(name)));
    return sql === CATALOG_SQL ? Promise.resolve({ ...catalog, functions: kept(catalog.functions), team: kept(catalog.team) }) : query()(sql);
  };

const page = (html: string, status = 200, supabaseUrl?: string): Page => ({ status, headers: new Headers({ [CSP_HEADER]: contentSecurityPolicy({ supabaseUrl }) }), html });
/** `texts`: the pages that carry their legal text on bookings, `version`: the one they name, `notOpen`: those that say they are not open; the menu names bookings on every page. */
const site =
  ({
    project = HOSTED,
    bookings = false,
    lines = true,
    draft = false,
    notOpen = [],
    texts = LEGAL_TEXTS.map((entry) => entry.page),
    version = AVV_NEWEST,
  }: { project?: string | null; bookings?: boolean; lines?: boolean; draft?: boolean; notOpen?: string[]; texts?: string[]; version?: string } = {}) =>
  (address: string) => {
    const origin = project ?? undefined;
    if (address === "/de/termin") return Promise.resolve(page("", bookings ? 200 : 404, origin));
    const line = SITE_LINES.find((entry) => entry.page === address);
    const legal = LEGAL_TEXTS.some((entry) => entry.page === address);
    const there = texts.includes(address);
    if (address === "/de/avv" && !there) return Promise.resolve(page("<main>404</main>", 404, origin));
    const main = `${draft && legal ? de.legal.draft : ""}${lines && line ? `<p ${line.mark}>` : ""}${legal && there ? "<h2>Terminbuchung auf Creator-Seiten</h2>" : ""}${there && address !== "/de/datenschutz" ? `<p>Fassung ${version}</p>` : ""}${notOpen.includes(address) ? "<p>Die Terminbuchung ist noch nicht freigeschaltet; dieser Teil gilt ab ihrem Start.</p>" : ""}`;
    return Promise.resolve(page(`<header>Terminbuchung</header><main id="main">${main}</main><footer>Terminbuchung</footer><script>${de.legal.draft} Terminbuchung</script>`, 200, origin));
  };

async function check(ports: Ports = {}, argv = ["--site=https://linkyo.example"], env: Record<string, string> = { SUPABASE_ACCESS_TOKEN: TOKEN }) {
  const out: string[] = [];
  const code = await run(argv, env, { print: (line) => out.push(line), now: NOW, get: site(), query: query(), legal: () => [], zones: ["Europe/Berlin"], ...ports });
  // Whatever a test makes it say: the owner releases the texts, and nobody else is named.
  expect(out.join("\n")).not.toMatch(/lawyer|anwalt/i);
  return { code, out: out.join("\n"), last: out.at(-1) };
}

describe("what the migrations leave behind", () => {
  it("finds every function, table, job and reserved name, and the newest body of each function", () => {
    expect(expected.files).toEqual(files.map(([file]) => file));
    // Every definition of the files is read: none is written in a way the parser misses.
    for (const [file, source] of files) {
      const plain = source.replace(/^\s*--.*$/gm, "");
      expect(plain.match(/^create\s+(or\s+replace\s+)?function\b/gim)?.length ?? 0, file).toBe(plain.match(/^create\s+(or\s+replace\s+)?function\s+public\.[a-z0-9_]+\s*\(/gim)?.length ?? 0);
      expect(plain, file).not.toMatch(/^create\s+procedure|cron\.unschedule\(|^alter function .* rename/im);
    }
    expect(expected.functions.get("booking_owner_add")?.file).toBe(files.filter(([, sql]) => /^create (or replace )?function public\.booking_owner_add\(/im.test(sql)).at(-1)?.[0]);
    expect(expected.jobs.get("linkyo-booking-notify")).toBe("20261221110000_booking_scheduler.sql");
    expect(expected.usernames.get("termin")).toBe("20261220100000_bookings.sql");
    expect(expected.tables.has("team_settings")).toBe(true);
  });

  it("asks for what a paid booking and a withdrawal need, and for the row of the contract's newest version", () => {
    const withdrawal = "20270103100000_booking_withdrawal.sql";
    for (const table of ["booking_agreements", "booking_withdrawals"]) expect(expected.tables.get(table), table).toBe(withdrawal);
    for (const name of ["booking_withdraw", "my_booking_withdrawals", "my_booking_agreements", "booking_withdrawal_done", "booking_create", "booking_offer_for", "booking_purge"])
      expect(expected.functions.get(name)?.file, name).toBe(withdrawal);
    const judged = judgeMigrations(expected, without(withdrawal));
    expect(judged.due).toBe(withdrawal);
    expect(judged.gaps[0]?.missing).toEqual(expect.arrayContaining(["table booking_agreements is missing", "table booking_withdrawals is missing", "function booking_withdraw is missing"]));
    // Every version this checkout has a text for has a row in a migration, and the newest one's is the last.
    expect([...expected.versions.keys()]).toEqual(expect.arrayContaining([...AVV_VERSIONS]));
    expect(expected.rowsOnly).toContain(expected.versions.get(AVV_NEWEST));
  });

  it("says nothing is missing on a project that has them, and which files later ones replaced whole", () => {
    const judged = judgeMigrations(expected, { ...catalog, ...state() });
    expect(judged.gaps).toEqual([]);
    expect(judged.outOfOrder).toEqual([]);
    // A row alone is not a part that later files could replace.
    expect(expected.rowsOnly).toContain(files.map(([file]) => file).find((file) => file.endsWith("_booking_terms_2027_01_15.sql")));
    // A new migration may join this list only when it truly leaves nothing of its own: then say so here.
    expect(judged.replaced).toEqual(["20261123100100_media.sql", "20261201100000_media_kit.sql", "20261220110000_booking_engine.sql", "20261221100000_booking_home.sql"].filter((file) => judged.replaced.includes(file)));
  });

  it("names a file that was skipped, an older body, a leftover version, and files applied before their turn", () => {
    const judged = judgeMigrations(expected, without("20261227100000_booking_opening.sql"));
    expect(judged.gaps).toEqual([{ file: "20261227100000_booking_opening.sql", missing: expect.arrayContaining(["function booking_opening_days is missing"]) as string[] }]);
    expect(judged.due).toBe("20261227100000_booking_opening.sql");
    expect(judged.outOfOrder).toContain("20261230100000_console_reads.sql");

    const older = judgeMigrations(expected, { ...catalog, ...state(), functions: { ...catalog.functions, has_permission: ["0".repeat(32)] } });
    expect(older.gaps).toEqual([{ file: "20261224100000_team_mfa.sql", missing: ["function has_permission is an older version"] }]);
    const both = [...(catalog.functions.booking_owner_add ?? []), "0".repeat(32)];
    expect(judgeMigrations(expected, { ...catalog, ...state(), functions: { ...catalog.functions, booking_owner_add: both } }).gaps[0]?.missing).toEqual(["function booking_owner_add has an old version beside it"]);
  });
});

describe("a migration that only creates new names", () => {
  const ACTIVITY = "20261228100000_activity_pages.sql";
  const LIMITS_FILE = "20261230110000_rate_limits.sql";

  it("is told from one that replaces or changes something", () => {
    const { independent } = expected;
    // A server's functions, a table with its job, one reserved name: nothing old is put back.
    for (const file of [ACTIVITY, LIMITS_FILE, "20261226100000_reserved_preise.sql"]) expect([...independent.keys()], file).toContain(file);
    // The first mends admin_customers(), the second has_permission(), the third is built on by its successors.
    for (const file of ["20261230100000_console_reads.sql", "20261224100000_team_mfa.sql", "20261220100000_bookings.sql"]) expect([...independent.keys()], file).not.toContain(file);
    expect(independent.get(LIMITS_FILE), "it plans a job").toBe("20261119100100_security.sql");
    // Every file it names comes before the one that waits for it.
    for (const [file, after] of independent) expect(after === null || after < file, `${file} after ${String(after)}`).toBe(true);
  });

  it.each<[string, string, boolean]>([
    ["a table with its rows, rights and job", "create table public.b (id int);\nalter table public.b enable row level security;\nrevoke all on public.b from anon;\ninsert into public.b values (1);\nselect cron.schedule('b', '1 * * * *', 'select 1');", true],
    ["a guard that only looks, with the words in its text", "do $$ begin\n  -- drop nothing\n  if to_regclass('public.a') is null then raise exception 'create a first; then run this'; end if;\nend $$;\ncreate function public.b() returns int language sql as $$ select 1; $$;", true],
    ["a block that does something", "do $$ begin alter table public.a add column c int; end $$;\ncreate table public.b (id int);", false],
    ["a function that was there", "create or replace function public.f() returns int language sql as $$ select 2; $$;", false],
    ["a job that was there", "select cron.schedule('a', '2 * * * *', 'select 2');", false],
    ["a right on another file's table", "create table public.b (id int);\ngrant select on public.b, public.a to anon;", false],
    ["another file's table in a trigger", "create function public.b() returns trigger language plpgsql as $$ begin return new; end $$;\ncreate trigger t after insert on public.a for each row execute function public.b();", false],
    ["rows in another file's table", "insert into public.a values (1) on conflict do nothing;", false],
    ["something dropped", "drop function public.f();", false],
    ["a statement nobody foresaw", "vacuum;", false],
  ])("%s", (_name, sql, alone) => {
    const first: [string, string] = ["1.sql", "create extension if not exists pg_cron;\ncreate table public.a (id int);\ncreate function public.f() returns int language sql as $$ select 1; $$;\nselect cron.schedule('a', '1 * * * *', 'select 1');"];
    expect(independentFiles([first, ["2.sql", sql]]).has("2.sql")).toBe(alone);
  });

  it("names the last file it builds on, and keeps its turn once a later file builds on it", () => {
    const list: [string, string][] = [
      ["1.sql", "create table public.a (id int);"],
      ["2.sql", "create or replace function public.f() returns int language sql as $$ select 1; $$;"],
      ["3.sql", "create function public.g() returns bigint language sql as $$ select count(*) from public.a; $$;"],
      ["4.sql", "create table public.d (id int);"],
    ];
    expect([...independentFiles(list)]).toEqual([["1.sql", null], ["2.sql", null], ["3.sql", "1.sql"], ["4.sql", null]]);
    expect([...independentFiles([...list, ["5.sql", "alter table public.d add column c int;"]]).keys()]).toEqual(["1.sql", "2.sql", "3.sql"]);
  });

  it("is never out of order when it is missing under later files: any time will do", async () => {
    for (const file of [ACTIVITY, LIMITS_FILE]) {
      const judged = judgeMigrations(expected, without(file));
      expect(judged.gaps.map((gap) => ({ file: gap.file, after: gap.after }))).toEqual([{ file, after: expected.independent.get(file) }]);
      expect({ due: judged.due, outOfOrder: judged.outOfOrder }).toEqual({ due: null, outOfOrder: [] });
      const { code, out } = await check({ query: answers(without(file)) });
      expect(code).toBe(EXIT.notReady);
      expect(out).toMatch(new RegExp(`^FIX +Migration ${file} \\(O\\.7b\\): .*\\. Independent, any time after ${String(expected.independent.get(file))}: `, "m"));
      expect(out).not.toMatch(/Out of order|cannot be seen/);
    }
    // The console's reads mend a function: their gap keeps its turn.
    const { out } = await check({ query: answers(without("20261230100000_console_reads.sql")) });
    expect(out).toMatch(/^FIX +Migration 20261230100000_console_reads\.sql .*Out of order: \d+ later files? (is|are) there already/m);
    expect(out).not.toContain("Independent");
  });

  it("does not hide a file that is out of order behind it, and needs a hand when only half of it is there", () => {
    // Both missing: the independent one first, and the turn of the one after it is still judged.
    const early = without("20261224110000_client_errors.sql");
    const both = without("20261227100000_booking_opening.sql");
    const judged = judgeMigrations(expected, {
      ...early,
      functions: Object.fromEntries(Object.entries(early.functions).filter(([name]) => name in both.functions)),
    });
    expect(judged.gaps.map((gap) => [gap.file, gap.after])).toEqual([
      ["20261224110000_client_errors.sql", expected.independent.get("20261224110000_client_errors.sql")],
      ["20261227100000_booking_opening.sql", undefined],
    ]);
    expect(judged.due).toBe("20261227100000_booking_opening.sql");
    // Its table is there and its functions are not: running it again would stop at the table.
    const half = judgeMigrations(expected, { ...without(LIMITS_FILE), tables: catalog.tables });
    expect(half.gaps).toEqual([expect.not.objectContaining({ after: expect.anything() as string })]);
    expect(half.due).toBe(LIMITS_FILE);
  });
});

describe("the verdict", () => {
  it("is ready (exit 0) when everything is there", async () => {
    const { code, last, out } = await check();
    expect({ code, last }).toEqual({ code: EXIT.ready, last: "ready" });
    expect(out).not.toContain("FIX");
    expect(out).toMatch(/^ok +The legal texts are on the live site and released by the owner$/m);
    expect(out).toMatch(new RegExp(`^ok +The contract's version ${AVV_NEWEST} is the database's newest$`, "m"));
  });

  it("waits (exit 3) while only the owner's part is missing, and names it", async () => {
    const { code, last, out } = await check({ legal: () => ["the AVV has no page (/avv)"], get: site({ draft: true }) });
    expect(code).toBe(EXIT.waiting);
    expect(last).toBe("waiting: everything technical is ready, 2 things only the owner decides");
    expect(out).toContain("OWNER   The AVV has no page (/avv)");
    expect(out).toContain("OWNER   The live legal pages still show the draft banner or an open mark (O.2, LEGAL_RELEASED)");
  });

  it("waits for the day from which the contract's newest version counts", async () => {
    const { code, out } = await check({ query: query({ avvNewest: "2026-12-25", avvNext: { version: AVV_NEWEST, day: "2099-01-01" } }) });
    expect(code).toBe(EXIT.waiting);
    expect(out).toMatch(new RegExp(`^OWNER +The contract's version ${AVV_NEWEST} counts from 2099-01-01 on\\. Until then creators accept 2026-12-25`, "m"));
    // Another version that is to come says nothing about this one.
    expect((await check({ query: query({ avvNewest: "2026-12-25", avvNext: { version: "2099-01-01", day: "2099-01-01" } }) })).code).toBe(EXIT.notReady);
  });

  it("says when new bookings are stopped, and how they open again: the owner's decision", async () => {
    const stopped = await check({ query: query({ stopped: true }) });
    expect(stopped.code).toBe(EXIT.waiting);
    expect(stopped.out).toMatch(/^OWNER +New bookings are stopped.*set bookings_stopped = false/m);
    expect((await check()).out).not.toContain("stopped");
    // A project without the column: its migration is the line, not this one.
    expect((await check({ query: query({ stopped: null }) })).out).not.toContain("stopped");
  });

  it("is never ready for texts that are written but not on the live site (O.7g)", async () => {
    const seen = async (texts: string[], legal: string[] = []) => {
      const answer = await check({ get: site({ texts }), legal: () => legal });
      expect(answer.out).not.toMatch(/^ok +The legal texts/m);
      return answer;
    };
    // The checkout has all of them, the site none: that is a deployment, not the owner's decision.
    const none = await seen([]);
    expect(none.code).toBe(EXIT.notReady);
    expect(none.out).toMatch(/^FIX +This checkout has legal texts the live site does not show \(\/de\/avv, \/de\/datenschutz, \/de\/agb\): .*redeploy.*O\.7g/m);
    expect((await seen(["/de/avv", "/de/datenschutz"])).out).toMatch(/live site does not show \(\/de\/agb\)/);
    // Not written yet: one line for the owner, and no second one about the site.
    const early = await seen([], LEGAL_TEXTS.map((entry) => entry.missing));
    expect(early.code).toBe(EXIT.waiting);
    expect(early.last).toContain("3 things only the owner decides");
    // Some written and not deployed, some not written.
    const half = await seen(["/de/datenschutz"], ["the AVV has no page (/avv)"]);
    expect(half.code).toBe(EXIT.notReady);
    expect(half.out).toMatch(/live site does not show \(\/de\/agb\)/);
  });

  it("fails on a demo build (exit 1), without a key and without one question to a database", async () => {
    let asked = 0;
    const { code, out } = await check({ get: site({ project: null }), query: () => Promise.reject(new Error(String(++asked))) }, undefined, {});
    expect({ code, asked }).toEqual({ code: EXIT.notReady, asked: 0 });
    expect(out).toContain("this build is the demo");
  });

  it.each<[string, Ports, RegExp]>([
    // Every line names its step (docs/SUPABASE_SETUP.md, "The launch check").
    ["no second step", { query: query({ mfa: false }) }, /second step is not a must yet/],
    ["the second step's table missing", { query: query({ mfa: null }) }, /second step is not a must yet/],
    ["a team function open to visitors", { query: query({}, {}, { admin_booking_contact: { anon: true, service_role: false, authenticated: true } }) }, /admin_booking_contact is open to anon: .*O\.7b/],
    ["a team function the server may call", { query: query({}, {}, { admin_booking_find: { anon: false, service_role: true, authenticated: true } }) }, /admin_booking_find is open to service_role/],
    ["a team function members may not call", { query: query({}, {}, { admin_booking: { anon: false, service_role: false, authenticated: false } }) }, /admin_booking is closed to authenticated/],
    ["a role without its booking permission", { query: query({ teamRows: TEAM_ROWS.filter((row) => row !== "viewer bookings.view") }) }, /: missing viewer bookings\.view\. Run its insert again \(O\.7b/],
    ["five rows, but not these five", { query: query({ teamRows: [...TEAM_ROWS.filter((row) => row !== "admin bookings.manage"), "editor bookings.manage"] }) }, /: missing admin bookings\.manage; not wanted: editor bookings\.manage\. Run its insert again and delete what is not wanted \(O\.7b/],
    ["a sixth row", { query: query({ teamRows: [...TEAM_ROWS, "editor bookings.view"] }) }, /: not wanted: editor bookings\.view\. Delete what is not wanted \(O\.7b/],
    ["a member without the second step", { query: query({ withoutStep: 1 }) }, /1 member who may handle bookings has no second step: .*O\.7e, docs\/TEAM_MFA\.md/],
    ["two members without it", { query: query({ withoutStep: 2 }) }, /2 members who may handle bookings have no second step/],
    ["a team on which nobody may handle bookings", { query: query({ members: 0 }) }, /Nobody on the team may handle bookings/],
    ["no Vault entry", { query: query({ vault: [] }) }, /Vault has no worker_origin and no worker_secret/],
    ["worker_env on the hosted project", { query: query({ vault: ["worker_origin", "worker_secret", "worker_env"] }) }, /Vault has worker_env/],
    ["a job that never ran", { query: query({ heartbeats: { "booking-calendars": { run: 2, ok: 2 } } }) }, /The bookings job never ran/],
    ["a job that never went well", { query: query({ heartbeats: { bookings: { run: 2, ok: null }, "booking-calendars": { run: 2, ok: 2 } } }) }, /runs but never went well/],
    ["the calendars never read well", { query: query({ heartbeats: { bookings: { run: 2, ok: 2 }, "booking-calendars": { run: 2, ok: null } } }) }, /The calendars job runs but never went well \(the System card/],
    ["an old heartbeat", { query: query({ heartbeats: { bookings: { run: 2, ok: 16 }, "booking-calendars": { run: 2, ok: 2 } } }) }, /last went well 16 min ago \(at most 15\): it runs, but not well/],
    ["a job nobody wakes any more", { query: query({ heartbeats: { bookings: { run: 2, ok: 2 }, "booking-calendars": { run: 46, ok: 46 } } }) }, /calendars job last went well 46 min ago \(at most 45\): nothing wakes it any more \(O\.7d/],
    ["an unknown time zone", { query: query({ zones: ["Mars/Base"] }) }, /1 zone differs: Mars\/Base/],
    ["an older function", { query: query({}, { booking_visitor_cancel: ["0".repeat(32)] }) }, /Migration .*: function booking_visitor_cancel is an older version\. Out of order: \d+ later files are there already/],
    ["bookings on, the site silent", { get: site({ bookings: true, lines: false }) }, /redeploy without the build cache/],
    ["the daily zone check red", { get: site({ bookings: true }), query: query({ heartbeats: { ...state().heartbeats, "bookings-parity": { run: 60, ok: 1500 } } }) }, /daily time zone check found a difference/],
    ["the daily zone check standing still", { get: site({ bookings: true }), query: query({ heartbeats: { ...state().heartbeats, "bookings-parity": { run: 49 * 60, ok: 49 * 60 } } }) }, /daily time zone check last ran 49 h ago \(at most 48\)/],
    ["an older version of the contract in the database", { query: query({ avvNewest: "2026-12-20" }) }, new RegExp(`newest version is 2026-12-20 in the database and ${AVV_NEWEST} in this checkout: run ${expected.versions.get(AVV_NEWEST) ?? "-"} once the live site shows the text \\(O\\.7b\\)`)],
    ["no version of the contract in the database", { query: query({ avvNewest: null }) }, /newest version is none in the database/],
    ["a newer version in the database than here", { query: query({ avvNewest: "2099-01-01" }) }, /newest version is 2099-01-01 in the database and .* in this checkout: merge and redeploy the text$/m],
    ["an older version of the contract on the site", { get: site({ version: "2026-12-20" }) }, new RegExp(`version on the live site is 2026-12-20 \\(/de/avv, /de/agb\\), in this checkout ${AVV_NEWEST}: merge and redeploy without the build cache \\(O\\.7g\\)`)],
    ["a contract on the site that names no version", { get: site({ version: "" }) }, /version on the live site is none \(\/de\/avv, \/de\/agb\)/],
    ["bookings on, the legal texts say they are not", { get: site({ bookings: true, notOpen: ["/de/agb", "/de/avv"] }) }, /The site says that bookings are not open yet \(\/de\/avv, \/de\/agb\): redeploy without the build cache/],
    ["texts the live site does not have", { get: site({ texts: [] }) }, /legal texts the live site does not show/],
  ])("is not ready (exit 1): %s", async (_name, ports, line) => {
    const { code, out, last } = await check(ports);
    expect(code).toBe(EXIT.notReady);
    expect(out).toMatch(line);
    expect(last).toMatch(/^not ready: 1 thing to fix$/);
  });

  it("says every cause at once, each on its own line", async () => {
    const { out, last } = await check({ query: query({ teamRows: [], members: 0, vault: [] }, {}, { admin_booking: { anon: true, service_role: false, authenticated: true } }) });
    for (const line of [/admin_booking is open to anon/, /missing .*viewer bookings\.view/, /Nobody on the team/, /Vault has no/]) expect(out).toMatch(line);
    expect(last).toBe("not ready: 4 things to fix");
  });

  it("shows no green line for what it could not see", async () => {
    // Without the functions there are no rights to judge: their migration is the thing to fix, and this line is no "ok".
    const gone = await check({ query: withoutTeam("admin_booking", "admin_booking_find") });
    expect(gone.code).toBe(EXIT.notReady);
    expect(gone.out).toMatch(/FIX .*20261225100000_booking_team\.sql \(O\.7b\): function admin_booking is missing/);
    expect(gone.out).toMatch(/^ {8}Who may call the team's booking functions was not judged: 2 of the 8 are missing/m);
    expect(gone.out).not.toMatch(/ok +The team can handle bookings/);
    // Files whose every part later ones replaced leave nothing to see: while something is missing, that is said.
    expect(gone.out).not.toContain("cannot be seen");
    const without = async (file: string) => {
      const made = [...expected.functions].find(([, from]) => from.file === file)?.[0] ?? "";
      return (await check({ query: query({}, { [made]: [] }) })).out;
    };
    expect(await without("20261220100000_bookings.sql")).toMatch(
      /^ {8}Whether 20261220110000_booking_engine\.sql and 20261221100000_booking_home\.sql were applied cannot be seen, since later files replaced all they made: apply each in its turn, before the later ones$/m,
    );
    expect(await without("20261220120000_booking_review.sql")).toMatch(
      /^ {8}Whether 20261221100000_booking_home\.sql was applied cannot be seen, since later files replaced all it made: apply it in its turn, before the later ones$/m,
    );
    // A database without the second step has nobody who could be counted.
    const old = await check({ query: query({ mfa: null, members: null, withoutStep: null }) });
    expect(old.code).toBe(EXIT.notReady);
    expect(old.out).toMatch(/^ {8}Who on the team can handle bookings was not judged/m);
    expect(old.out).not.toMatch(/Nobody on the team|ok +The team can handle bookings/);
    // A user who does not see every row judges nothing: an empty answer is not "none".
    const blind = await check({ query: query({ hidden: ["public.team_members"] }) });
    expect(blind).toMatchObject({ code: EXIT.unchecked, last: "not checked: this database user does not see every row of public.team_members, so nothing was judged" });
    expect(blind.out).not.toMatch(/^ok/m);
    // The daily comparison is not claimed before its first run.
    const young = await check({ get: site({ bookings: true }) });
    expect(young.code).toBe(EXIT.ready);
    expect(young.out).toMatch(/^ {8}The daily time zone check has not run yet/m);
  });

  it("leaves a late daily zone check to the job it runs in, while that one stands still", async () => {
    const late = { "bookings-parity": { run: 49 * 60, ok: 49 * 60 } };
    const { out, last } = await check({ get: site({ bookings: true }), query: query({ heartbeats: { ...late, bookings: { run: 49 * 60, ok: 49 * 60 }, "booking-calendars": { run: 2, ok: 2 } } }) });
    expect(out).toMatch(/^ {8}Whether the daily time zone check runs was not judged/m);
    expect(last).toBe("not ready: 1 thing to fix");
    // Before the flag only a rehearsal wrote it, and it does not run daily.
    expect((await check({ query: query({ heartbeats: { ...state().heartbeats, ...late } }) })).last).toBe("ready");
  });

  it.each(["/de", "/de/termin", "/de/hilfe", "/de/funktionen", "/de/datenschutz", "/de/agb", "/de/avv"])("says not checked (exit 2) when %s does not answer as a page", async (address) => {
    const answer = site({ bookings: true });
    const { code, out, last } = await check({ get: async (path) => (path === address ? { ...(await answer(path)), status: 500, html: "" } : answer(path)) });
    expect({ code, last }).toEqual({ code: EXIT.unchecked, last: `not checked: the site answered 500 for ${address}` });
    expect(out).not.toMatch(/^ok/m);
  });

  it("never says ready or not ready when something unexpected went wrong, and repeats nothing of it", async () => {
    const thrown = (error: Error) => check({ query: () => Promise.reject(error) });
    const { code, out } = await thrown(new TypeError(`cannot read ${TOKEN}`));
    expect(code).toBe(EXIT.unchecked);
    expect(out).toMatch(/not checked: something unexpected went wrong \(TypeError/);
    expect(out).not.toMatch(/sbp_|cannot read/);
    // Node puts a refused address into the error itself, password and all.
    const wrong = await check({ get: site({ project: "http://127.0.0.1:54321" }), query: undefined } as unknown as Ports, ["--local"], { LINKYO_LOCAL_DB_URL: "postgresql//postgres:hunter2@127.0.0.1/postgres" });
    expect(wrong.code).toBe(EXIT.unchecked);
    expect(wrong.out).not.toContain("hunter2");
    // A checkout without its migrations has nothing to compare with.
    expect((await check({ migrations: [] })).last).toBe("not checked: this checkout has no migrations (supabase/migrations)");
  });

  it("allows worker_env on the local stack only, and reads it there without a key", async () => {
    const local: Ports = { get: site({ project: "http://127.0.0.1:54321" }), query: query({ vault: ["worker_origin", "worker_secret", "worker_env"] }) };
    expect((await check(local, ["--local"], {})).code).toBe(EXIT.ready);
    // A local page that uses a hosted project is never read with --local.
    expect((await check({ ...local, get: site() }, ["--local"], {})).code).toBe(EXIT.unchecked);
  });
});

describe("the key", () => {
  it("is asked for when missing, refused on the command line, and never printed", async () => {
    expect(await check({}, undefined, {})).toMatchObject({ code: EXIT.unchecked, last: expect.stringContaining("SUPABASE_ACCESS_TOKEN") as string });
    for (const arg of [TOKEN, `--token=${TOKEN}`, "--password=hunter2-hunter2", "postgresql://postgres:hunter2-hunter2@db.example/postgres", "hunter2-hunter2"]) {
      const { code, out } = await check({}, ["--site=https://linkyo.example", arg]);
      expect(code, arg).toBe(EXIT.unchecked);
      expect(out).not.toMatch(/sbp_fc|hunter2/);
    }
    expect(redact(`Bearer ${TOKEN} postgresql://postgres:hunter2@db.example/postgres eyJhbGciOi.J9.x`)).toBe("Bearer … postgresql://…@db.example/postgres eyJ…");
  });

  it("goes to Supabase's read-only address in a header, once per statement, and an error's text is not repeated", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const answer = (status: number, body: unknown) => ((url: string, init?: RequestInit) => (calls.push({ url, init }), Promise.resolve(Response.json(body, { status })))) as typeof fetch;
    for (const status of [401, 403, 429, 500]) {
      const ports = { query: undefined, request: answer(status, { message: `no ${TOKEN}` }) } as unknown as Ports;
      const { code, out } = await check(ports);
      expect(code, String(status)).toBe(EXIT.unchecked);
      expect(out).toContain(String(status));
      expect(out).not.toContain("sbp_");
    }
    expect(calls).toHaveLength(4);
    // An answer that is no row of facts (a proxy's page, a changed API) is "not checked" too, and is not repeated.
    for (const answered of [new Response(`<p>${TOKEN}</p>`), Response.json([]), Response.json([{ facts: null }]), Response.json({ message: TOKEN })]) {
      const { code, out } = await check({ query: undefined, request: () => Promise.resolve(answered) } as unknown as Ports);
      expect(code).toBe(EXIT.unchecked);
      expect(out).toMatch(/not checked: Supabase's answer /);
      expect(out).not.toContain("sbp_");
    }
    for (const { url, init } of calls) {
      expect(url).toBe(`https://api.supabase.com/v1/projects/${REF}/database/query/read-only`);
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
      expect(init?.body).not.toContain("sbp_");
    }
  });
});

describe("what it reads", () => {
  it("asks only SELECTs that name every schema, and of Vault only three names", () => {
    const statements = [CATALOG_SQL, stateSql(catalog), zonesSql(["Europe/Berlin"], MIDNIGHT)];
    for (const sql of statements) {
      expect(sql).toMatch(/^(select|with)\b/);
      expect(sql.replace(/;\s*$/, "")).not.toContain(";");
      expect(sql).not.toMatch(/\b(insert|update|delete|create|alter|drop|grant|truncate|call|do)\b/i);
      // Of auth only whether a member's registered factor is still there: no address, no secret.
      expect(sql.replaceAll("auth.mfa_factors", "")).not.toMatch(/decrypted|\.secret\b|visitor_|auth\.|\bemail\b|public\.profiles|public\.bookings\b/);
      // Every table is named with its schema; the three without one are the statement's own.
      const tables = [...sql.replaceAll("extract(epoch from", "").matchAll(/\b(?:from|join) ([a-z_.]+)/g)].map((match) => match[1] ?? "");
      expect(tables.filter((table) => !table.includes(".") && !["known", "hours", "steps"].includes(table))).toEqual([]);
    }
    // Who may call the team's functions is asked of each of the eight the migration grants, and the rows it writes are five.
    const granted = files.find(([file]) => file.endsWith("_booking_team.sql"))?.[1] ?? "";
    for (const name of TEAM_FUNCTIONS) expect(CATALOG_SQL).toContain(`'${name}'`);
    // A missing one is a migration's line, so the check can never be ready without it.
    for (const name of TEAM_FUNCTIONS) expect(expected.functions.has(name), name).toBe(true);
    expect([...new Set([...granted.matchAll(/^create function public\.(admin_\w+)\(/gm)].map((match) => match[1]))].sort()).toEqual([...TEAM_FUNCTIONS].sort());
    const rows = [...granted.matchAll(/\('(owner|admin|editor|viewer)', '(bookings\.(?:view|manage))'\)/g)].map(([, role, permission]) => `${role ?? ""} ${permission ?? ""}`);
    expect(rows.sort()).toEqual([...TEAM_ROWS].sort());
    // Tables that are not there are not asked.
    const empty = stateSql({ functions: {}, tables: [], team: {}, cron: false, vault: false });
    for (const name of ["cron.job", "vault.secrets", "public.", "auth."]) expect(empty).not.toContain(name);
    // Every table it reads rows of is also asked whether this user sees all of them.
    const full = stateSql(catalog);
    const asked = [...(/'hidden'.*?array\[([^\]]*)\]/.exec(full)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((match) => match[1]);
    const read = [...full.matchAll(/\b(?:from|join) ((?:public|cron|vault|auth)\.[a-z_]+)/g)].map((match) => match[1]);
    expect([...new Set(read)].sort()).toEqual([...asked].sort());
  });

  it("takes the project from the live site's own policy", () => {
    expect(projectOrigin(page("", 200, HOSTED).headers)).toBe(HOSTED);
    expect(projectOrigin(page("").headers)).toBeNull();
    expect(projectRef(HOSTED)).toBe(REF);
    expect(projectRef("http://127.0.0.1:54321")).toBeNull();
    expect(readArguments(["--site=https://linkyo.example/de"])).toEqual({ local: false, site: "https://linkyo.example" });
    expect(readArguments(["--local"])).toEqual({ local: true, site: "http://localhost:3100" });
    for (const argv of [[], ["--site=http://linkyo.example"], ["--site=x"], ["--local", "--site=https://linkyo.example"], ["--site=http://localhost:3100"], ["--fix"]]) expect(() => readArguments(argv), argv.join(" ")).toThrow();
  });

  it("judges the jobs by the System card's limits and looks for lines the site really has", () => {
    expect([BOOKINGS_JOB_MINUTES, CALENDARS_JOB_MINUTES, PARITY_HOURS]).toEqual([LIMITS.bookingsJobMinutes, LIMITS.calendarsActMinutes, LIMITS.parityHours]);
    expect(HELP_ARTICLES.find((article) => article.slug === "buchungszeiten")).toMatchObject({ requires: "bookings" });
    expect(FEATURE_GROUP_IDS.bookings).toBe("terminbuchung");
    expect(SITE_LINES.map((line) => line.mark)).toEqual(['data-help-article="buchungszeiten"', 'id="terminbuchung"']);
  });

  it("finds a zone that differs", () => {
    const rows = zoneRows(zonesSql(["Europe/Berlin", "Asia/Dubai"], MIDNIGHT));
    expect(parityFailures(["Asia/Dubai", "Europe/Berlin"], rows, MIDNIGHT)).toEqual([]);
    expect(parityFailures(["Asia/Dubai"], { "Asia/Dubai": [{ at: MIDNIGHT, offset: 180 }] }, MIDNIGHT)[0]).toMatch(/^Asia\/Dubai: Node .* 240, Postgres .* 180$/);
  });
});

describe("the legal texts on bookings", () => {
  const texts = (privacy: string, terms: string) => `${privacy}\nexport function agb(options) {\n${terms}\n}\nexport function widerrufsbelehrung(site) {}`;
  const supplied: Record<string, string> = {
    "src/features/legal/texts.ts": texts("...bookingPrivacy(options.bookings === true),", "...bookingTerms(AVV_NEWEST),"),
    "src/features/legal/booking-privacy.ts": "export function bookingPrivacy(open) {}",
    "src/features/legal/booking-terms.ts": "export const bookingTerms = (version) => [];",
    "src/app/[locale]/(legal)/avv/page.tsx": "export default function Page() {}",
  };
  const [NO_AVV, NO_PRIVACY, NO_TERMS] = LEGAL_TEXTS.map((entry) => entry.missing);

  it("are all in this repository", () => {
    expect(legalSupply()).toEqual([]);
  });

  it("are complete once all of it is there, and each missing part is named", () => {
    expect(legalSupply((file) => supplied[file] ?? null)).toEqual([]);
    const without = (file: string, text: string | null) => legalSupply((name) => (name === file ? text : (supplied[name] ?? null)));
    expect(without("src/app/[locale]/(legal)/avv/page.tsx", null)).toEqual([NO_AVV]);
    expect(without("src/features/legal/booking-privacy.ts", null)).toEqual([NO_PRIVACY]);
    expect(without("src/features/legal/booking-terms.ts", null)).toEqual([NO_TERMS]);
    // A text that is written and not on its page is missing; one that is only imported is on no page.
    expect(without("src/features/legal/texts.ts", texts('import { bookingPrivacy } from "./booking-privacy";', "bookingTerms(AVV_NEWEST)"))).toEqual([NO_PRIVACY]);
    expect(without("src/features/legal/texts.ts", texts("bookingPrivacy(open)", ""))).toEqual([NO_TERMS]);
    expect(without("src/features/legal/texts.ts", texts("bookingPrivacy(open) bookingTerms(AVV_NEWEST)", ""))).toEqual([NO_TERMS]);
    // A file it cannot read, or cannot take apart any more, counts as missing, never as done.
    expect(without("src/features/legal/texts.ts", "bookingPrivacy(open) bookingTerms(AVV_NEWEST)")).toEqual([NO_PRIVACY, NO_TERMS]);
    expect(without("src/features/legal/texts.ts", null)).toEqual([NO_PRIVACY, NO_TERMS]);
  });

  it("are named in the same words as by the live site's judge, or a missing one would be told twice", () => {
    expect(legalSupply(() => null)).toEqual(LEGAL_TEXTS.map((entry) => entry.missing));
  });

  it("have their newest version taken from its own file, and none counts as none", () => {
    expect(newestAvv()).toBe(AVV_NEWEST);
    expect(newestAvv(() => null)).toBeNull();
    expect(newestAvv(() => "export const AVV_VERSIONS = [];")).toBeNull();
  });

  it("are a draft by the banner's real words, by an open mark, and by the marks of an older deployment", async () => {
    expect(de.legal.draft).toMatch(/^Entwurf: Dieser Text/);
    expect((await check({ get: site({ draft: true }) })).code).toBe(EXIT.waiting);
    const marked = (mark: string) => async (address: string) => {
      const answer = await site()(address);
      return address === "/de/agb" ? { ...answer, html: answer.html.replace("</main>", `<p>Ein Satz. ${mark}</p></main>`) } : answer;
    };
    for (const mark of [...Object.values(REVIEW), "[vom Anwalt zu prüfen]"]) expect((await check({ get: marked(mark) })).code, mark).toBe(EXIT.waiting);
    expect((await check({ get: marked("") })).code).toBe(EXIT.ready);
  });

  it("say that bookings are not open while they are off, and nothing is wrong with that", async () => {
    const { code, out } = await check({ get: site({ notOpen: LEGAL_TEXTS.map((entry) => entry.page) }) });
    expect(code).toBe(EXIT.ready);
    expect(out).not.toContain("not open yet");
  });
});
