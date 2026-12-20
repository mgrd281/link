#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints what it does. */
/**
 * The production-shape build (programme phase G.7, SA-7): the app as production builds it today, into its own folder
 * (`.next-production`), so the e2e build in `.next` stays as it is.
 *
 *   node scripts/build-production-shape.mjs
 *   E2E_PRODUCTION_SHAPE=1 npx playwright test --project production-shape
 *
 * What makes it production-like: no `NEXT_PUBLIC_*` feature flag and no Supabase variable (production is a demo
 * deployment until the owner's go-live steps, docs/PROGRAMME.md "How to read this plan"), no server switch that only
 * tests set, and Vercel's own variables: `VERCEL=1`, which every production guard in the code reads (a loopback AI or
 * ticket base, `STRIPE_API_HOST`, the capture mail transport and a missing `AI_IP_SALT_SECRET` are refused there), and
 * `VERCEL_ENV=production`. The secrets production has get dummy values (`PRODUCTION_SECRETS`). Everything else of the
 * caller's environment passes through, so a variable forced on by hand (`FORCE=NEXT_PUBLIC_PAYMENTS=test,…`, for
 * checking that the spec catches it) reaches the build.
 *
 * The same environment serves the build (scripts/serve-production-shape.mjs): Playwright merges its own environment
 * into a web server's, so the server filters it again rather than trusting what reached it. `next build` and
 * `next start` also fill unset variables from `.env*` files; a production-shape run refuses to start while one exists
 * in apps/web (`.env.example` aside).
 *
 * `next build` rewrites `next-env.d.ts` to name its build folder's route types; the file is put back afterwards, so the
 * tree stays clean and `pnpm typecheck` keeps reading `.next`.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const PRODUCTION_SHAPE_DIR = ".next-production";

/** Variables a production build does not have today: feature flags, accounts, and switches only tests set. */
export const DROPPED = [
  /^NEXT_PUBLIC_(?!SITE_URL$|CREATOR_DOMAIN$)/,
  /^SUPABASE_/,
  /^STRIPE_/,
  /^ANTHROPIC_/,
  /^AI_/,
  /^TICKETMASTER_/,
  /^EMAIL_/,
  /^E2E_/,
  /^MAINTENANCE_SECRET$/,
  /^CRON_SECRET$/,
  // The booking secrets (ADR 0110 §16): production gets them with the owner's bookings step, not before.
  /^BOOKING_/,
  /^LAUNCH$/,
  /^LEGAL_REVIEWED$/,
];

/**
 * Secrets production has, as dummies: the code's production guards need them (ip-hash.ts refuses to run on Vercel
 * without the salt), and the server key lets a route get past "no key" to the check that matters (POST
 * /api/account/publish answers `unavailable` without real accounts or the build flag, and asks for a sign-in once both
 * are there). Never a real value; production's own are set in Vercel.
 */
export const PRODUCTION_SECRETS = {
  AI_IP_SALT_SECRET: "production-shape-dummy-salt",
  SUPABASE_SECRET_KEY: "production-shape-dummy-key",
};

/** The build's and the server's environment: the caller's without the dropped variables, then production's own and the forced ones. */
export function productionShapeEnv(env, forced = "") {
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !DROPPED.some((pattern) => pattern.test(name))));
  const shaped = { ...kept, ...PRODUCTION_SECRETS, VERCEL: "1", VERCEL_ENV: "production", NEXT_DIST_DIR: PRODUCTION_SHAPE_DIR, NODE_ENV: "production" };
  for (const pair of forced.split(",").filter(Boolean)) {
    const at = pair.indexOf("=");
    if (at > 0) shaped[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return shaped;
}

/** The `.env*` files in `dir` that Next would read (`.env.example` is documentation, never read). */
export function envFiles(dir) {
  return readdirSync(dir).filter((name) => /^\.env(?:\..+)?$/.test(name) && name !== ".env.example");
}

/** Throws while apps/web holds a `.env*` file: Next would fill dropped variables from it. */
export function assertNoEnvFiles(appDir) {
  const found = envFiles(appDir);
  if (found.length > 0) {
    throw new Error(`Production shape: ${found.join(", ")} in apps/web would refill dropped variables (next build and next start read them). Move it away for this run.`);
  }
}

function main() {
  const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
  const nextEnv = join(appDir, "next-env.d.ts");
  assertNoEnvFiles(appDir);
  const before = readFileSync(nextEnv, "utf8");
  const env = productionShapeEnv(process.env, process.env.FORCE ?? "");
  const forced = (process.env.FORCE ?? "").split(",").filter(Boolean);
  console.log(`Production-shape build into ${PRODUCTION_SHAPE_DIR}${forced.length ? ` (forced on: ${forced.join(", ")})` : ""}`);
  try {
    const result = spawnSync("npx", ["next", "build"], { cwd: appDir, env, stdio: "inherit" });
    process.exitCode = result.status ?? 1;
  } finally {
    writeFileSync(nextEnv, before);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
