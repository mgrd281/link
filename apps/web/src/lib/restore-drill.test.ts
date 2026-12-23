import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { compareBackup, compareLines, csvLines, isWhole, JOBS_STOPPED, LOSSES, STOP_JOBS, summary } from "../../scripts/restore-drill.mjs";

/**
 * The restore drill (docs/BACKUPS.md). The drill itself needs the local stack and runs by hand (`pnpm db:drill`); here
 * are its pure parts, its page, and what it does when something goes wrong, with a stand-in for `docker`.
 */
const ROOT = path.resolve(import.meta.dirname, "../../../..");
const SCRIPT = path.join(ROOT, "apps/web/scripts/restore-drill.mjs");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const LINES = [
  "bucket|media|public=t",
  "extension|pg_cron|1.6.4",
  "function|public_page(handle text)|definer=t|aa",
  "job|linkyo-ai-cleanup|*/5 * * * *|t",
  "migration|20261119100000|bb",
  "policy|public.sites|own site|SELECT|cc",
  "rows|public.sites|12",
  "table|public.sites|rls=t|force=f|columns=8|constraints=4|indexes=1|triggers=2|rights=dd",
];
const without = (kind: string) => LINES.filter((line) => !line.startsWith(`${kind}|`));
const changed = (kind: string, from: string, to: string) => LINES.map((line) => (line.startsWith(`${kind}|`) ? line.replace(from, to) : line));

describe("compareLines", () => {
  it("finds nothing in an equal copy, whatever the order", () => {
    expect(compareLines(LINES, LINES.toReversed())).toEqual({ missing: [], extra: [] });
  });

  it("names a lost row, policy, function and migration, a stopped job and a changed migration", () => {
    expect(compareLines(LINES, changed("rows", "|12", "|11"))).toEqual({ missing: ["rows|public.sites|12"], extra: ["rows|public.sites|11"] });
    for (const kind of ["policy", "function", "migration"]) {
      expect(compareLines(LINES, without(kind)), kind).toEqual({ missing: LINES.filter((line) => line.startsWith(kind)), extra: [] });
    }
    expect(compareLines(LINES, changed("job", "|t", "|f")).extra).toEqual(["job|linkyo-ai-cleanup|*/5 * * * *|f"]);
    expect(compareLines(LINES, changed("migration", "|bb", "|b0")).extra).toEqual(["migration|20261119100000|b0"]);
  });

  it("names what only the copy has", () => {
    expect(compareLines(without("policy"), LINES)).toEqual({ missing: [], extra: ["policy|public.sites|own site|SELECT|cc"] });
  });
});

describe("summary and isWhole", () => {
  it("counts each kind", () => {
    expect(summary([...LINES, "job|linkyo-booking-tick|* * * * *|t"])).toEqual({ bucket: 1, extension: 1, function: 1, job: 2, migration: 1, policy: 1, rows: 1, table: 1 });
  });

  it("refuses a list that was cut off, and takes a database without a list of migrations", () => {
    expect(isWhole(LINES)).toBe(true);
    expect(isWhole(without("migration"))).toBe(true);
    expect(isWhole([])).toBe(false);
    expect(isWhole(LINES.slice(0, 5))).toBe(false);
    // Cut in the middle of the tables, which come last: their rows are all there.
    expect(isWhole(["rows|public.profiles|3", ...LINES])).toBe(false);
  });
});

describe("a real backup", () => {
  it("reads the SQL editor's CSV: its heading, quoted lines, a mark at the start and Windows line ends", () => {
    expect(csvLines('\uFEFFline\r\nbucket|media|public=t\r\n"function|f(a text, b ""char"")|definer=f|x"\r\n')).toEqual(["bucket|media|public=t", 'function|f(a text, b "char")|definer=f|x']);
  });

  it("lets the numbers of rows and stopped jobs differ, and nothing else", () => {
    const copy = changed("job", "|t", "|f").map((line) => line.replace("rows|public.sites|12", "rows|public.sites|0"));
    expect(compareBackup(LINES, copy)).toEqual({ rows: [{ table: "public.sites", before: "12", after: "0" }], missing: [], extra: [] });
    expect(compareBackup(LINES, copy.filter((line) => !line.startsWith("policy|"))).missing).toEqual(["policy|public.sites|own site|SELECT|cc"]);
    expect(compareBackup(LINES, copy.filter((line) => !line.startsWith("job|"))).missing).toEqual(["job|linkyo-ai-cleanup|*/5 * * * *"]);
    expect(compareBackup(LINES, copy.map((line) => line.replace("rights=dd", "rights=ee"))).missing).toHaveLength(1);
  });
});

