import { LEGAL_TEXTS, run as check } from "../scripts/check-bookings-live.mjs";
import { reviewMarkers } from "../src/features/legal/live-guard";
import { agb, datenschutz } from "../src/features/legal/texts";
import { bookingsOn, setHeartbeat } from "./bookings";
import { field, literal, session } from "./db";
import { launchCheck } from "./launch-check";
import { createTeamMember, expect, realEnabled, setMfaRequired, test, type TeamMember } from "./real";

/**
 * scripts/check-bookings-live.mjs as the owner runs it (ADR 0110 §26 step 11, O.7f), against the local stack: its
 * statements run in a read-only session, it is content with a stack that has everything, and it sees what is missing
 * there. A demo build fails it: e2e/launch-check.spec.ts. The unit test beside features/bookings holds the rest (each
 * line, the key, the exit codes).
 *
 * @global: it reads the team, its switch, the heartbeats and Vault, which other specs change; one worker, and what it
 * set is put back. Outside the mobile project by its name (playwright.config.ts).
 */
test.describe("the launch check on the local stack @real @global", () => {
  test.skip(!realEnabled, "needs the local stack (E2E_SUPABASE=1)");
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  let owner: TeamMember;
  /** Members other specs left who may handle bookings and have no second step: viewers while this file runs. */
  let aside: { id: string; role: string }[] = [];
  let required = false;
  /** What each heartbeat of a test was before (e2e/bookings.ts `setHeartbeat` answers the way back). */
  let back: (() => Promise<void>)[] = [];
  const run = async (script: string) => {
    const done = await session(script);
    expect(done.code, done.messages).toBe(0);
    return done;
  };
  test.beforeAll(async () => {
    owner = await createTeamMember("launch-owner", "owner");
    const others = await run(`update public.team_members m set role = 'viewer' from public.team_members was
      where was.user_id = m.user_id and was.role in ('owner', 'admin')
        and not exists (select 1 from auth.mfa_factors f where f.id = m.mfa_factor_id and f.user_id = m.user_id and f.status = 'verified')
      returning m.user_id, was.role;`);
    aside = others.rows.map((row) => row.split("|")).map(([id = "", role = ""]) => ({ id, role }));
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
  test.afterAll(async () => {
    await setMfaRequired(required);
    for (const { id, role } of aside) await run(`update public.team_members set role = ${literal(role)} where user_id = ${literal(id)};`);
  });

  /** Changes the database for one test: `undo` runs after it, whatever happened. */
  const change = async (script: string, undo: string) => {
    back.push(async () => {
      await run(undo);
    });
    await run(script);
  };

  /** The contract's newest version counts already, whatever today is: until its day creators accept the one before it. */
  const contractCounts = async () => {
    const next = await run("select 'day', to_json(v.published_at) #>> '{}', v.version from public.booking_dpa_versions v where v.published_at > now();");
    for (const [, day = "", version = ""] of next.rows.map((row) => row.split("|"))) {
      await change(`update public.booking_dpa_versions set published_at = now() - interval '1 minute' where version = ${literal(version)};`, `update public.booking_dpa_versions set published_at = ${literal(day)} where version = ${literal(version)};`);
    }
  };

  test("names what is missing in the database, each on its line", async ({ baseURL }) => {
    await setMfaRequired(false);
    back.push(await setHeartbeat("bookings", { ok: 20, run: 20 }));
    await change("grant execute on function public.admin_booking_find(text) to anon;", "revoke execute on function public.admin_booking_find(text) from anon;");
    await change("delete from public.role_permissions where role = 'viewer' and permission = 'bookings.view';", "insert into public.role_permissions (role, permission) values ('viewer', 'bookings.view') on conflict do nothing;");
    // The factor is gone at Supabase, its number still stands in team_members: that member cannot type a code either.
    await change(`update auth.mfa_factors set status = 'unverified' where id = ${literal(owner.factorId)};`, `update auth.mfa_factors set status = 'verified' where id = ${literal(owner.factorId)};`);
    const { code, out } = await launchCheck(baseURL);
    expect(out).toContain("The team's second step is not a must yet");
    expect(out).toMatch(/The bookings job last went well (20|21) min ago \(at most 15\): nothing wakes it any more/);
    expect(out).toContain("admin_booking_find is open to anon");
    expect(out).toContain("missing viewer bookings.view");
    expect(out).toContain("1 member who may handle bookings has no second step");
    expect(out).not.toMatch(/^ok +The team can handle bookings/m);
    expect(out).toContain("not ready: 5 things to fix");
    expect(code).toBe(1);
  });

  test("is content with a stack that has everything; only the owner's release may be missing", async ({ baseURL }) => {
    await setMfaRequired(true);
    await contractCounts();
    const { code, out } = await launchCheck(baseURL);
    expect(out).not.toContain("FIX");
    expect(out).toContain("Migrations: all");
    expect(out).toContain("The team can handle bookings");
    if (bookingsOn) expect(out).toContain("The site's booking lines are there");
    // Without LEGAL_RELEASED=1, or with a mark in its text, a legal page says "Entwurf" (live-guard.ts): a test build waits for the owner.
    const waiting = process.env.LEGAL_RELEASED !== "1" || reviewMarkers([datenschutz(), agb()]).length > 0;
    expect({ code, last: out.trim().split("\n").at(-1)?.split(":")[0] }).toEqual(waiting ? { code: 3, last: "waiting" } : { code: 0, last: "ready" });
  });

  /** The check with a stand-in for the owner's release: the live pages without their marks, `published` or as before the texts were there. */
  const released = async (baseURL: string | undefined, published: boolean) => {
    const out: string[] = [];
    const code = await check(["--local", `--site=${baseURL ?? ""}`], process.env, {
      print: (line) => out.push(line),
      get: async (path) => {
        const response = await fetch(`${baseURL ?? ""}${path}`, { redirect: "manual" });
        const { status, headers } = response;
        // The live pages without their draft banner and marks, as after LEGAL_RELEASED=1.
        const html = (await response.text()).replace(/Entwurf: Dieser Text|noch nicht freigegeben\]/g, "");
        if (published || !LEGAL_TEXTS.some((text) => text.page === path)) return { status, headers, html };
        if (path === "/de/avv") return { status: 404, headers, html: "" };
        const main = html.indexOf("<main");
        expect(main, path).toBeGreaterThan(0);
        return { status, headers, html: `${html.slice(0, main)}${html.slice(main).replaceAll("Terminbuchung", "")}` };
      },
    });
    return { code, out: out.join("\n"), last: out.at(-1) };
  };

  test("is ready once the texts are released too: a stand-in for the owner's release, everything else as it is", async ({ baseURL }) => {
    await setMfaRequired(true);
    await contractCounts();
    const { code, out, last } = await released(baseURL, true);
    expect({ code, last }, out).toEqual({ code: 0, last: "ready" });
    expect(out).toContain("The legal texts are on the live site and released by the owner");
  });

  test("waits for the owner while new bookings are stopped, and until the day of the contract's version (ADR 0143)", async ({ baseURL }) => {
    await setMfaRequired(true);
    await contractCounts();
    await change("update public.team_settings set bookings_stopped = true;", "update public.team_settings set bookings_stopped = false;");
    const stopped = await released(baseURL, true);
    expect(stopped.out).toMatch(/^OWNER +New bookings are stopped/m);
    expect({ code: stopped.code, waiting: stopped.last?.split(":")[0] }, stopped.out).toEqual({ code: 3, waiting: "waiting" });
    await run("update public.team_settings set bookings_stopped = false;");
    await run("update public.booking_dpa_versions set published_at = now() + interval '2 days' where version = (select v.version from public.booking_dpa_versions v order by v.published_at desc, v.version desc limit 1);");
    const early = await released(baseURL, true);
    expect(early.out).toMatch(/^OWNER +The contract's version \S+ counts from \d{4}-\d{2}-\d{2} on\./m);
    expect(early.code, early.out).toBe(3);
  });

  test("is not ready while the texts are not on the live site, whatever its menu says", async ({ baseURL }) => {
    await setMfaRequired(true);
    await contractCounts();
    const { code, out, last } = await released(baseURL, false);
    expect({ code, last }, out).toEqual({ code: 1, last: "not ready: 1 thing to fix" });
    expect(out).toContain("legal texts the live site does not show (/de/avv, /de/datenschutz, /de/agb)");
  });
});
