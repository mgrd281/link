import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PORT ?? 3100);
/**
 * The production-shape run (programme phase G.7): `E2E_PRODUCTION_SHAPE=1` serves the build in `.next-production`
 * (scripts/build-production-shape.mjs) the way production runs it, and adds the `production-shape` project; every
 * other run serves `.next` and leaves e2e/production-shape.spec.ts out.
 */
const PRODUCTION_SHAPE = process.env.E2E_PRODUCTION_SHAPE === "1";
/**
 * `E2E_OTHER_BROWSERS=1` adds Safari's and Firefox' engines, for the spec of the enforced policy alone
 * (.github/workflows/browsers.yml installs them). Their launch options are their own: PW_CHROMIUM_PATH names a Chromium.
 */
const OTHER_BROWSERS = process.env.E2E_OTHER_BROWSERS === "1";
const otherEngine = (name: string, device: string) => ({ name, testMatch: /csp-enforced-app\.spec/, use: { ...devices[device], launchOptions: {} } });

/**
 * E2E + accessibility + visual review. Runs against the production build (`next start`).
 * In this dev container the preinstalled Chromium is used via PW_CHROMIUM_PATH; CI installs its own.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /(review|production-shape)\.spec/ },
    // The mobile project runs the specs whose name ends in one of these (`*-app.spec.ts` for a new spec that needs a
    // phone); the rest run once, in desktop, with the viewport each test sets.
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /(a11y|app|admin|templates|stars|search|try-phone|referral-signup)\.spec/ },
    ...(OTHER_BROWSERS ? [otherEngine("webkit", "Desktop Safari"), otherEngine("webkit-phone", "iPhone 15"), otherEngine("firefox", "Desktop Firefox")] : []),
    { name: "review", testMatch: /review\.spec/, use: { ...devices["Desktop Chrome"] } },
    ...(PRODUCTION_SHAPE ? [{ name: "production-shape", testMatch: /production-shape\.spec/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }] : []),
  ],
  webServer: [
    {
      // The production-shape run serves its own build through a script that gives the server the build's environment
      // (scripts/serve-production-shape.mjs): Playwright merges this runner's environment into the server's, test
      // switches included, and the script takes them out again.
      command: PRODUCTION_SHAPE ? `node scripts/serve-production-shape.mjs ${String(PORT)}` : `pnpm exec next start -p ${String(PORT)}`,
      url: `http://localhost:${PORT}/en`,
      // Never test a server another worktree started: reuse only when a developer asks for it.
      reuseExistingServer: process.env.PW_REUSE_SERVER === "1",
      timeout: 120_000,
      // Cookie-free analytics is on in tests (lib/flags.ts); production leaves it unset, so it is off.
      // A run that checks the off state sets LINKYO_ANALYTICS=off itself. The fan list (ADR 0122) likewise: on in
      // tests, but it only takes sign-ups with real accounts and e-mail that goes out (EMAIL_TRANSPORT=capture). The
      // same for AI assistants over MCP (ADR 0126).
      // The production-shape server's environment is the script's own (analytics on, as production has had since
      // 2026-11-25, ADR 0081; VERCEL=1 and VERCEL_ENV=production; dummy Supabase settings and secrets).
      env: PRODUCTION_SHAPE
        ? {}
        : {
            LINKYO_ANALYTICS: process.env.LINKYO_ANALYTICS ?? "on",
            LINKYO_FANS: process.env.LINKYO_FANS ?? "on",
            LINKYO_MCP: process.env.LINKYO_MCP ?? "on",
          },
    },
    // The specs of e2e/stub/specs.json (E2E_STUB=1, a build of their own: e2e/stub-app.spec.ts) talk to the stand-in for
    // Supabase. One that was started by hand on this port is taken.
    ...(process.env.E2E_STUB === "1"
      ? [{ command: "node e2e/stub/supabase-stub.mjs", url: `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}/health`, reuseExistingServer: true }]
      : []),
    // Real-mode runs (E2E_MOCKS=1) also start the local mock APIs (e2e/mocks/server.mjs).
    ...(process.env.E2E_MOCKS === "1"
      ? [{ command: "node e2e/mocks/server.mjs", url: `http://127.0.0.1:${process.env.MOCK_ANTHROPIC_PORT ?? "54399"}/health`, reuseExistingServer: false }]
      : []),
  ],
});
