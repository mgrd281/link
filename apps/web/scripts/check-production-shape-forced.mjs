#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints what it does. */
/**
 * The production-shape suite must fail when a test flag is forced on (programme phase G.7's acceptance): this builds
 * the production shape with payments (test mode), manual publishing and bookings on, and with Supabase variables (real
 * accounts), runs e2e/production-shape.spec.ts against it and checks that every row fails except the one that only
 * checks the server runs the build. A row that passes here guards nothing.
 *
 * First it proves the bookings build guard (features/bookings/build-guard.ts) stops a production build that has the
 * bookings flag but no real accounts: that build must fail before it compiles anything, naming the reason.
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
 * Bookings (ADR 0110) are forced on too, with what their build guard asks for once accounts are real
 * (features/bookings/build-guard.ts): the transport, and dummies of the secrets a production build must have (the
 * token secret of at least 32 bytes, the maintenance secret, the sender, Scaleway's three values for "tem"; the service
 * key and the salt come from PRODUCTION_SECRETS). Never a real value. The spec's booking rows are D2.2's pickers on
 * /design (ADR 0127) and B3's addresses and routes; the phases that add booking screens add theirs, and this run proves
 * each of them fails.
 */
export const FORCED = [
  "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=production-shape-forced",
  "NEXT_PUBLIC_PAYMENTS=test",
  "NEXT_PUBLIC_MANUAL_PUBLISHING=1",
  "NEXT_PUBLIC_BOOKINGS=1",
  "EMAIL_TRANSPORT=tem",
  "BOOKING_TOKEN_SECRET=production-shape-forced-booking-secret-of-48-bytes",
  "MAINTENANCE_SECRET=production-shape-forced",
  "BOOKING_EMAIL_FROM=termine@production-shape.invalid",
  "SCW_SECRET_KEY=production-shape-forced",
  "SCW_PROJECT_ID=production-shape-forced",
  "SCW_REGION=fr-par",
].join(",");

/** Bookings without real accounts: the guard refuses a production build with only the flag. */
export const FLAG_WITHOUT_ACCOUNTS = "NEXT_PUBLIC_BOOKINGS=1";
/** What the guard's refusal says (features/bookings/build-guard.ts). */
const GUARD_REFUSAL = /NEXT_PUBLIC_BOOKINGS=1 in a production build needs real accounts/;

/** Builds the production shape with only the bookings flag and expects the guard to stop it. */
function bookingsGuardStopsBuild(appDir) {
  const built = spawnSync("node", ["scripts/build-production-shape.mjs"], { cwd: appDir, env: { ...process.env, FORCE: FLAG_WITHOUT_ACCOUNTS }, encoding: "utf8" });
  const said = `${built.stdout ?? ""}${built.stderr ?? ""}`;
  if (built.status === 0 || !GUARD_REFUSAL.test(said)) {
    console.error(`A production build with ${FLAG_WITHOUT_ACCOUNTS} and no accounts must fail at the bookings guard; it ended with ${String(built.status)}:\n${said.slice(-2000)}`);
    return false;
  }
  console.log(`The bookings guard stops a production build with ${FLAG_WITHOUT_ACCOUNTS} and no accounts (exit ${String(built.status)}).`);
  return true;
}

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
    if (!bookingsGuardStopsBuild(appDir)) {
      process.exitCode = 1;
      return;
    }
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
