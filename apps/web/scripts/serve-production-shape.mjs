#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints what it does. */
/**
 * Serves the production-shape build (programme phase G.7, SA-7) on the port given (default 3100), with the same
 * environment it was built with (scripts/build-production-shape.mjs `productionShapeEnv`): Playwright merges the
 * runner's own environment into a web server's, so a test switch in the shell (`ANTHROPIC_BASE_URL`, `STRIPE_API_HOST`,
 * `E2E_*`) would otherwise reach the "production" server. Production's settings come with it (dummy Supabase
 * variables, analytics on, `PRODUCTION_SETTINGS`). Refuses to start while apps/web holds a `.env*` file.
 *
 *   node scripts/serve-production-shape.mjs 3100
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { assertNoEnvFiles, productionShapeEnv } from "./build-production-shape.mjs";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
assertNoEnvFiles(appDir);
const port = process.argv[2] ?? "3100";
const env = productionShapeEnv(process.env, process.env.FORCE ?? "");
console.log(`Serving the production-shape build on port ${port}`);
const server = spawn("npx", ["next", "start", "-p", port], { cwd: appDir, env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 1));
