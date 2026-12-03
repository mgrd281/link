import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Vercel Cron entries in apps/web/vercel.json (ADR 0097, ADR 0099). Vercel calls each `path` with GET and
 * `Authorization: Bearer <CRON_SECRET>`, and only on production deployments.
 *
 * On the Hobby plan every entry must run at most once a day, or Vercel fails the whole deployment
 * (not only the job), and it may run a daily job at any minute of its hour. The live project's plan is
 * not recorded anywhere, so it counts as Hobby until the founder confirms Pro; then, and only then,
 * PLAN becomes "pro", with a note in ADR 0097. Anything more frequent than daily runs through pg_cron
 * and `worker_call` instead (build plan I-4, I-11).
 */
type Plan = "hobby" | "pro";
const PLAN: Plan = "hobby";

const WEB = path.resolve(import.meta.dirname, "../../..");

interface CronEntry {
  path?: unknown;
  schedule?: unknown;
}

/** The route file a cron path lands on, or null when there is none. */
type ReadRoute = (cronPath: string) => string | null;

const readRoute: ReadRoute = (cronPath) => {
  try {
    return readFileSync(path.join(WEB, "src/app", cronPath, "route.ts"), "utf8");
  } catch {
    return null;
  }
};

/** A plain route address: no query, no dynamic segment, no trailing slash. */
const ROUTE_PATH = /^(?:\/[a-z0-9-]+)+$/;
const INTEGER = /^\d+$/;

/** A route's code without its comments, so a word in a comment counts for nothing (`https://` in a string stays). */
const codeOf = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
/**
 * Every way a route module can export GET: `export async function GET`, `export function GET`, `export const GET =`
 * and an export list that names GET (`export { GET }`, `export { handler as GET }`, also re-exported `from`).
 */
const EXPORTS_GET = /^\s*export\s+(?:(?:async\s+)?function\s+GET\b|(?:const|let|var)\s+GET\b|\{(?:[^}]*,)?\s*(?:[\w$]+\s+as\s+)?GET\s*(?:,[^}]*)?\})/m;
/** A call of the shared check, not only its import. */
const CALLS_CHECK = /\bmaintenanceAllowed\s*\(/;

/** What is wrong with the `crons` of a vercel.json under a plan; [] when nothing is. */
function cronProblems(config: unknown, plan: Plan, read: ReadRoute = readRoute): string[] {
  const crons = typeof config === "object" && config !== null && "crons" in config ? config.crons : [];
  if (!Array.isArray(crons)) return ["crons is not a list"];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of (crons as unknown[]).entries()) {
    const entry = (typeof raw === "object" && raw !== null ? raw : {}) as CronEntry;
    const where = `crons[${String(index)}]`;
    if (typeof entry.path !== "string" || !ROUTE_PATH.test(entry.path)) {
      problems.push(`${where}: path is not a plain route address`);
      continue;
    }
    if (typeof entry.schedule !== "string") {
      problems.push(`${where} ${entry.path}: no schedule`);
      continue;
    }
    const { path: cronPath, schedule } = entry;
    const key = `${cronPath} ${schedule}`;
    if (seen.has(key)) problems.push(`${where} ${key}: listed twice`);
    seen.add(key);

    const route = read(cronPath);
    if (route === null) problems.push(`${where} ${cronPath}: no src/app${cronPath}/route.ts`);
    else {
      const code = codeOf(route);
      if (!EXPORTS_GET.test(code)) problems.push(`${where} ${cronPath}: the route has no GET (Vercel Cron calls GET)`);
      if (!CALLS_CHECK.test(code)) problems.push(`${where} ${cronPath}: the route does not check CRON_SECRET through maintenanceAllowed`);
    }

    const fields = schedule.trim().split(/\s+/);
    if (fields.length !== 5) {
      problems.push(`${where} ${key}: a schedule has five fields`);
      continue;
    }
    if (plan === "hobby") {
      const [minute = "", hour = ""] = fields;
      const daily = INTEGER.test(minute) && Number(minute) <= 59 && INTEGER.test(hour) && Number(hour) <= 23;
      if (!daily) problems.push(`${where} ${key}: on Hobby a job runs at most once a day (one minute, one hour)`);
    }
  }
  return problems;
}

