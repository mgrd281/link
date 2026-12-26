import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { analyticsEnabled, readBookings, readBookingsLive, readErrorReports, readManualPublishing } from "./flags";

const ROOT = path.resolve(import.meta.dirname, "../../../..");

describe("the manual publishing flag", () => {
  it("is always on in the demo (no real accounts), whatever the variable says", () => {
    for (const value of [undefined, "", "0", "1", "on"]) expect(readManualPublishing(value, false), JSON.stringify(value)).toBe(true);
  });

  it("is on with real accounts only for exactly \"1\" (the migration is on the database)", () => {
    expect(readManualPublishing("1", true)).toBe(true);
    for (const value of [undefined, "", "0", "true", "on", "yes", " 1", "1 "]) expect(readManualPublishing(value, true), JSON.stringify(value)).toBe(false);
  });

  it("is listed in .env.example and turned on for CI's build with real accounts, which runs publishing-app's @real tests", () => {
    expect(readFileSync(path.join(ROOT, ".env.example"), "utf8")).toMatch(/^NEXT_PUBLIC_MANUAL_PUBLISHING=\s/m);
    const ci = readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const realBuild = ci.slice(ci.indexOf("name: Build with real accounts"), ci.indexOf("name: Route budgets (real accounts)"));
    expect(realBuild).toMatch(/NEXT_PUBLIC_MANUAL_PUBLISHING: "1"/);
  });
});

