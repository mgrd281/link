import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Vercel Cron entries in apps/web/vercel.json (ADR 0097). Vercel calls each `path` with GET and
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
      if (!route.includes("export async function GET")) problems.push(`${where} ${cronPath}: the route has no GET (Vercel Cron calls GET)`);
      if (!route.includes("maintenanceAllowed")) problems.push(`${where} ${cronPath}: the route does not check CRON_SECRET through maintenanceAllowed`);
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

const GOOD_ROUTE = 'import { maintenanceAllowed } from "@/lib/server/maintenance";\nexport async function GET(request: Request) {}\n';
const fixtureRoutes: Record<string, string> = {
  "/api/maintenance/refresh-pages": GOOD_ROUTE,
  "/api/maintenance/post-only": 'import { maintenanceAllowed } from "@/lib/server/maintenance";\nexport async function POST(request: Request) {}\n',
  "/api/maintenance/own-check": "export async function GET(request: Request) {}\n",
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
});
