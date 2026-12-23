import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { CHANGED_ROW, compareBackup, compareLines, csvLines, entries, JOBS_STOPPED, LOSSES, STOP_JOBS, summary, wholeList } from "../../scripts/restore-drill.mjs";

/**
 * The restore drill (docs/BACKUPS.md). The drill itself needs the local stack and runs by hand (`pnpm db:drill`); here
 * are its pure parts, its page, and what it does when something goes wrong, with a stand-in for `docker`.
 */
const ROOT = path.resolve(import.meta.dirname, "../../../..");
const SCRIPT = path.join(ROOT, "apps/web/scripts/restore-drill.mjs");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

/** One line of each kind, as restore-check.sql sorts them, without the last one that counts them. */
const LINES = [
  "bucket|media|public=t|limit=5242880|types=image/webp",
  "counter|public.order_number_seq|41",
  "event trigger|pgrst_ddl_watch|ddl_command_end|on|extensions.pgrst_ddl_watch",
  "extension|pg_cron|1.6.4|pg_catalog",
  "function|public.public_page(handle text)|definer=t|owner=postgres|aa",
  "job|linkyo-ai-cleanup|*/5 * * * *|postgres|postgres|ab|t",
  "migration|20261119100000|bb",
  "policy|public.sites|own site|SELECT|permissive|cc",
  "publication|supabase_realtime|t t t t|",
  "role|anon|inherit -1|member of none",
  "rows|public.sites|12",
  "schema|public|owner=pg_database_owner|rights=ee",
  "sequence|public.order_number_seq|owner=postgres|1 1 999999 1 f 1|rights=ff",
  "setting|anon|a1",
  "table|public.sites|owner=postgres|rls=t|force=f|columns=8 a2|constraints=4 a3|indexes=1 a4|rights=dd",
  "trigger|auth.users|on_auth_user_created|on|a5",
  "type|public.team_role|owner admin editor viewer",
  "view|vault.decrypted_secrets|owner=supabase_admin|a6|rights=a7",
];
const counted = (lines: string[]) => [...lines, `whole|${lines.length}`];
const without = (kind: string) => LINES.filter((line) => !line.startsWith(`${kind}|`));
const changed = (kind: string, from: string, to: string) => LINES.map((line) => (line.startsWith(`${kind}|`) ? line.replace(from, to) : line));
/** The heading pg_restore writes above each entry of a dump, and what follows it. */
const entry = (name: string, text: string) => `--\n-- ${name}\n--\n\n${text}\n\n`;
const SITES = "Name: sites; Type: TABLE DATA; Schema: public; Owner: postgres";
const DUMP = `\\restrict abc\n${entry("Name: orders amount_positive; Type: CHECK CONSTRAINT; Schema: public; Owner: postgres", "CHECK ((amount > 0))")}${entry(`Data for ${SITES}`, "ana\t(a b)")}\\unrestrict abc\n`;

describe("compareLines", () => {
  it("finds nothing in an equal copy, whatever the order", () => {
    expect(compareLines(LINES, LINES.toReversed())).toEqual({ missing: [], extra: [] });
  });

  it("names a lost row, policy, function and migration, a stopped job and a changed migration", () => {
    expect(compareLines(LINES, changed("rows", "|12", "|11"))).toEqual({ missing: ["rows|public.sites|12"], extra: ["rows|public.sites|11"] });
    for (const kind of ["policy", "function", "migration"]) {
      expect(compareLines(LINES, without(kind)), kind).toEqual({ missing: LINES.filter((line) => line.startsWith(kind)), extra: [] });
    }
    expect(compareLines(LINES, changed("job", "ab|t", "ab|f")).extra).toEqual(["job|linkyo-ai-cleanup|*/5 * * * *|postgres|postgres|ab|f"]);
    expect(compareLines(LINES, changed("migration", "|bb", "|b0")).extra).toEqual(["migration|20261119100000|b0"]);
  });

  it("names what only the copy has", () => {
    expect(compareLines(without("policy"), LINES)).toEqual({ missing: [], extra: ["policy|public.sites|own site|SELECT|permissive|cc"] });
  });
});

