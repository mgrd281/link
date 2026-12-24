import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import type { Locator, Page } from "@playwright/test";

import { literal, session } from "./db";
import { typedSignIn } from "./mailpit";
import { axe } from "./matrix";
import { clientAs, createTeamMember, expect, mailboxClient, openAs, readCapturedMail, realEnabled, service, setMfaRequired, signIn, signInTeam, teamClientAs, teamTokenOf, test, tokenOf, totp, type RealAccount } from "./real";
import { button, card, codeBox, inConsole, LOCALES, MFA, newMember, plain, resetButton, secondStep, shot, shownKey, sideways, smallTargets, sql, teamRow, WORDS, wrongTotp } from "./team-mfa";
import { customer, refundsFor, seededOrder, stripeCalls, stripePro, updatesOf } from "./team-money";

/**
 * The team's second step as a must (ADR 0128, H2.1): what every read and every route says without it, the fresh code
 * before the actions that move money or change who may do what, and each way back in that docs/TEAM_MFA.md names. The
 * switch is one for the whole team, so these tests run alone (`--grep @global --workers=1`, desktop) and switch it off
 * afterwards.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

/** Older than the ten minutes a fresh code is good for. */
const STALE = { minutesAgo: 11 };

const stepUp = (page: Page) => page.getByRole("alertdialog", { name: MFA.stepUp.title, exact: true });
const roleOf = (row: Locator) => row.getByRole("combobox");
/** Chooses a role and answers the question about it (D6); the code dialog, if one comes, is the next. */
const giveRole = async (page: Page, row: Locator, role: string, locale: (typeof LOCALES)[number] = "de") => {
  const words = WORDS[locale].admin.team.roleDialog;
  await roleOf(row).selectOption(role);
  const question = page.getByRole("alertdialog").filter({ has: button(page, words.confirm) });
  await button(question, words.confirm).click();
  await expect(question).toBeHidden();
};
const roleInDb = async (member: RealAccount) => (await service().from("team_members").select("role").eq("user_id", member.id).single()).data?.role;
const logged = async (action: string, target: string) => (await service().from("audit_log").select("actor").eq("action", action).eq("target_id", target)).data ?? [];