describe("the script", () => {
  const text = read("apps/web/scripts/restore-drill.mjs");

  it("knows no host but this machine and reads no settings", () => {
    expect([...text.matchAll(/"-h", "([^"]+)"/g)].map((match) => match[1])).toSatisfy((hosts: string[]) => hosts.length > 0 && hosts.every((host) => host === "127.0.0.1"));
    expect(text).not.toMatch(/https?:\/\/|supabase\.(co|com)|process\.env|\.env\b/);
  });

  it("tries its comparison with every loss the page names", () => {
    expect(LOSSES.map(({ what }) => what)).toEqual(expect.arrayContaining(["a lost row", "a lost policy", "a lost function", "a stopped job", "a changed migration"]));
  });
});

describe("the page docs/BACKUPS.md", () => {
  const page = read("docs/BACKUPS.md");

  it("names the command, the query and the last run with its date and minutes", () => {
    expect(page).toContain("pnpm db:drill");
    expect(page).toContain("apps/web/scripts/restore-drill.mjs");
    expect(page).toContain("apps/web/scripts/restore-check.sql");
    expect(page).toMatch(/^\| \d{4}-\d{2}-\d{2} \| \d+(\.\d+)? minutes .*\| \d+ lines equal, \d+ checks green \|$/m);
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

describe("when something goes wrong", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "restore-drill-test-"));
  const file = (name: string) => path.join(folder, name);
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  beforeEach(() => writeFileSync(file("calls"), ""));

  // Answers like docker and writes down every call. CASE says what goes wrong.
  writeFileSync(
    file("docker"),
    `#!/bin/sh
echo "$*" >> "${file("calls")}"
case "$*" in
  inspect*) [ "$CASE" = off ] && { echo "no such container" >&2; exit 1; }; echo "true image:1" ;;
  logs*) echo "PostgreSQL init process complete" ;;
  *pg_restore*) [ "$CASE" = refuse ] && { echo "pg_restore: error: no" >&2; exit 1; }; exit 0 ;;
  *supabase_db_linkyo*"-f -") cat > /dev/null; if [ "$CASE" = moved ] && [ -e "${file("moved")}" ]; then cat "${file("less")}"; else cat "${file("lines")}"; touch "${file("moved")}"; fi ;;
  *linkyo-restore-*"-d postgres"*"-f -") cat > /dev/null; if [ "$CASE" = less ]; then cat "${file("less")}"; else cat "${file("lines")}"; fi ;;
  *linkyo-restore-*"-f -") cat > /dev/null ;;
esac
`,
  );
  chmodSync(file("docker"), 0o755);
  writeFileSync(file("lines"), `${LINES.join("\n")}\n`);
  writeFileSync(file("less"), `${without("policy").join("\n")}\npolicy|public.sites|another|SELECT|cc\n`);

  const drill = (situation: string, ...args: string[]) => {
    rmSync(file("moved"), { force: true });
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], {
      encoding: "utf8",
      env: { NODE_ENV: "test", PATH: `${folder}:/usr/bin:/bin`, TMPDIR: folder, CASE: situation },
    });
    return { status, stdout, stderr, calls: readFileSync(file("calls"), "utf8").trim().split("\n") };
  };
  const removed = (calls: string[]) => calls.filter((call) => /^rm -f -v linkyo-restore-\d+-\d+$/.test(call)).length;
  /** What the drill may do to the stack: look at it, and ask it questions in sessions that cannot write. */
  const onlyRead = (calls: string[]) =>
    calls.filter((call) => call.includes("supabase_db_linkyo")).every((call) => call.startsWith("inspect ") || (call.startsWith("exec ") && call.includes("default_transaction_read_only=on")));

  it("says so in one sentence when the local stack is not running, and starts nothing", () => {
    const { status, stderr, calls } = drill("off");
    expect(status).toBe(1);
    expect(stderr).toContain("the local stack is not running (no container supabase_db_linkyo). Start it with: pnpm db:start");
    expect(calls).toHaveLength(1);
  });

  it("removes its container and the dump after an error", () => {
    const { status, stderr, calls } = drill("refuse");
    expect(status).toBe(1);
    expect(stderr).toContain("pg_restore failed (1)");
    expect(removed(calls)).toBe(1);
    expect(onlyRead(calls)).toBe(true);
    expect(existsSync(file("moved"))).toBe(true);
    expect(spawnSync("ls", [folder], { encoding: "utf8" }).stdout).not.toContain("linkyo-restore-");
  });

  it("prints both sides of a difference and ends with 1", () => {
    const { status, stderr, calls } = drill("less");
    expect(status).toBe(1);
    expect(stderr).toContain("only in the original: policy|public.sites|own site|SELECT|cc");
    expect(stderr).toContain("only in the copy:     policy|public.sites|another|SELECT|cc");
    expect(removed(calls)).toBe(1);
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

  it("compares two files, and refuses one that the SQL editor cut off", () => {
    writeFileSync(file("original.csv"), `line\n${LINES.join("\n")}\n`);
    writeFileSync(file("copy.csv"), `line\n${changed("rows", "|12", "|0").join("\n")}\n`);
    writeFileSync(file("cut.csv"), `line\n${LINES.slice(0, 5).join("\n")}\n`);
    const equal = drill("off", "--compare", file("original.csv"), file("copy.csv"));
    expect(equal.status).toBe(0);
    expect(equal.stdout).toContain("public.sites: 12 in the original, 0 in the copy  <- EMPTY");
    const cut = drill("off", "--compare", file("cut.csv"), file("cut.csv"));
    expect(cut.status).toBe(1);
    expect(cut.stderr).toContain('is not the whole answer (5 lines). Choose "No limit"');
    expect(cut.calls).toEqual([""]);
  });
});