describe("the bookings flag (ADR 0110 §16)", () => {
  it("is on only for exactly \"1\"", () => {
    expect(readBookings("1")).toBe(true);
    for (const value of [undefined, "", "0", "true", "on", "yes", " 1", "1 ", "01"]) expect(readBookings(value), JSON.stringify(value)).toBe(false);
  });

  it("reads the same in demo and real mode: it takes no accounts argument, so the demo deployment never turns it on by itself", () => {
    expect(readBookings.length).toBe(1);
    const flags = readFileSync(path.join(ROOT, "apps/web/src/lib/flags.ts"), "utf8");
    expect(flags).toContain("export const bookingsEnabled: boolean = readBookings(process.env.NEXT_PUBLIC_BOOKINGS);");
  });

  it("is on for one CI job's build and its Playwright run of the pickers and Buchungen's demo specs, desktop and mobile; the main e2e job leaves it off", () => {
    const ci = readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const job = (name: string) => {
      const start = ci.search(new RegExp(`^  ${name}:$`, "m"));
      expect(start, name).toBeGreaterThan(-1);
      const next = ci.slice(start + 1).search(/^ {2}[\w-]+:$/m);
      return next === -1 ? ci.slice(start) : ci.slice(start, start + 1 + next);
    };
    const bookings = job("e2e-bookings");
    // At the job's level, so the build and the runner (the spec reads it too) both see it.
    expect(bookings).toMatch(/^ {4}env:\n {6}NEXT_PUBLIC_BOOKINGS: "1"$/m);
    expect(bookings).toMatch(/pnpm --filter @linkyo\/web\.\.\. build/);
    expect(bookings).toMatch(/playwright test [^\n]*e2e\/kit-v3-pickers-app\.spec\.ts[^\n]*--project desktop --project mobile/);
    // Buchungen with the demo's client: their tests skip without the flag, so no other job runs them (review of B4 and
    // B6, finding 20).
    for (const spec of ["bookings-setup-app", "bookings-dashboard-app", "bookings-calendars-app", "console-theme-app", "palette-app", "admin-bookings-app"]) {
      expect(bookings, spec).toMatch(new RegExp(`playwright test [^\\n]*e2e/${spec}\\.spec\\.ts[^\\n]*--project desktop --project mobile`));
    }
    expect(bookings).toContain('playwright test e2e/dashboard-polish.spec.ts --grep "Buchungen \\(|G\\.3: every /app address" --project desktop');
    expect(job("e2e")).not.toContain("NEXT_PUBLIC_BOOKINGS");
    expect(job("production-shape")).not.toContain("NEXT_PUBLIC_BOOKINGS");
    expect(job("real-e2e")).not.toContain("NEXT_PUBLIC_BOOKINGS");
  });

  it("is on, with real accounts and the guard's secrets, for the job that runs the booking specs against the local stack", () => {
    const ci = readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const start = ci.search(/^ {2}real-e2e-bookings:$/m);
    expect(start).toBeGreaterThan(-1);
    const next = ci.slice(start + 1).search(/^ {2}[\w-]+:$/m);
    const job = next === -1 ? ci.slice(start) : ci.slice(start, start + 1 + next);
    for (const name of ["NEXT_PUBLIC_BOOKINGS", "BOOKING_TOKEN_SECRET", "BOOKING_EMAIL_FROM", "MAINTENANCE_SECRET", "AI_IP_SALT_SECRET", "EMAIL_TRANSPORT"]) {
      expect(job, name).toMatch(new RegExp(`^ {6}${name}: \\S`, "m"));
    }
    expect(job).toMatch(/SUPABASE_SECRET_KEY=\$\(value SECRET_KEY\)/);
    expect(job).toContain('grep -rlF -- "$BOOKING_TOKEN_SECRET" apps/web/.next/static');
    expect(job).toMatch(/playwright test e2e\/bookings- e2e\/booking-flow-app e2e\/booking-manage-app e2e\/booking-withdraw-app e2e\/booking-action-real e2e\/creator-live-real --grep @real --project desktop/);
    // The visitor's flow, the manage page and the setup from the welcome flow once more on a phone (plan B4 items 1 and
    // 2, plan B6 items 3 and 7; review of B4 and B6, finding 19), the withdrawal (ADR 0143), Optionen › Kalender (plan B7) and the website's booking
    // lines (plan B8).
    expect(job).toMatch(/playwright test e2e\/booking-flow-app e2e\/booking-manage-app e2e\/booking-withdraw-app e2e\/bookings-setup-real-app e2e\/bookings-calendars-real-app e2e\/bookings-site-real-app --grep @real --project mobile/);
    // The launch check on a stack with bookings on (plan B8, O.7f) and the team's bookings behind the second step, alone:
    // they read and write the heartbeats and the team's switch.
    expect(job).toMatch(/playwright test e2e\/admin-system-real e2e\/launch-bookings-real e2e\/admin-bookings-global-real --grep @global --project desktop --workers=1/);
    // The calendar specs skip without the stand-in, and the server reads calendars from it on the port it listens on.
    expect(job).toMatch(/^ {6}E2E_MOCKS: 1$/m);
    const port = /^ {6}MOCK_CALENDAR_PORT: (\d+)$/m.exec(job)?.[1];
    expect(port).toBeDefined();
    expect(/^ {6}BOOKING_CALENDAR_TEST_PORT: (\d+)$/m.exec(job)?.[1]).toBe(port);
    // The block and the example flows need the flag only (plan B4 items 3 and 4).
    expect(job).toMatch(/playwright test e2e\/booking-block e2e\/booking-examples-app --project desktop --project mobile/);
    // SA-7's positive path: a server started with LINKYO_BOOKING_REMINDERS=on runs the "reminders on" tests, alone (B5
    // review F5: they skip without it, and no step set it).
    const step = /^ {6}- name: [^\n]*reminders on[^\n]*\n((?: {8}[^\n]*\n)+)/m.exec(job)?.[1] ?? "";
    expect(step).toMatch(/playwright test e2e\/bookings-dashboard-real-app --grep "reminders on" --project desktop --workers=1/);
    expect(step).toMatch(/^ {10}LINKYO_BOOKING_REMINDERS: "on"$/m);
  });

  it("is listed in .env.example and declared for the build task in turbo.json, as is the reminders' switch", () => {
    expect(readFileSync(path.join(ROOT, ".env.example"), "utf8")).toMatch(/^NEXT_PUBLIC_BOOKINGS=\s/m);
    const turbo = JSON.parse(readFileSync(path.join(ROOT, "turbo.json"), "utf8")) as { tasks: { build: { env: string[] } } };
    expect(turbo.tasks.build.env).toContain("NEXT_PUBLIC_BOOKINGS");
    // /hilfe is built once: its article on reminders is there or not by the switch the build sees, so a change of the switch
    // must not meet a cached build.
    expect(turbo.tasks.build.env).toContain("LINKYO_BOOKING_REMINDERS");
  });
});