test.describe("the team's second step as a must @real @global", () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  test.beforeAll(async () => {
    await setMfaRequired(true);
  });
  test.afterAll(async () => {
    await setMfaRequired(false);
  });

  test("G1: a member without it sees the set-up card and no way past; the database refuses their token, and the switch names them @real @global", async ({ page }) => {
    const member = await newMember("must-new", "admin");
    const client = await clientAs(member.email);
    const { error } = await client.rpc("admin_customers");
    expect({ code: error?.code, message: error?.message }).toEqual({ code: "42501", message: "linkyo:mfaRequired" });
    // The gate's own question is the one answer they get, and it grants nothing.
    expect((await client.rpc("admin_me")).data).toMatchObject({ role: "admin", permissions: [], mfa: { required: true, ok: false } });

    await openAs(page, client, "/de/admin");
    await expect(card(page, MFA.setup.title)).toBeVisible();
    await expect(button(page, MFA.setup.later)).toHaveCount(0);
    await expect(page.getByRole("link", { name: WORDS.de.admin.gate.backToApp })).toHaveAttribute("href", "/de/app");
    await expect(button(page, WORDS.de.admin.gate.switchAccount)).toBeVisible();
    // Nor by another address of the team area.
    await page.goto("/de/admin/customers");
    await expect(card(page, MFA.setup.title)).toBeVisible();

    // The owner's switch refuses to lock anybody out, by name.
    const refused = await session("select public.team_mfa_require(true);");
    expect(refused.code).not.toBe(0);
    expect(refused.messages).toContain("linkyo:notEnrolled");
    expect(refused.messages).toContain(member.email);
  });

  test("G2: without it every route of the console answers mfaRequired, nothing reaches Stripe, and the old team token opens neither prepared route @real @global", async ({ request }) => {
    const owner = await createTeamMember("must-routes", "owner");
    const paying = await customer("must-paying", "Lena Stripe");
    const pro = await stripePro(paying);
    const order = await seededOrder(paying);
    const token = await tokenOf(await clientAs(owner.email));
    const headers = { authorization: `Bearer ${token}` };
    const some = randomUUID();
    const reason = "Wiederholt gefälschte Tickets verkauft.";
    const routes: [path: string, data: object][] = [
      [`/api/admin/customers/${paying.id}/delete`, {}],
      [`/api/admin/customers/${paying.id}/status`, { next: "suspended", reason, ground: "terms" }],
      [`/api/admin/customers/${paying.id}/status`, { next: "active" }],
      [`/api/admin/customers/${paying.id}/billing/refund`, { invoice: pro.invoice }],
      [`/api/admin/customers/${paying.id}/billing/cancel`, {}],
      [`/api/admin/customers/${paying.id}/billing/resume`, {}],
      [`/api/admin/orders/${order.id}/refund`, {}],
      [`/api/admin/orders/${order.id}/deliver`, { proposalId: some }],
      [`/api/admin/orders/${order.id}/ai`, {}],
      [`/api/admin/contracts/withdrawal/${some}`, { action: "handled" }],
      [`/api/admin/contracts/cancellation/${some}`, { action: "handled" }],
      ["/api/admin/moderation", { decision: "unpublish", customer: paying.id, reason, ground: "terms" }],
      ["/api/admin/moderation/lift", { decision: some, reason }],
    ];
    const stripeBefore = (await stripeCalls("")).length;
    for (const [path, data] of routes) {
      const answer = await request.post(path, { headers, data });
      expect({ status: answer.status(), body: (await answer.json()) as unknown }, path).toEqual({ status: 403, body: { ok: false, error: "mfaRequired" } });
      expect(answer.headers()["cache-control"], path).toContain("no-store");
    }
    const system = await request.get("/api/admin/system", { headers });
    expect({ status: system.status(), body: (await system.json()) as unknown }).toEqual({ status: 403, body: { ok: false, error: "mfaRequired" } });
    expect((await stripeCalls("")).length, "requests at Stripe").toBe(stripeBefore);
    expect((await service().from("profiles").select("status").eq("id", paying.id).single()).data?.status).toBe("active");
    expect((await service().from("orders").select("status").eq("id", order.id).single()).data?.status).not.toBe("refunded");

    // What the team code hands out (this server knows the code): worth nothing with real accounts.
    const verified = (await (await request.post("/api/admin/verify", { data: { code: "linkyo-team-local-e2e" } })).json()) as { token?: string };
    if (!verified.token) throw new Error("no team token: LINKYO_ADMIN_CODE_SHA256 is not the local code's");
    const asks = [
      { bearer: token, prepared: 403, status: 404 },
      { bearer: verified.token, prepared: 401, status: 404 },
    ];
    for (const { bearer, prepared, status } of asks) {
      const list = await request.get("/api/admin/prepared", { headers: { authorization: `Bearer ${bearer}` } });
      expect({ status: list.status(), body: (await list.json()) as unknown }).toEqual({ status: prepared, body: { pages: [] } });
      const one = await request.post("/api/prepared", { headers: { authorization: `Bearer ${bearer}` }, data: { email: "someone@example.com", username: "someone", locale: "de" } });
      expect({ status: one.status(), body: (await one.json()) as unknown }).toEqual({ status, body: { kind: "none" } });
    }
    // With the second step the same member is let in.
    const passed = await request.get("/api/admin/prepared", { headers: { authorization: `Bearer ${await teamTokenOf(owner)}` } });
    expect(passed.status()).toBe(200);
  });

  test("G3: a role change asks for a fresh code: closed, nothing changes; with the code it runs once, and the next change asks nothing @real @global", async ({ page }) => {
    const owner = await createTeamMember("must-role", "owner");
    const member = await createTeamMember("must-role-of", "editor");
    await signInTeam(page, owner, "/de/admin/team", STALE);
    const row = teamRow(page, member.email);
    await expect(roleOf(row)).toHaveValue("editor");
    await giveRole(page, row, "viewer");
    await expect(stepUp(page)).toBeVisible();
    await expect(codeBox(stepUp(page))).toBeFocused();
    await expect(stepUp(page)).toContainText(plain(MFA.stepUp.lead));
    await button(stepUp(page), MFA.stepUp.cancel).click();
    await expect(page.getByText(MFA.stepUp.cancelled, { exact: true }).first()).toBeVisible();
    await expect(stepUp(page)).toBeHidden();
    await expect(roleOf(row)).toHaveValue("editor");
    expect(await roleInDb(member)).toBe("editor");
    expect(await logged("member.role", member.id)).toEqual([]);

    await giveRole(page, row, "viewer");
    await codeBox(stepUp(page)).fill(wrongTotp(owner.secret));
    await expect(stepUp(page).getByText(plain(MFA.errors.wrong), { exact: true })).toBeVisible();
    expect(await roleInDb(member)).toBe("editor");
    await codeBox(stepUp(page)).fill(totp(owner.secret));
    await expect(stepUp(page)).toBeHidden();
    await expect(roleOf(row)).toHaveValue("viewer");
    expect(await roleInDb(member)).toBe("viewer");
    expect(await logged("member.role", member.id)).toEqual([{ actor: owner.email }]);

    await giveRole(page, row, "admin");
    await expect.poll(() => roleInDb(member)).toBe("admin");
    await expect(roleOf(row)).toHaveValue("admin");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(await logged("member.role", member.id)).toHaveLength(2);
  });

  test("the code dialog in German, English and Arabic, on a phone and a laptop: axe, no sideways scrolling @real @global", async ({ page }) => {
    const owner = await createTeamMember("must-look", "owner");
    const member = await createTeamMember("must-look-at", "editor");
    await signInTeam(page, owner, "/de/admin/team", STALE);
    for (const locale of LOCALES) {
      for (const [size, viewport] of Object.entries({ phone: { width: 390, height: 844 }, laptop: { width: 1440, height: 900 } })) {
        await page.setViewportSize(viewport);
        await page.goto(`/${locale}/admin/team`);
        await giveRole(page, teamRow(page, member.email), "viewer", locale);
        const words = WORDS[locale].admin.mfa.stepUp;
        const dialog = page.getByRole("alertdialog", { name: words.title, exact: true });
        await expect(codeBox(dialog)).toBeFocused();
        expect(await axe(page), `${locale} ${size}`).toEqual([]);
        expect(await sideways(page), `${locale} ${size}`).toEqual([]);
        expect(await smallTargets(dialog), `${locale} ${size}`).toEqual([]);
        await shot(page, `dialog-${locale}-${size}`, false);
        await page.keyboard.press("Escape");
        await expect(page.getByText(words.cancelled, { exact: true }).first()).toBeVisible();
      }
    }
    expect(await roleInDb(member)).toBe("editor");
  });

  test("G4: a refund and a deletion ask once, then happen once; Pro taken away under another action's name asks too @real @global", async ({ page }) => {
    const paying = await customer("must-refund", "Lena Stripe");
    const pro = await stripePro(paying);
    const admin = await createTeamMember("must-refunds", "admin");
    await signInTeam(page, admin, `/de/admin/customers/${paying.id}`, STALE);
    await page.getByRole("tab", { name: "Abo" }).click();
    const invoice = page.getByRole("list", { name: "Rechnungen" }).getByRole("listitem").filter({ hasText: pro.invoice });
    await button(invoice, "Erstatten").click();
    await button(page.getByRole("alertdialog"), "Erstatten").click();
    await expect(stepUp(page)).toBeVisible();
    expect(await refundsFor(pro.paymentIntent)).toEqual([]);
    await codeBox(stepUp(page)).fill(totp(admin.secret));
    await expect(invoice.getByText("Erstattet", { exact: true })).toBeVisible();
    expect(await refundsFor(pro.paymentIntent)).toHaveLength(1);
    expect(await logged("customer.refund", paying.id)).toEqual([{ actor: admin.email }]);
    await expect.poll(async () => (await readCapturedMail({ to: paying.email, tag: "refund-issued" })).length).toBe(1);

    const leaving = await customer("must-delete", "Jonas Geht");
    const owner = await createTeamMember("must-deletes", "owner");
    await signInTeam(page, owner, `/de/admin/customers/${leaving.id}`, STALE);
    await page.getByRole("button", { name: "Aktionen" }).click();
    await page.getByRole("menuitem", { name: "Kunde löschen" }).click();
    const sure = page.getByRole("alertdialog");
    await sure.getByLabel(`Zur Bestätigung ${leaving.username} eingeben`).fill(leaving.username);
    await button(sure, "Kunde löschen").click();
    await expect(stepUp(page)).toBeVisible();
    expect((await service().from("profiles").select("id").eq("id", leaving.id)).data).toHaveLength(1);
    await codeBox(stepUp(page)).fill(totp(owner.secret));
    await expect(page.getByText("Kunde gelöscht").first()).toBeVisible();
    expect((await service().from("profiles").select("id").eq("id", leaving.id)).data).toEqual([]);
    const deleted = (await service().from("audit_log").select("actor").eq("action", "customer.delete").eq("actor", owner.email)).data;
    expect(deleted).toEqual([{ actor: owner.email }]);

    // By hand, past the console: "plan" to Free is a cancellation by another name.
    const team = await customer("must-plan", "Tara Team");
    expect((await service().from("subscriptions").upsert({ profile_id: team.id, plan: "pro", status: "active", started_at: new Date().toISOString() })).error).toBeNull();
    const stale = await teamClientAs(admin, STALE);
    const { error } = await stale.rpc("admin_set_subscription", { customer: team.id, action: "plan", plan: "free" });
    expect({ code: error?.code, message: error?.message }).toEqual({ code: "42501", message: "linkyo:stepUpRequired" });
    expect((await service().from("subscriptions").select("plan").eq("profile_id", team.id).single()).data?.plan).toBe("pro");
    expect(await updatesOf(pro.subscription)).toEqual([]);
  });

  test("G5: an editor uploads into a customer's folder with it, and not without it @real @global", async () => {
    const buyer = await customer("must-files", "Mila Berg");
    await seededOrder(buyer);
    const editor = await createTeamMember("must-uploads", "editor");
    const picture = await readFile("src/assets/samples/mila-avatar.jpg");
    const file = () => `${buyer.id}/2026/${randomUUID()}.jpg`;
    const passed = await teamClientAs(editor);
    expect((await passed.storage.from("media").upload(file(), picture, { contentType: "image/jpeg" })).error).toBeNull();
    // Signed in after that code, so this session is alive; it only lacks the second step.
    const without = await clientAs(editor.email);
    expect((await without.rpc("admin_me")).data).toMatchObject({ mfa: { ok: false, state: "registered" } });
    expect((await without.storage.from("media").upload(file(), picture, { contentType: "image/jpeg" })).error).not.toBeNull();
  });

  test("G6: the only owner lost the phone: the reset from the SQL editor, the typed code, the set-up card, and in; the switch off lets them in without a code @real @global", async ({ page }) => {
    const owner = await createTeamMember("must-only", "owner");
    await signInTeam(page, owner, "/de/admin");
    await expect(inConsole(page)).toBeVisible();

    // docs/TEAM_MFA.md, "The only owner lost the phone".
    await sql(`select public.team_mfa_reset(${literal(owner.email)});`);
    expect(await secondStep(owner)).toEqual({ registered: "none", confirmed: "none", factors: 0 });
    await page.reload();
    await expect(card(page, MFA.setup.title)).toBeVisible();
    await expect(button(page, MFA.setup.later)).toHaveCount(0);
    await button(page, WORDS.de.admin.gate.switchAccount).click();
    await page.waitForURL(/\/de\/login/);
    await typedSignIn(page, owner.email);
    await page.waitForURL("**/de/app");
    await page.goto("/de/admin");
    await button(page, MFA.setup.start).click();
    const secret = await shownKey(page);
    await codeBox(page).fill(totp(secret));
    await expect(inConsole(page)).toBeVisible();
    expect((await secondStep(owner)).registered).not.toBe("none");
    expect(await logged("member.mfa_reset", owner.id)).toHaveLength(1);

    // "Nothing works": off, always. The code from the e-mail is enough again.
    await sql("select public.team_mfa_require(false);");
    try {
      await signIn(page, owner.email, "/de/admin");
      await button(page, MFA.code.skip).click();
      await expect(inConsole(page)).toBeVisible();
    } finally {
      await setMfaRequired(true);
    }
  });

  test("G7: a factor removed at Supabase: the open console refuses the next action, says the second step is gone, and an owner's reset is the way back @real @global", async ({ page, browser }) => {
    const watched = await customer("must-note", "Nora Notiz");
    const member = await createTeamMember("must-gone", "admin");
    await signInTeam(page, member, `/de/admin/customers/${watched.id}`);
    await page.getByRole("tab", { name: "Notizen" }).click();
    await page.getByRole("textbox").fill("Bitte zurückrufen");
    expect((await service().auth.admin.mfa.deleteFactor({ id: member.factorId, userId: member.id })).error).toBeNull();
    await button(page, "Notiz speichern").click();
    await expect(card(page, MFA.lost.title)).toBeVisible();
    await expect(button(page, MFA.setup.later)).toHaveCount(0);
    expect((await service().from("customer_notes").select("id").eq("customer_id", watched.id)).data).toEqual([]);

    const owner = await createTeamMember("must-helps", "owner");
    const context = await browser.newContext();
    const desk = await context.newPage();
    await signInTeam(desk, owner, "/de/admin/team");
    const row = teamRow(desk, member.email);
    await expect(row).toContainText(WORDS.de.admin.team.mfaLost);
    await resetButton(row).click();
    await button(desk.getByRole("alertdialog"), WORDS.de.admin.team.mfaResetConfirm).click();
    await expect(row).toContainText(WORDS.de.admin.team.mfaMissing);
    await context.close();

    await openAs(page, await mailboxClient(member), "/de/admin");
    await button(page, MFA.setup.start).click();
    await codeBox(page).fill(totp(await shownKey(page)));
    await expect(inConsole(page)).toBeVisible();
  });
});
