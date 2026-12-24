#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints what it does. */
/**
 * The production-shape suite must fail when a test flag is forced on (programme phase G.7's acceptance): this builds
 * the production shape (real accounts on, as on production, with dummy Supabase settings that point at nothing) with
 * payments (test mode), manual publishing, failure reports, loading times and bookings on, runs e2e/production-shape.spec.ts against
 * it and checks that every row fails except the one that only checks the server runs the build. A row that passes here
 * guards nothing.
 *
 * First it proves the bookings build guard (features/bookings/build-guard.ts) stops a production build that has the
 * bookings flag without what bookings need with real accounts: with the flag alone (no transport that sends mail), and
 * with the flag and everything else but the token secret. Each build must fail before it compiles anything, naming
 * the reason.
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
 * What bookings ask for with real accounts, as dummies (features/bookings/build-guard.ts): the transport, the token
 * secret of at least 32 bytes, the maintenance secret, the sender and Scaleway's three values for "tem"; the service
 * key and the salt come from PRODUCTION_SETTINGS. Never a real value.
 */
const BOOKINGS_READY = [
  "NEXT_PUBLIC_BOOKINGS=1",
  "EMAIL_TRANSPORT=tem",
  "MAINTENANCE_SECRET=production-shape-forced",
  "BOOKING_EMAIL_FROM=termine@production-shape.invalid",
  "SCW_SECRET_KEY=production-shape-forced",
  "SCW_PROJECT_ID=production-shape-forced",
  "SCW_REGION=fr-par",
];
const TOKEN_SECRET = "BOOKING_TOKEN_SECRET=production-shape-forced-booking-secret-of-48-bytes";

/**
 * The flags production does not have today, forced on (the shape's real accounts stay as they are). The spec's booking
 * rows are D2.2's pickers on /design (ADR 0127) and B3's routes; the phases that add booking screens add theirs, and
 * this run proves each of them fails.
 */
export const FORCED = ["NEXT_PUBLIC_PAYMENTS=test", "NEXT_PUBLIC_MANUAL_PUBLISHING=1", "NEXT_PUBLIC_ERROR_REPORTS=1", "LINKYO_WEB_VITALS=on", ...BOOKINGS_READY, TOKEN_SECRET].join(",");

/** Builds the guard must stop, with what its refusal says. */
export const GUARD_STOPS = [
  { forced: "NEXT_PUBLIC_BOOKINGS=1", says: /NEXT_PUBLIC_BOOKINGS=1 with real accounts needs EMAIL_TRANSPORT=tem .*not unset/, what: "the flag alone (no transport that sends mail)" },
  { forced: BOOKINGS_READY.join(","), says: /NEXT_PUBLIC_BOOKINGS=1 with real accounts needs BOOKING_TOKEN_SECRET \(ADR 0110 §16\)/, what: "the flag and all it needs but the token secret" },
];

/** Builds the production shape with each of `GUARD_STOPS` and expects the guard to stop it. */
function bookingsGuardStopsBuilds(appDir) {
  for (const stop of GUARD_STOPS) {
    const built = spawnSync("node", ["scripts/build-production-shape.mjs"], { cwd: appDir, env: { ...process.env, FORCE: stop.forced }, encoding: "utf8" });
    const said = `${built.stdout ?? ""}${built.stderr ?? ""}`;
    if (built.status === 0 || !stop.says.test(said)) {
      console.error(`A production build with ${stop.what} must fail at the bookings guard; it ended with ${String(built.status)}:\n${said.slice(-2000)}`);
      return false;
    }
    console.log(`The bookings guard stops a production build with ${stop.what} (exit ${String(built.status)}).`);
  }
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
    if (!bookingsGuardStopsBuilds(appDir)) {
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
