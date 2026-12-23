import AxeBuilder from "@axe-core/playwright";
import type { Page, Route } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { bookingsOn, setHeartbeat } from "./bookings";
import { AXE_TAGS } from "./matrix";
import { createTeamMember, expect, realEnabled, signInTeam, teamTokenOf, test } from "./real";

/**
 * The owner's System card with real accounts (ADR 0128, H3.3): what the database says about the background work and
 * what the server knows of its own settings, never a value. The heartbeats are one row per job for the whole database,
 * so these tests run alone (`--grep @global --workers=1`, desktop) and put back what they found. Runs in a build with
 * bookings and in one without: without them a stopped job is "not active", never a fault.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

const words = de.admin.overview.system;
const card = (page: Page) => page.locator("[data-system]");
const jobTile = (page: Page) => card(page).locator("[data-system-check='bookings-job']");
const line = (page: Page, problem: string) => card(page).locator(`[data-problem="${problem}"]`);
const refresh = async (page: Page) => {
  await card(page).getByRole("button", { name: words.refresh, exact: true }).click();
  await expect(card(page).getByRole("status")).not.toBeEmpty();
};

/* What the route answers, for the states a test cannot make in a shared database. */
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const nothing = { sent: 0, delivered: 0, undeliverable: 0, failed: 0, expired: 0, unknown: 0 };
const beat = (job: string, run: number, ok = run) => ({ job, lastRunAt: ago(run), lastOkAt: ago(ok) });
const task = (job: string, schedule: string, minutes: number) => ({ job, schedule, active: true, lastRunAt: ago(minutes), lastOkAt: ago(minutes), lastStatus: "succeeded" });
const site = { serverKey: true, email: "sending", bookingEmail: true, payments: "live", statistics: true, bookings: true, reminders: true, publishing: true, tourDates: true, errorReports: true };
const database = () => ({
  at: ago(0),
  has: { reports: true, statistics: true, publishing: true, tourDates: true, bookings: true, calendars: true, clientErrors: true },
  heartbeats: [beat("bookings", 2), beat("booking-calendars", 9), beat("bookings-parity", 400)],
  outbox: { queued: 2, due: 0, oldestDueAt: null, retrying: 0, maxAttempts: 0, day: { ...nothing, sent: 25, delivered: 25 }, week: { ...nothing, sent: 140, delivered: 140 } },
  calendars: { connected: 6, stale: 0, broken: 0, brokenLately: 0 },
  clientErrors: { sinceYesterday: 0, week: 1 },
  cron: [task("linkyo-booking-notify", "*/5 * * * *", 2), task("linkyo-booking-tick", "* * * * *", 0), task("linkyo-purge-sign-ins", "17 3 * * *", 600)],
});
const calm = () => ({ ok: true, database: database(), site });
/** One fault and two notices: the job stopped, one e-mail lost, a scheduled task late. */
const bad = () => ({
  ok: true,
  database: {
    ...database(),
    heartbeats: [beat("bookings", 40), beat("booking-calendars", 9), beat("bookings-parity", 400)],
    outbox: { ...database().outbox, day: { ...nothing, sent: 25, delivered: 24, failed: 1 } },
    cron: [task("linkyo-booking-notify", "*/5 * * * *", 2), task("linkyo-booking-tick", "* * * * *", 0), task("linkyo-ai-cleanup", "*/5 * * * *", 120)],
  },
  site,
});