describe("bookings live (siteState().bookings, ADR 0110 §16)", () => {
  it("needs real accounts, the flag and the bookings migration, all three", () => {
    expect(readBookingsLive(true, true, true)).toBe(true);
    for (const [accounts, flag, migrated] of [
      [false, true, true],
      [true, false, true],
      [true, true, false],
      [false, false, false],
    ] as const) {
      expect(readBookingsLive(accounts, flag, migrated), JSON.stringify({ accounts, flag, migrated })).toBe(false);
    }
  });
});

describe("the switch for failure reports (ADR 0128)", () => {
  it("is on only for exactly \"1\"", () => {
    expect(readErrorReports("1")).toBe(true);
    for (const value of [undefined, "", "0", "true", "on", "yes", " 1", "1 ", "01"]) expect(readErrorReports(value), JSON.stringify(value)).toBe(false);
  });

  it("is fixed at build time and takes no accounts argument: the demo with the flag has the listeners, and sends nothing", () => {
    expect(readErrorReports.length).toBe(1);
    const flags = readFileSync(path.join(ROOT, "apps/web/src/lib/flags.ts"), "utf8");
    expect(flags).toContain("export const errorReportsEnabled: boolean = readErrorReports(process.env.NEXT_PUBLIC_ERROR_REPORTS);");
  });

  it("is listed in .env.example, empty, and declared for the build task in turbo.json", () => {
    expect(readFileSync(path.join(ROOT, ".env.example"), "utf8")).toMatch(/^NEXT_PUBLIC_ERROR_REPORTS=\s/m);
    const turbo = JSON.parse(readFileSync(path.join(ROOT, "turbo.json"), "utf8")) as { tasks: { build: { env: string[] } } };
    expect(turbo.tasks.build.env).toContain("NEXT_PUBLIC_ERROR_REPORTS");
  });

  it("is on for the CI jobs that build and test the app, at the job's level, and never in the production shape", () => {
    const ci = readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const job = (name: string) => {
      const start = ci.search(new RegExp(`^  ${name}:$`, "m"));
      expect(start, name).toBeGreaterThan(-1);
      const next = ci.slice(start + 1).search(/^ {2}[\w-]+:$/m);
      return next === -1 ? ci.slice(start) : ci.slice(start, start + 1 + next);
    };
    for (const name of ["quality", "e2e", "e2e-bookings", "real-e2e", "real-e2e-bookings"]) {
      // The job's own `env:` block (six spaces), so the build and the test runner both see it.
      expect(job(name), name).toMatch(/^ {4}env:\n(?: {6}[^\n]*\n)*? {6}NEXT_PUBLIC_ERROR_REPORTS: "1"$/m);
    }
    expect(job("production-shape")).not.toContain("NEXT_PUBLIC_ERROR_REPORTS");
  });

  it("is forced on in the run that proves every row of the production shape can fail", () => {
    const forced = readFileSync(path.join(ROOT, "apps/web/scripts/check-production-shape-forced.mjs"), "utf8");
    expect(forced).toMatch(/^export const FORCED = \[[^\]]*"NEXT_PUBLIC_ERROR_REPORTS=1"/m);
  });
});

