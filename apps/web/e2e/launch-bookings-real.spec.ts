import { legalSupply } from "../scripts/check-bookings-live.mjs";
import { bookingsOn, setHeartbeat } from "./bookings";
import { field, literal, session } from "./db";
import { launchCheck } from "./launch-check";
import { expect, realEnabled, setMfaRequired, test } from "./real";

/**
 * scripts/check-bookings-live.mjs as the owner runs it (ADR 0110 §26 step 11, O.7f), against the local stack: its
 * statements run in a read-only session, it is content with a stack that has everything, and it names what is missing.
 * A demo build fails it: e2e/launch-check.spec.ts. The unit test beside features/bookings holds the rest (each line, the
 * key, the exit codes).
 *
 * @global: it reads the team's switch, the heartbeats and Vault, which other specs change; one worker, and what it set
 * is put back. Outside the mobile project by its name (playwright.config.ts).
 */
test.describe("the launch check on the local stack @real @global", () => {
  test.skip(!realEnabled, "needs the local stack (E2E_SUPABASE=1)");
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  let required = false;
  /** What each heartbeat of a test was before (e2e/bookings.ts `setHeartbeat` answers the way back). */
  let back: (() => Promise<void>)[] = [];
  test.beforeAll(async () => {
    required = field(await session("select 'mfa', mfa_required from public.team_settings;"), "mfa") === "t";
    // Names without a value, as local-booking-vault.mjs --clear leaves them: worker_call posts nothing for an empty entry,
    // and postgres cannot delete one again.
    for (const name of ["worker_origin", "worker_secret"]) {
      await session(`select vault.create_secret('', ${literal(name)}) where not exists (select 1 from vault.secrets s where s.name = ${literal(name)});`);
    }
  });
  test.beforeEach(async () => {
    for (const job of ["bookings", "booking-calendars", "bookings-parity"]) back.push(await setHeartbeat(job, { ok: 0, run: 0 }));
  });
  test.afterEach(async () => {
    for (const restore of back.reverse()) await restore();
    back = [];
  });
  test.afterAll(() => setMfaRequired(required));

  test("names what is missing: the second step, and a job that stopped", async ({ baseURL }) => {
    await setMfaRequired(false);
    back.push(await setHeartbeat("bookings", { ok: 20, run: 20 }));
    const { code, out } = await launchCheck(baseURL);
    expect(out).toContain("The team's second step is not a must yet");
    expect(out).toMatch(/The bookings job last went well (20|21) min ago/);
    expect(out).toContain("not ready: 2 things to fix");
    expect(code).toBe(1);
  });

  test("is content with a stack that has everything; only the owner's and the lawyer's part may be missing", async ({ baseURL }) => {
    await setMfaRequired(true);
    const { code, out } = await launchCheck(baseURL);
    expect(out).not.toContain("FIX");
    expect(out).toContain("Migrations: all");
    if (bookingsOn) expect(out).toContain("The site's booking lines are there");
    // Without LEGAL_REVIEWED=1 every legal page says "Entwurf" (live-guard.ts), so a test build waits for the owner.
    const waiting = legalSupply().length > 0 || process.env.LEGAL_REVIEWED !== "1";
    expect({ code, last: out.trim().split("\n").at(-1)?.split(":")[0] }).toEqual(waiting ? { code: 3, last: "waiting" } : { code: 0, last: "ready" });
  });
});