describe("summary and wholeList", () => {
  it("counts each kind", () => {
    expect(summary(["job|linkyo-ai-cleanup|t", "job|linkyo-booking-tick|t", "rows|public.sites|3"])).toEqual({ job: 2, rows: 1 });
  });

  it("takes the last line at its word and leaves it out, and refuses a list with one line too few", () => {
    expect(wholeList(counted(LINES))).toEqual(LINES);
    expect(wholeList(counted(without("migration")))).toEqual(without("migration"));
    expect(wholeList([])).toBeUndefined();
    expect(wholeList(["whole|0"])).toBeUndefined();
    expect(wholeList(LINES)).toBeUndefined();
    for (const index of LINES.keys()) expect(wholeList(counted(LINES).toSpliced(index, 1)), LINES[index]).toBeUndefined();
  });
});

describe("entries of a dump", () => {
  it("gives each entry a line with its name and a checksum, and never what stands in it", () => {
    const lines = entries(DUMP);
    expect(lines.map((line) => line.split("|")[1])).toEqual(["the database", "orders amount_positive; Type: CHECK CONSTRAINT; Schema: public; Owner: postgres", "sites; Type: TABLE DATA; Schema: public; Owner: postgres"]);
    expect(lines.join("\n")).not.toContain("ana");
  });

  it("sees one changed row, even if only a bracket or a space moved", () => {
    for (const [from, to] of [["ana", "ben"], ["(a b)", "(ab)"], ["(a b)", "a b"]] as const) {
      expect(compareLines(entries(DUMP), entries(DUMP.replace(from, to))).missing, `${from} ${to}`).toHaveLength(1);
    }
  });

  it("does not mind pg_dump's random marks, nor the brackets Postgres writes differently after a restore", () => {
    expect(entries(DUMP.replaceAll("restrict abc", "restrict xyz").replace("((amount > 0))", "(amount > 0)"))).toEqual(entries(DUMP));
    expect(compareLines(entries(DUMP), entries(DUMP.replace("amount > 0", "amount > 1"))).missing).toHaveLength(1);
  });
});

describe("a real backup", () => {
  it("reads the SQL editor's CSV: its heading, quoted lines, a mark at the start and Windows line ends", () => {
    expect(csvLines('\uFEFFline\r\nbucket|media|public=t\r\n"function|f(a text, b ""char"")|definer=f|x"\r\n')).toEqual(["bucket|media|public=t", 'function|f(a text, b "char")|definer=f|x']);
  });

  const stopped = changed("job", "ab|t", "ab|f");

  it("lets the numbers of rows, the counters and stopped jobs differ, and nothing else", () => {
    const copy = stopped.map((line) => line.replace("rows|public.sites|12", "rows|public.sites|0").replace("seq|41", "seq|unused"));
    expect(compareBackup(LINES, copy)).toEqual({
      numbers: [
        { name: "public.order_number_seq", before: "41", after: "unused" },
        { name: "public.sites", before: "12", after: "0" },
      ],
      running: [],
      missing: [],
      extra: [],
    });
    for (const kind of LINES.map((line) => line.split("|")[0] ?? "").filter((name) => !["rows", "counter"].includes(name))) {
      expect(compareBackup(LINES, copy.filter((line) => !line.startsWith(`${kind}|`))).missing, kind).toHaveLength(1);
    }
    expect(compareBackup(LINES, copy.map((line) => line.replace("rights=dd", "rights=ee"))).missing).toHaveLength(1);
  });

  it("names the jobs that still run in the copy", () => {
    expect(compareBackup(LINES, LINES)).toEqual({ numbers: [], running: ["linkyo-ai-cleanup"], missing: [], extra: [] });
    expect(compareBackup(stopped, stopped).running).toEqual([]);
  });
});