test.describe("System card @real @global", () => {
  test.describe.configure({ mode: "serial", timeout: 90_000 });

  test("a job that stopped is a fault, a fresh one is not @real @global", async ({ page }) => {
    const owner = await createTeamMember("sys-owner", "owner");
    let restore = await setHeartbeat("bookings", { ok: 16, run: 16 });
    try {
      await signInTeam(page, owner, "/de/admin");
      await expect(jobTile(page)).toHaveAttribute("data-level", bookingsOn ? "act" : "idle");
      await expect(jobTile(page)).toContainText(bookingsOn ? words.level.act : words.level.idle);
      await expect(line(page, "bookingsJobStale")).toHaveCount(bookingsOn ? 1 : 0);
      if (bookingsOn) await expect(card(page)).toHaveAttribute("data-level", "act");
      await restore();
      restore = await setHeartbeat("bookings", { ok: 0, run: 0 });
      await refresh(page);
      await expect(jobTile(page)).toHaveAttribute("data-level", "ok");
      await expect(line(page, "bookingsJobStale")).toHaveCount(0);
    } finally {
      await restore();
    }
  });

  test("a job that starts and fails, and a server whose time zones differ from the database's, have lines of their own @real @global", async ({ page }) => {
    const owner = await createTeamMember("sys-fails", "owner");
    const parity = await setHeartbeat("bookings-parity", { ok: 60, run: 1 });
    let job = await setHeartbeat("bookings", { ok: 40, run: 1 });
    try {
      await signInTeam(page, owner, "/de/admin");
      await expect(jobTile(page)).toHaveAttribute("data-level", bookingsOn ? "act" : "idle");
      await expect(line(page, "bookingsJobFailing")).toHaveCount(bookingsOn ? 1 : 0);
      await expect(line(page, "bookingsJobStale")).toHaveCount(0);
      // One cause, one line: while the job itself is at fault the card says nothing of what follows from it.
      await expect(line(page, "parityMismatch")).toHaveCount(bookingsOn ? 0 : 1);
      await job();
      job = await setHeartbeat("bookings", { ok: 0, run: 0 });
      await refresh(page);
      await expect(jobTile(page)).toHaveAttribute("data-level", "ok");
      await expect(line(page, "bookingsJobFailing")).toHaveCount(0);
      await expect(line(page, "parityMismatch")).toHaveAttribute("data-level", bookingsOn ? "act" : "look");
    } finally {
      await job();
      await parity();
    }
  });

  test("an admin, an editor and a viewer have no card and ask nothing; the route refuses them, and anybody without a session @real @global", async ({ page, request }) => {
    const asked: string[] = [];
    page.on("request", (made) => {
      if (new URL(made.url()).pathname === "/api/admin/system") asked.push(made.url());
    });
    for (const role of ["admin", "editor", "viewer"] as const) {
      const member = await createTeamMember(`sys-${role}`, role);
      await signInTeam(page, member, "/de/admin");
      await expect(page.locator("main [data-kpis]")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expect(card(page), role).toHaveCount(0);
      const answer = await request.get("/api/admin/system", { headers: { authorization: `Bearer ${await teamTokenOf(member)}` } });
      expect({ status: answer.status(), body: (await answer.json()) as unknown }, role).toEqual({ status: 403, body: { ok: false, error: "forbidden" } });
    }
    expect(asked).toEqual([]);
    const none = await request.get("/api/admin/system");
    expect(none.status()).toBe(401);
    expect(await none.text()).not.toContain("site");
  });

  test("the owner's answer holds words and counts, never a setting's value, an address or an id @real @global", async ({ request }) => {
    const owner = await createTeamMember("sys-answer", "owner");
    const answer = await request.get("/api/admin/system", { headers: { authorization: `Bearer ${await teamTokenOf(owner)}` } });
    expect(answer.status()).toBe(200);
    expect(answer.headers()["cache-control"]).toContain("no-store");
    const text = await answer.text();
    for (const name of ["SUPABASE_SECRET_KEY", "MAINTENANCE_SECRET", "BOOKING_WORKER_SECRET", "BOOKING_TOKEN_SECRET", "BOOKING_EMAIL_FROM", "EMAIL_CAPTURE_DIR"]) {
      const value = process.env[name];
      if (value) expect(text.includes(value), `${name} is in the answer`).toBe(false);
    }
    expect(text).not.toContain("@");
    expect(text).not.toContain(owner.username);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    const { database: said, site: known } = JSON.parse(text) as { database: Record<string, unknown>; site: Record<string, unknown> };
    expect(Object.keys(said).sort()).toEqual(["at", "calendars", "clientErrors", "cron", "has", "heartbeats", "outbox", "v"]);
    expect(Object.keys(known).sort()).toEqual(Object.keys(site).sort());
  });

  test("all green, a database without the migration, an answer that does not come and the way back, a fault with two notices @real @global", async ({ page }) => {
    const owner = await createTeamMember("sys-states", "owner");
    const answers = {
      calm: (route: Route) => route.fulfill({ json: calm() }),
      missing: (route: Route) => route.fulfill({ json: { ok: true, database: "missing", site: { ...site, bookings: false, reminders: false } } }),
      failed: (route: Route) => route.fulfill({ status: 502, json: { ok: false, error: "database" } }),
      bad: (route: Route) => route.fulfill({ json: bad() }),
    };
    let now: keyof typeof answers = "calm";
    await page.route("**/api/admin/system", (route) => answers[now](route));
    await signInTeam(page, owner, "/de/admin");
    await expect(card(page)).toHaveAttribute("data-level", "ok");
    await expect(card(page).locator("[data-system-check][data-level=ok]")).toHaveCount(4);
    await expect(card(page).locator("[data-problem]")).toHaveCount(0);

    now = "missing";
    await refresh(page);
    await expect(line(page, "databaseOld")).toBeVisible();
    await expect(card(page).locator("[data-system-check='cron']")).toHaveAttribute("data-level", "unknown");

    now = "failed";
    await card(page).getByRole("button", { name: words.refresh, exact: true }).click();
    await expect(card(page).locator("[data-load-failed]")).toBeVisible();
    await expect(card(page).locator("[data-system-check]"), "no old numbers under it").toHaveCount(0);
    await expect(page.locator("main [data-kpis]")).toBeVisible();
    now = "calm";
    await card(page).locator("[data-load-failed]").getByRole("button").click();
    await expect(card(page)).toHaveAttribute("data-level", "ok");
    await expect(page.locator("#system-title")).toBeFocused();

    now = "bad";
    for (const [locale, { admin }] of Object.entries({ de, ar })) {
      for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
        await page.setViewportSize(viewport);
        await page.goto(`/${locale}/admin`);
        await expect(card(page)).toHaveAttribute("data-level", "act");
        await expect(card(page).locator("[data-problem][data-level=act]")).toHaveCount(1);
        await expect(card(page).locator("[data-problem][data-level=look]")).toHaveCount(2);
        await expect(card(page).locator("[data-problem]").first()).toHaveAttribute("data-problem", "bookingsJobStale");
        await card(page).getByRole("button", { name: admin.overview.system.details.show }).click();
        const { violations } = await new AxeBuilder({ page }).include("[data-system]").withTags(AXE_TAGS).analyze();
        expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(" ")).join(", ")}`), `${locale} ${String(viewport.width)}`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${locale} ${String(viewport.width)}`).toBeLessThanOrEqual(1);
      }
    }
  });

  test("it reads again each minute while its tab is seen, and not while it is hidden @real @global", async ({ page }) => {
    const owner = await createTeamMember("sys-reads", "owner");
    let asked = 0;
    await page.route("**/api/admin/system", (route) => {
      asked += 1;
      return route.fulfill({ json: calm() });
    });
    await page.clock.install();
    await signInTeam(page, owner, "/de/admin");
    await expect(card(page)).toHaveAttribute("data-level", "ok");
    expect(asked).toBe(1);
    await page.clock.runFor(61_000);
    await expect.poll(() => asked).toBe(2);
    // By itself it says nothing while nothing changed.
    await expect(card(page).getByRole("status")).toBeEmpty();

    const show = (state: "hidden" | "visible") =>
      page.evaluate((value) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value });
        document.dispatchEvent(new Event("visibilitychange"));
      }, state);
    await show("hidden");
    await page.clock.runFor(300_000);
    expect(asked, "nothing while hidden").toBe(2);
    await show("visible");
    await page.clock.runFor(10);
    await expect.poll(() => asked).toBe(3);
  });
});
