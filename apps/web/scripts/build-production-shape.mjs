#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints what it does. */
/**
 * The production-shape build (programme phase G.7, SA-7): the app as production builds it today, into its own folder
 * (`.next-production`), so the e2e build in `.next` stays as it is.
 *
 *   node scripts/build-production-shape.mjs
 *   E2E_PRODUCTION_SHAPE=1 npx playwright test --project production-shape
 *
 * What makes it production-like: no `NEXT_PUBLIC_*` feature flag, no server switch that only tests set, Supabase
 * variables as production has them (production carries its hosted project's URL and publishable key, so its code runs
 * in real mode: /app asks for a sign-in; checked on the live site on 2026-12-20, docs/PROGRAMME.md SA-7), and Vercel's
 * own variables: `VERCEL=1`, which every production guard in the code reads (a loopback AI or ticket base,
 * `STRIPE_API_HOST`, the capture mail transport and a missing `AI_IP_SALT_SECRET` are refused there), and
 * `VERCEL_ENV=production`. The variables and secrets production has get dummy values (`PRODUCTION_SETTINGS`): the
 * Supabase address is a closed port on this machine (`http://127.0.0.1:9`, the discard port, where nothing listens), so
 * a page that asks the database meets a refused connection, as production would meet an outage, and nothing ever
 * reaches a real project. Analytics are on, as production has had them since 2026-11-25 (ADR 0081). Everything else
 * of the caller's environment passes through, so a variable forced on by hand (`FORCE=NEXT_PUBLIC_PAYMENTS=test,…`,
 * for checking that the spec catches it) reaches the build.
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

/**
 * Variables a production build does not have today (feature flags and switches only tests set), and the Supabase
 * variables the caller may hold for a local stack, which `PRODUCTION_SETTINGS` replaces with its dummies.
 */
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
  // Loading times (H3.2): off in production until the Datenschutz says it.
  /^LINKYO_WEB_VITALS$/,
  // The owner's release of the legal texts; a server may still have its former name.
  /^LEGAL_(RELEASED|REVIEWED)$/,
];

/**
 * What production has, as dummies (never a real value; production's own are set in Vercel):
 *
 * - The Supabase settings: real accounts are on (`supabaseEnabled`), as on production. The address is the discard port
 *   of this machine, where nothing listens, and the keys are well formed but belong to no project.
 * - The secrets the code's production guards need (ip-hash.ts refuses to run on Vercel without the salt), and the server
 *   key, which lets a route get past "no key" to the check that matters (POST /api/account/publish answers
 *   `unavailable` without the manual-publishing flag, and asks for a sign-in once it is there).
 * - `LINKYO_ANALYTICS=on`: production has had the cookie-free counter on since 2026-11-25 (ADR 0081); static pages read
 *   it while they are built.
 * - A maintenance secret, as production has once the owner's O.7 steps set one: the bookings job's 404 without the flag
 *   is then the flag's doing, not a missing secret's (B5 review F4).
 */
export const PRODUCTION_SETTINGS = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:9",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_productionShapeDummy_00000000",
  SUPABASE_SECRET_KEY: "sb_secret_productionShapeDummy_000000000000",
  AI_IP_SALT_SECRET: "production-shape-dummy-salt",
  LINKYO_ANALYTICS: "on",
  MAINTENANCE_SECRET: "production-shape-forced",
};

/** The build's and the server's environment: the caller's without the dropped variables, then production's settings and the forced ones. */
export function productionShapeEnv(env, forced = "") {
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !DROPPED.some((pattern) => pattern.test(name))));
  const shaped = { ...kept, ...PRODUCTION_SETTINGS, VERCEL: "1", VERCEL_ENV: "production", NEXT_DIST_DIR: PRODUCTION_SHAPE_DIR, NODE_ENV: "production" };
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
