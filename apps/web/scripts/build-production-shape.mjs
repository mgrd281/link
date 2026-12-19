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
 * tests set, and `VERCEL_ENV=production`. Everything else of the caller's environment passes through, so a variable
 * forced on by hand (`FORCE=NEXT_PUBLIC_PAYMENTS=test,…`, for checking that the spec catches it) reaches the build.
 *
 * `next build` rewrites `next-env.d.ts` to name its build folder's route types; the file is put back afterwards, so the
 * tree stays clean and `pnpm typecheck` keeps reading `.next`.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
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
  /^LAUNCH$/,
  /^LEGAL_REVIEWED$/,
];

/** The build's environment: the caller's without the dropped variables, plus the forced ones and production's own. */
export function productionShapeEnv(env, forced = "") {
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !DROPPED.some((pattern) => pattern.test(name))));
  for (const pair of forced.split(",").filter(Boolean)) {
    const at = pair.indexOf("=");
    if (at > 0) kept[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return { ...kept, VERCEL_ENV: "production", NEXT_DIST_DIR: PRODUCTION_SHAPE_DIR, NODE_ENV: "production" };
}

function main() {
  const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
  const nextEnv = join(appDir, "next-env.d.ts");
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