describe("the script", () => {
  const text = read("apps/web/scripts/restore-drill.mjs");

  it("knows no host but this machine and reads no settings", () => {
    expect([...text.matchAll(/"-h", "([^"]+)"/g)].map((match) => match[1])).toSatisfy((hosts: string[]) => hosts.length > 0 && hosts.every((host) => host === "127.0.0.1"));
    expect(text).not.toMatch(/https?:\/\/|supabase\.(co|com)|process\.env|\.env\b/);
  });

  /** The kinds of line restore-check.sql writes. */
  const kinds = [...read("apps/web/scripts/restore-check.sql").matchAll(/format\('([a-z ]+)\|/g)].map((match) => match[1] ?? "");

  it("tries its comparison with at least one loss for every kind of line, the last one aside", () => {
    expect(kinds).toEqual(expect.arrayContaining(["rows", "counter", "table", "schema", "setting", "trigger", "publication", "whole"]));
    expect(new Set(LOSSES.flatMap((loss) => loss.kinds))).toEqual(new Set(kinds.filter((kind) => kind !== "whole")));
  });

  it("can try a job that somebody had stopped before", () => {
    expect(LOSSES.find(({ what }) => what === "a stopped job")?.sql).toContain("set active = not active");
  });
});

describe("the page docs/BACKUPS.md", () => {
  const page = read("docs/BACKUPS.md");

  it("names the command, the query and the last run with its date and minutes", () => {
    expect(page).toContain("pnpm db:drill");
    expect(page).toContain("apps/web/scripts/restore-drill.mjs");
    expect(page).toContain("apps/web/scripts/restore-check.sql");
    expect(page).toMatch(/^\| \d{4}-\d{2}-\d{2} \| \d+(\.\d+)? minutes .*\| \d+ lines and \d+ entries equal, \d+ checks green \|$/m);
  });

  it("names what a copy by hand leaves behind: every trigger of ours on Supabase's own tables", () => {
    const folder = path.join(ROOT, "supabase/migrations");
    const triggers = readdirSync(folder).flatMap((file) => [...readFileSync(path.join(folder, file), "utf8").matchAll(/create (?:or replace )?trigger (\w+)[^;]*?\son (?:auth|storage)\./gi)].map((match) => match[1] ?? ""));
    expect(triggers).toContain("on_auth_user_created");
    for (const trigger of triggers) {
      expect(page).toContain(`CREATE OR REPLACE TRIGGER "${trigger}"`); // taken from the fourth file
      expect(page).toContain(`where tgname = '${trigger}'`); // and looked for afterwards
    }
    expect(page).toMatch(/db dump .*-f managed\.sql --schema auth,storage/);
  });

  it("leads to the harmless Restore button, and says how to recognise the other one", () => {
    for (const words of ["Restore to new project", "Available Backups", "Restore to a new project from a backup", "Restore from backup", "This action cannot be undone"]) expect(page).toContain(words);
  });

  it("takes a backup from before a mistake, and deletes that copy of real people's data too", () => {
    const line = page.split("\n").find((text) => text.startsWith("| Some entries were deleted or changed by mistake"));
    expect(line).toContain("from before the mistake");
    expect(line).toMatch(/delete the new project the same day/i);
  });

  it("stops the jobs with the statements the drill runs", () => {
    const statements = [...page.matchAll(/```sql\n([\s\S]*?)```/g)].map((match) => match[1]?.trim());
    expect(statements).toEqual(expect.arrayContaining([STOP_JOBS, JOBS_STOPPED]));
  });

  it("says plainly that there is no backup and no copy of the files", () => {
    expect(page).toContain("There is no backup of the live database.");
    expect(page).toContain("There is no copy of the files either");
  });

  it("links only to files that exist", () => {
    const links = [...page.matchAll(/\]\((?!https?:|#)([^)#]+)/g)].map((match) => match[1] ?? "");
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(existsSync(path.join(ROOT, "docs", link)), link).toBe(true);
  });
});

describe("a run", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "restore-drill-test-"));
  const file = (name: string) => path.join(folder, name);
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  beforeEach(() => {
    for (const name of ["moved", "again", "gone", ...dumps()]) rmSync(file(name), { recursive: true, force: true });
    writeFileSync(file("calls"), "");
  });

  const DRIFTED = `${without("policy").join("\n")}\npolicy|public.sites|another|SELECT|permissive|cc\n`;
  writeFileSync(file("lines"), `${counted(LINES).join("\n")}\n`);
  writeFileSync(file("less"), `${DRIFTED}whole|${LINES.length}\n`);
  // What the comparison says after each loss: the lines of its kind are others.
  writeFileSync(file("losses"), LOSSES.map(({ kinds }) => `${counted(LINES.map((line) => (kinds.includes(line.split("|")[0] ?? "") ? `${line}?` : line))).join("\n")}\n`).join(""));
  writeFileSync(file("unnoticed"), `${counted(LINES).join("\n")}\n`.repeat(LOSSES.length));
  const [name = "", rest = ""] = CHANGED_ROW.entry.split(/(?=; Type)/);
  const dumped = DUMP + entry(`Data for Name: ${name}${rest}`, "20261230110000\trate_limits");
  writeFileSync(file("dump"), dumped);
  writeFileSync(file("dump-row"), dumped.replace("rate_limits", "rate_limits."));
  writeFileSync(file("dump-other"), dumped.replace("ana", "ben"));

  // Answers like docker and writes down every call. CASE says what goes wrong.
  writeFileSync(
    file("docker"),
    `#!/bin/sh
cd "${folder}"
echo "$*" >> calls
no() { echo "$1" >&2; exit 1; }
case "$*" in
  "ps "*) [ "$CASE" = left ] && echo "linkyo-restore-1-2   # Up 3 hours"; exit 0 ;;
  "inspect "*supabase_db_linkyo)
    [ "$CASE" = off ] && no "Error: No such object: supabase_db_linkyo"
    [ "$CASE" = unreachable ] && no "Cannot connect to the Docker daemon at tcp://127.0.0.1:1. Is the docker daemon running?"
    echo "true image:1" ;;
  "inspect "*) [ -e gone ] && no "Error: No such object: copy"; echo true ;;
  "logs "*) [ "$CASE" = slow ] || echo "PostgreSQL init process complete" ;;
  "rm "*) [ "$CASE" = stuck ] && no "Error response from daemon: device busy"; [ "$CASE" = slow ] && sleep 0.4; echo "removed" >> calls ;;
  *"pg_restore --create -f - /tmp/database.dump") cat dump ;;
  *"pg_restore --create -f - /tmp/again.dump")
    if [ "$CASE" = other ]; then cat dump-other; elif [ -e again ]; then cat dump-row; else cat dump; touch again; fi ;;
  *pg_restore*) [ "$CASE" = refuse ] && no "pg_restore: error: no"; [ "$CASE" = died ] && { touch gone; exit 137; }; exit 0 ;;
  *supabase_db_linkyo*"-f -") cat > /dev/null; if [ "$CASE" = moved ] && [ -e moved ]; then cat less; else cat lines; touch moved; fi ;;
  *"create extension"*) cat > /dev/null; echo "ok 1 - fine"; echo "1..1" ;;
  *alter_job*) echo; echo t ;;
  *linkyo-restore-*"-d postgres"*"-f -")
    if [ "$(grep -c '^begin;$')" -gt 0 ]; then if [ "$CASE" = blind ]; then cat unnoticed; else cat losses; fi
    elif [ "$CASE" = less ]; then cat less; else cat lines; fi ;;
  *"-f -") cat > /dev/null ;;
esac
`,
  );
  chmodSync(file("docker"), 0o755);

  const env = (situation: string) => ({ NODE_ENV: "test" as const, PATH: `${folder}:/usr/bin:/bin`, TMPDIR: folder, CASE: situation });
  const called = () => readFileSync(file("calls"), "utf8").trim().split("\n");
  const drill = (situation: string, ...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: env(situation) });
    return { status, stdout, stderr, calls: called() };
  };
  const removed = (calls: string[]) => calls.filter((call) => /^rm -f -v linkyo-restore-\d+-\d+$/.test(call)).length;
  /** The folder with the dump: it holds everything the local database holds. */
  const dumps = () => readdirSync(folder).filter((entry) => entry.startsWith("linkyo-restore-"));
  /** What the drill may do to the stack: look at it, and ask it questions in sessions that cannot write. */
  const onlyRead = (calls: string[]) =>
    calls.filter((call) => call.includes("supabase_db_linkyo")).every((call) => call.startsWith("inspect ") || (call.startsWith("exec ") && call.includes("default_transaction_read_only=on")));

  it("ends well when the copy is whole, having only read the stack, and leaves nothing", () => {
    const { status, stdout, stderr, calls } = drill("fine");
    expect(stderr).toBe("");
    expect(status).toBe(0);
    expect(stdout).toContain("The copy is complete");
    expect(stdout).toMatch(new RegExp(`\\| ${LINES.length} lines and 4 entries equal, 1 checks green \\|`));
    expect(removed(calls)).toBe(1);
    expect(onlyRead(calls)).toBe(true);
    expect(dumps()).toEqual([]);
  });

  it("says so in one sentence when the local stack is not running, and starts nothing", () => {
    const { status, stderr, calls } = drill("off");
    expect(status).toBe(1);
    expect(stderr).toContain("the local stack is not running (no container supabase_db_linkyo). Start it with: pnpm db:start");
    expect(calls).toHaveLength(1);
  });

  it("lets docker speak for itself when docker cannot be reached", () => {
    const { status, stderr, calls } = drill("unreachable");
    expect(status).toBe(1);
    expect(stderr).toContain("Cannot connect to the Docker daemon at tcp://127.0.0.1:1");
    expect(stderr).not.toContain("pnpm db:start");
    expect(calls).toHaveLength(1);
  });

  it("removes its container and the dump after an error", () => {
    const { status, stderr, calls } = drill("refuse");
    expect(status).toBe(1);
    expect(stderr).toContain("pg_restore failed (1)");
    expect(removed(calls)).toBe(1);
    expect(onlyRead(calls)).toBe(true);
    expect(dumps()).toEqual([]);
  });

  // `pnpm db:drill | head`, and a log on a disk that is full: node must not end before it has cleaned up.
  it.for([
    ["nobody reads its output any more", "| true", true],
    ["its output is on a full disk", "> /dev/full", existsSync("/dev/full")],
  ] as const)("removes its container and the dump when %s", ([, end, possible], { skip }) => {
    skip(!possible, "no /dev/full on this system");
    const { stderr } = spawnSync("/bin/sh", ["-c", `"${process.execPath}" "${SCRIPT}" ${end}`], { encoding: "utf8", env: env("fine") });
    expect(stderr).toMatch(/restore-drill: stopped, the output cannot be written \((EPIPE|ENOSPC)\)/);
    expect(removed(called())).toBe(1);
    expect(dumps()).toEqual([]);
  });

  it("finishes the removal when Ctrl+C is pressed twice", async () => {
    // A terminal sends Ctrl+C to the whole group: the drill and every program it started.
    const child = spawn(process.execPath, [SCRIPT], { env: env("slow"), detached: true, stdio: "ignore" });
    const ended = new Promise((resolve) => child.on("close", resolve));
    await vi.waitUntil(() => called().some((call) => call.startsWith("logs ")), { timeout: 10_000 });
    process.kill(-(child.pid ?? 0), "SIGINT");
    await vi.waitUntil(() => removed(called()) === 1, { timeout: 10_000 });
    process.kill(-(child.pid ?? 0), "SIGINT");
    expect(await ended).toBe(1);
    expect(called()).toContain("removed");
    expect(dumps()).toEqual([]);
  });

  it("says how to remove the copy by hand when docker cannot", () => {
    const { status, stderr } = drill("stuck");
    expect(status).toBe(1);
    expect(stderr).toMatch(/The copy could not be removed.* docker rm -f -v linkyo-restore-\d+-\d+\n/);
    expect(stderr).toContain("device busy");
  });

  it("names what a killed run left behind", () => {
    expect(drill("left").stdout).toContain("  docker rm -f -v linkyo-restore-1-2   # Up 3 hours\n");
  });

  it("leaves the copy with --keep, and says so only while it is there", () => {
    const kept = drill("fine", "--keep");
    expect(kept.stdout).toContain("The copy still runs.");
    expect(removed(kept.calls)).toBe(0);
    const died = drill("died", "--keep");
    expect(died.status).toBe(1);
    expect(died.stdout).not.toContain("still runs");
  });

  it("prints both sides of a difference and ends with 1", () => {
    const { status, stderr, calls } = drill("less");
    expect(status).toBe(1);
    expect(stderr).toContain("only in the original: policy|public.sites|own site|SELECT|permissive|cc");
    expect(stderr).toContain("only in the copy:     policy|public.sites|another|SELECT|permissive|cc");
    expect(removed(calls)).toBe(1);
  });

  it("names the table when only the content of a row differs, and not the content", () => {
    const { status, stderr } = drill("other");
    expect(status).toBe(1);
    expect(stderr).toContain("a dump of the copy differs from the dump it was made from");
    expect(stderr).toContain("only in the copy:     entry|sites; Type: TABLE DATA; Schema: public; Owner: postgres|");
    expect(stderr).not.toMatch(/\bana\b|\bben\b/);
  });

  it("does not blame the copy when somebody used the stack meanwhile", () => {
    const { status, stderr, calls } = drill("moved");
    expect(status).toBe(1);
    expect(stderr).toContain("the local stack changed while it was copied");
    expect(removed(calls)).toBe(1);
  });

  it("fails when its own comparison notices nothing", () => {
    // The stand-in's copy stays whole whatever is taken from it, as a comparison would see it that looks at nothing.
    const { status, stderr, calls } = drill("blind");
    expect(status).toBe(1);
    expect(stderr).toContain("the comparison is blind: a lost row in the copy should change rows, it changed nothing");
    expect(removed(calls)).toBe(1);
    expect(onlyRead(calls)).toBe(true);
  });

  it("takes no address and no other argument", () => {
    const { status, stderr, calls } = drill("off", "postgresql://db.example.com/postgres");
    expect(status).toBe(1);
    expect(stderr).toContain("usage: restore-drill.mjs");
    expect(calls).toEqual([""]);
  });

  it("compares two files, and refuses one that the SQL editor cut off or that comes from the wrong project", () => {
    writeFileSync(file("original.csv"), `line\n${counted(LINES).join("\n")}\n`);
    writeFileSync(file("copy.csv"), `line\n${counted(changed("job", "ab|t", "ab|f")).join("\n").replace("sites|12", "sites|0")}\n`);
    writeFileSync(file("cut.csv"), `line\n${LINES.slice(0, 5).join("\n")}\n`);
    const equal = drill("off", "--compare", file("original.csv"), file("copy.csv"));
    expect(equal.status).toBe(0);
    expect(equal.stdout).toContain("public.sites: 12 in the original, 0 in the copy  <- EMPTY");
    expect(equal.stdout).toContain("What stands in the rows is not in");
    const cut = drill("off", "--compare", file("cut.csv"), file("cut.csv"));
    expect(cut.status).toBe(1);
    expect(cut.stderr).toContain('is not the whole answer (5 lines). Choose "No limit"');
    const twice = drill("off", "--compare", file("original.csv"), file("original.csv"));
    expect(twice.status).toBe(1);
    expect(twice.stderr).toContain("1 jobs run in the copy: linkyo-ai-cleanup.");
    expect(twice.stderr).toContain("from the live project?");
    expect(twice.stdout).not.toContain("equal");
    expect(twice.calls).toEqual([""]);
  });
});