describe("the analytics switch", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is off unless LINKYO_ANALYTICS is exactly \"on\"", () => {
    vi.stubEnv("LINKYO_ANALYTICS", undefined);
    expect(analyticsEnabled()).toBe(false);
    for (const value of ["", "1", "true", "ON", "On", " on", "on ", "yes", "off"]) {
      vi.stubEnv("LINKYO_ANALYTICS", value);
      expect(analyticsEnabled(), JSON.stringify(value)).toBe(false);
    }
    vi.stubEnv("LINKYO_ANALYTICS", "on");
    expect(analyticsEnabled()).toBe(true);
  });

  it("is read on each call, so a server takes the value it was started with", () => {
    vi.stubEnv("LINKYO_ANALYTICS", "on");
    expect(analyticsEnabled()).toBe(true);
    vi.stubEnv("LINKYO_ANALYTICS", undefined);
    expect(analyticsEnabled()).toBe(false);
  });

  it("is a server variable: never NEXT_PUBLIC_, listed for Turborepo's strict env mode and in .env.example", () => {
    const flags = readFileSync(path.join(ROOT, "apps/web/src/lib/flags.ts"), "utf8");
    expect(flags).not.toMatch(/NEXT_PUBLIC_\w*ANALYTICS/);
    const turbo = JSON.parse(readFileSync(path.join(ROOT, "turbo.json"), "utf8")) as { tasks: { build: { env: string[] } } };
    expect(turbo.tasks.build.env).toContain("LINKYO_ANALYTICS");
    expect(readFileSync(path.join(ROOT, ".env.example"), "utf8")).toMatch(/^LINKYO_ANALYTICS=\s/m);
  });

  it("is on in the e2e web server only", () => {
    const config = readFileSync(path.join(ROOT, "apps/web/playwright.config.ts"), "utf8");
    expect(config).toContain('LINKYO_ANALYTICS: process.env.LINKYO_ANALYTICS ?? "on"');
    expect(readFileSync(path.join(ROOT, "apps/web/vercel.json"), "utf8")).not.toContain("LINKYO_ANALYTICS");
  });
});

describe("the loading-times switch", () => {
  afterEach(() => vi.unstubAllEnvs());

  /** `webVitalsEnabled` in a build with or without real accounts. */
  const load = async (accounts: boolean) => {
    vi.resetModules();
    vi.doMock("./supabase/config", () => ({ supabaseEnabled: accounts }));
    const flags = await import("./flags");
    vi.doUnmock("./supabase/config");
    return flags.webVitalsEnabled;
  };

  it("is on only for exactly \"on\", and only with real accounts", async () => {
    const [real, demo] = [await load(true), await load(false)];
    for (const value of [undefined, "", "1", "true", "ON", " on", "on ", "off"]) {
      vi.stubEnv("LINKYO_WEB_VITALS", value);
      expect(real(), JSON.stringify(value)).toBe(false);
    }
    vi.stubEnv("LINKYO_WEB_VITALS", "on");
    expect(real()).toBe(true);
    expect(demo()).toBe(false);
  });

  it("is a server variable: never NEXT_PUBLIC_, listed for Turborepo and in .env.example, named in no deployment", () => {
    const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
    expect(read("apps/web/src/lib/flags.ts")).not.toMatch(/NEXT_PUBLIC_\w*VITALS/);
    expect((JSON.parse(read("turbo.json")) as { tasks: { build: { env: string[] } } }).tasks.build.env).toContain("LINKYO_WEB_VITALS");
    expect(read(".env.example")).toMatch(/^LINKYO_WEB_VITALS=\s/m);
    expect(read("apps/web/vercel.json")).not.toContain("LINKYO_WEB_VITALS");
  });

  it("is on in CI's real-accounts job only, never in the production shape, and forced on where its rows must fail", () => {
    const ci = readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(ci.match(/LINKYO_WEB_VITALS/g)).toHaveLength(1);
    const real = ci.slice(ci.indexOf("\n  real-e2e:\n"));
    expect(real.slice(0, real.indexOf("    steps:"))).toContain('      LINKYO_WEB_VITALS: "on"\n');
    expect(readFileSync(path.join(ROOT, "apps/web/scripts/build-production-shape.mjs"), "utf8")).toContain("/^LINKYO_WEB_VITALS$/");
    expect(readFileSync(path.join(ROOT, "apps/web/scripts/check-production-shape-forced.mjs"), "utf8")).toMatch(/^export const FORCED = \[[^\]]*"LINKYO_WEB_VITALS=on"/m);
  });
});