const IMPORT = 'import { maintenanceAllowed } from "@/lib/server/maintenance";\n';
const HANDLER = "async function handler(request: Request) {\n  if (!maintenanceAllowed(request)) return new Response(null, { status: 404 });\n  return Response.json({ ok: true });\n}\n";
const GOOD_ROUTE = `${IMPORT}${HANDLER}export async function GET(request: Request) {\n  return handler(request);\n}\n`;
const fixtureRoutes: Record<string, string> = {
  "/api/maintenance/refresh-pages": GOOD_ROUTE,
  "/api/maintenance/post-only": `${IMPORT}${HANDLER}export async function POST(request: Request) {\n  return handler(request);\n}\n`,
  "/api/maintenance/own-check": "export async function GET(request: Request) {}\n",
  // GET exported in the other forms Next.js accepts.
  "/api/maintenance/plain-function": `${IMPORT}export function GET(request: Request) {\n  return maintenanceAllowed(request) ? Response.json({}) : new Response(null, { status: 404 });\n}\n`,
  "/api/maintenance/const-get": `${IMPORT}${HANDLER}export const GET = handler;\n`,
  "/api/maintenance/renamed-get": `${IMPORT}${HANDLER}export { handler as POST, handler as GET };\n`,
  "/api/maintenance/listed-get": `${IMPORT}const GET = handler;\n${HANDLER}export { GET };\n`,
  // Only words: in comments, in a longer name, under another name, or the check imported and never called.
  "/api/maintenance/comments-only": `${IMPORT}// export async function GET(request: Request) { maintenanceAllowed(request); }\n/* export const GET = handler; maintenanceAllowed(request) */\nexport async function POST() {}\n`,
  "/api/maintenance/longer-name": `${IMPORT}${HANDLER}export const GETTER = handler;\nexport async function GETS(request: Request) {\n  return handler(request);\n}\n`,
  "/api/maintenance/other-name": `${IMPORT}${HANDLER}const GET = handler;\nexport { GET as handler2 };\n`,
  "/api/maintenance/import-only": `${IMPORT}export async function GET() {\n  return Response.json({ ok: true });\n}\n`,
};
const readFixture: ReadRoute = (cronPath) => fixtureRoutes[cronPath] ?? null;
const fixture = (...crons: unknown[]) => ({ crons });

