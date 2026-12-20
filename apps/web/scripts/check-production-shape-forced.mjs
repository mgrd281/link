#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints what it does. */
/**
 * The production-shape suite must fail when a test flag is forced on (programme phase G.7's acceptance): this builds
 * the production shape with payments (test mode), manual publishing and bookings on, and with Supabase variables (real
 * accounts), runs e2e/production-shape.spec.ts against it and checks that every row fails except the one that only
 * checks the server runs the build. A row that passes here guards nothing.
 *
 *   node scripts/check-production-shape-forced.mjs            # build, then run
 *   node scripts/check-production-shape-forced.mjs --no-build # run against the forced build already in .next-production
 *
 * It overwrites `.next-production`: build the plain shape again afterwards (scripts/build-production-shape.mjs).
 * Playwright's own settings apply (PW_CHROMIUM_PATH, PORT); retries are off, a row must fail the first time.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The flags production does not have today, forced on, with real accounts (a local stack's address, nothing runs there).
 * Bookings (ADR 0110) are forced on too, with the transport their build guard asks for once accounts are real
 * (features/bookings/build-guard.ts): no row of the spec checks them yet, because no booking screen exists (programme B1
 * built only foundations); the phases that add booking screens add their rows, and this run then proves those rows fail.
 */
export const FORCED = [
  "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=production-shape-forced",
  "NEXT_PUBLIC_PAYMENTS=test",
  "NEXT_PUBLIC_MANUAL_PUBLISHING=1",
  "NEXT_PUBLIC_BOOKINGS=1",
  "EMAIL_TRANSPORT=tem",
].join(",");

/** The one test that passes on any production-shape build: it only checks the server runs it. */
const ALWAYS = "the server runs the production-shape build";

/** Every test of a Playwright JSON report, with its first result's status and the first line of its error. */
function outcomes(report) {
  const found = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const result = test.results?.[0];
        found.push({ title: spec.title, status: result?.status ?? "skipped", error: (result?.error?.message ?? "").split("\n")[0] ?? "" });
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const suite of report.suites ?? []) walk(suite);
  return found;
}

function main() {
  const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
  const env = { ...process.env, FORCE: FORCED };
  if (!process.argv.includes("--no-build")) {
    const built = spawnSync("node", ["scripts/build-production-shape.mjs"], { cwd: appDir, env, stdio: "inherit" });
    if (built.status !== 0) throw new Error("the forced production-shape build failed");
  }
  const dir = mkdtempSync(join(tmpdir(), "production-shape-forced-"));
  const file = join(dir, "report.json");
  try {
    spawnSync("npx", ["playwright", "test", "--project", "production-shape", "--retries=0", "--reporter=json"], {
      cwd: appDir,
      env: { ...env, E2E_PRODUCTION_SHAPE: "1", PLAYWRIGHT_JSON_OUTPUT_NAME: file },
      stdio: ["ignore", "ignore", "inherit"],
    });
    const results = outcomes(JSON.parse(readFileSync(file, "utf8")));
    const passing = results.filter((row) => row.status === "passed" && row.title !== ALWAYS);
    const failed = results.filter((row) => row.status !== "passed");
    for (const row of failed) console.log(`fails as it should: ${row.title} (${row.error.replaceAll("\u001b", "").replace(/\[[\d;]*m/g, "").slice(0, 120)})`);
    console.log(`\n${String(failed.length)} of ${String(results.length)} rows fail with ${FORCED}`);
    const always = results.find((row) => row.title === ALWAYS);
    if (results.length < 2 || always?.status !== "passed") {
      console.error(`The run did not work (${String(results.length)} tests; "${ALWAYS}": ${always?.status ?? "missing"}).`);
      process.exitCode = 1;
    } else if (passing.length > 0) {
      console.error(`\nThese rows pass with the flags forced on, so they guard nothing:\n${passing.map((row) => `  ${row.title}`).join("\n")}`);
      process.exitCode = 1;
    } else {
      console.log("Every row but the build check catches the forced flags.");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