describe("Vercel Cron entries", () => {
  const config = JSON.parse(readFileSync(path.join(WEB, "vercel.json"), "utf8")) as { crons?: { path: string; schedule: string }[] };

  it(`fit the ${PLAN} plan, and each lands on a GET route that accepts CRON_SECRET`, () => {
    expect(cronProblems(config, PLAN)).toEqual([]);
  });

  it("include the daily refresh at 12:01 UTC, right after the previous day's shows have ended everywhere", () => {
    expect(config.crons).toContainEqual({ path: "/api/maintenance/refresh-pages", schedule: "1 12 * * *" });
  });

  it("include the tour-date job once a day at 04:17 UTC, after the sweep at 03:33 (ADR 0104; hourly only on Pro)", () => {
    expect(config.crons).toContainEqual({ path: "/api/maintenance/event-feeds", schedule: "17 4 * * *" });
    expect(config.crons?.filter((entry) => entry.path === "/api/maintenance/event-feeds")).toHaveLength(1);
    expect(cronProblems(config, "hobby")).toEqual([]);
  });

  it("include the daily refresh at 23:05 UTC, which on Hobby runs only after midnight in Berlin, winter and summer (ADR 0099)", () => {
    const entry = { path: "/api/maintenance/refresh-pages", schedule: "5 23 * * *" };
    expect(config.crons).toContainEqual(entry);
    expect(config.crons).toContainEqual({ path: "/api/maintenance/refresh-pages", schedule: "1 12 * * *" });

    // Hobby promises only the hour of a daily entry: it may run at any minute of it, 23:00 to 23:59 UTC, the configured
    // minute included or not. Each of those minutes is already the next day in Berlin, in winter (CET, midnight at
    // 23:00 UTC) and in summer (CEST, midnight at 22:00 UTC), so the run always sees the day's turn of a release's
    // countdown.
    const [, hour = ""] = entry.schedule.split(" ");
    const berlinDay = (at: Date) => {
      const parts = new Intl.DateTimeFormat("en", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
      const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
      return `${part("year")}-${part("month")}-${part("day")}`;
    };
    for (const [day, next] of [["2027-01-15", "2027-01-16"], ["2027-07-15", "2027-07-16"]] as const) {
      for (let at = 0; at <= 59; at += 1) {
        const run = new Date(`${day}T${hour.padStart(2, "0")}:${String(at).padStart(2, "0")}:00Z`);
        expect(berlinDay(run), run.toISOString()).toBe(next);
      }
    }
    // An hour earlier would not do: in winter every minute of 22:xx UTC is still the evening before in Berlin.
    expect(berlinDay(new Date("2027-01-15T22:00:00Z"))).toBe("2027-01-15");
    expect(berlinDay(new Date("2027-01-15T22:59:00Z"))).toBe("2027-01-15");
  });

  it("refuse an hourly entry on Hobby, and allow it on Pro", () => {
    const hourly = fixture({ path: "/api/maintenance/refresh-pages", schedule: "0 * * * *" });
    expect(cronProblems(hourly, "hobby", readFixture)).toEqual(["crons[0] /api/maintenance/refresh-pages 0 * * * *: on Hobby a job runs at most once a day (one minute, one hour)"]);
    expect(cronProblems(hourly, "pro", readFixture)).toEqual([]);
  });

  it("refuse every other schedule that can run more than once a day on Hobby", () => {
    for (const schedule of ["*/5 * * * *", "* 12 * * *", "0 0,12 * * *", "0 1-3 * * *", "0 */6 * * *", "1,31 12 * * *", "60 12 * * *", "1 24 * * *"]) {
      expect(cronProblems(fixture({ path: "/api/maintenance/refresh-pages", schedule }), "hobby", readFixture), schedule).toHaveLength(1);
    }
    for (const schedule of ["1 12 * * *", "5 23 * * *", "40 6 * * 1-5", "0 0 1 * *"]) {
      expect(cronProblems(fixture({ path: "/api/maintenance/refresh-pages", schedule }), "hobby", readFixture), schedule).toEqual([]);
    }
  });

  it("refuse a schedule without five fields, a path without a GET route, a route without maintenanceAllowed and a repeated entry", () => {
    expect(
      cronProblems(
        fixture(
          { path: "/api/maintenance/refresh-pages", schedule: "1 12 * *" },
          { path: "/api/maintenance/missing", schedule: "1 12 * * *" },
          { path: "/api/maintenance/post-only", schedule: "1 12 * * *" },
          { path: "/api/maintenance/own-check", schedule: "1 12 * * *" },
          { path: "/api/maintenance/refresh-pages?x=1", schedule: "1 12 * * *" },
          { path: "/api/maintenance/refresh-pages", schedule: "5 23 * * *" },
          { path: "/api/maintenance/refresh-pages", schedule: "5 23 * * *" },
          { schedule: "1 12 * * *" },
          { path: "/api/maintenance/refresh-pages" },
        ),
        "pro",
        readFixture,
      ),
    ).toEqual([
      "crons[0] /api/maintenance/refresh-pages 1 12 * *: a schedule has five fields",
      "crons[1] /api/maintenance/missing: no src/app/api/maintenance/missing/route.ts",
      "crons[2] /api/maintenance/post-only: the route has no GET (Vercel Cron calls GET)",
      "crons[3] /api/maintenance/own-check: the route does not check CRON_SECRET through maintenanceAllowed",
      "crons[4]: path is not a plain route address",
      "crons[6] /api/maintenance/refresh-pages 5 23 * * *: listed twice",
      "crons[7]: path is not a plain route address",
      "crons[8] /api/maintenance/refresh-pages: no schedule",
    ]);
    expect(cronProblems({ crons: {} }, "pro", readFixture)).toEqual(["crons is not a list"]);
    expect(cronProblems({}, "hobby", readFixture)).toEqual([]);
  });

  it("find GET however the route exports it, and the check only where it is called", () => {
    for (const route of ["plain-function", "const-get", "renamed-get", "listed-get"]) {
      expect(cronProblems(fixture({ path: `/api/maintenance/${route}`, schedule: "1 12 * * *" }), "hobby", readFixture), route).toEqual([]);
    }
    const noGet = (route: string) => `crons[0] /api/maintenance/${route}: the route has no GET (Vercel Cron calls GET)`;
    const noCheck = (route: string) => `crons[0] /api/maintenance/${route}: the route does not check CRON_SECRET through maintenanceAllowed`;
    const problems = (route: string) => cronProblems(fixture({ path: `/api/maintenance/${route}`, schedule: "1 12 * * *" }), "hobby", readFixture);
    expect(problems("comments-only")).toEqual([noGet("comments-only"), noCheck("comments-only")]);
    expect(problems("longer-name")).toEqual([noGet("longer-name")]);
    expect(problems("other-name")).toEqual([noGet("other-name")]);
    expect(problems("import-only")).toEqual([noCheck("import-only")]);
  });
});
