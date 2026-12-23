import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import { literal } from "./db";
import { clearMail, mail, typedSignIn } from "./mailpit";
import { axe } from "./matrix";
import { clientAs, createTeamMember, enrolFactor, expect, mailboxClient, openAs, PUBLISHABLE_KEY, realEnabled, service, sessionClient, signIn, signInTeam, SUPABASE_URL, teamClientAs, test, tokenOf, totp, type RealAccount } from "./real";
import { button, card, codeBox, inConsole, isolated, LOCALES, MFA, newMember, plain, resetButton, secondStep, shot, shownKey, sideways, smallTargets, sql, teamRow, WORDS, wrongTotp } from "./team-mfa";

/**
 * The team's second step while it is no must (ADR 0128, H2.1), on real accounts: setting it up with a code from an
 * authenticator app, the next sign-in, everything that does not count as proof of the mailbox, a reset by an owner, and
 * the way past every card. With the must on: e2e/team-mfa-global-app.spec.ts.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

/** Signed in with the proof that the code from the mailbox was typed, `minutesAgo` minutes ago, at the gate. */
async function atTheGate(page: Page, account: RealAccount, { minutesAgo = 0, locale = "de" }: { minutesAgo?: number; locale?: string } = {}): Promise<void> {
  const client = await mailboxClient(account);
  if (minutesAgo > 0) await sql(`update public.team_mail_proofs set proven_at = now() - ${literal(`${String(minutesAgo)} minutes`)}::interval where user_id = ${literal(account.id)};`);
  await openAs(page, client, `/${locale}/admin`);
}

/** From the set-up card into the console: the key, a code for it, and that code typed. */
async function setItUp(page: Page): Promise<string> {
  await button(page, MFA.setup.start).click();
  const secret = await shownKey(page);
  await codeBox(page).fill(totp(secret));
  await expect(inConsole(page)).toBeVisible();
  return secret;
}

test.describe("the way in from outside @real", () => {
  // The public sign-in offers no password (programme D3.5): the team's way in is its own address.
  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: signed out at a team address, a member is offered the password and comes back to it, with the password as with a code @real`, async ({ page }) => {
      const words = WORDS[locale].auth.login;
      const member = await newMember("mfa-way", "viewer");
      const password = `pw-${member.username}-Linkyo`;
      const { error } = await service().auth.admin.updateUserById(member.id, { password });
      expect(error).toBeNull();

      await page.goto(`/${locale}/login`);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("#login-email")).toBeVisible();
      await expect(button(page, words.withPassword)).toHaveCount(0);

      await page.goto(`/${locale}/admin/activity`);
      await page.waitForURL(`**/${locale}/login?next=%2Fadmin%2Factivity`);
      await button(page, words.withPassword).click();
      await expect(page.locator("#login-password")).toBeFocused();
      await page.locator("#login-email").fill(member.email);
      await page.locator("#login-password").fill(password);
      await button(page, words.passwordSubmit).click();
      await page.waitForURL(`**/${locale}/admin/activity`);
      await expect(card(page, WORDS[locale].admin.mfa.setup.title)).toBeVisible();

      await page.context().clearCookies();
      await page.evaluate(() => {
        window.localStorage.clear();
        window.sessionStorage.clear();
      });
      await clearMail(page, member.email);
      await page.goto(`/${locale}/admin/activity`);
      await page.waitForURL(`**/${locale}/login?next=%2Fadmin%2Factivity`);
      await page.locator("#login-email").fill(member.email);
      await button(page, words.submit).click();
      await codeBox(page).fill((await mail(page, member.email)).code);
      await page.waitForURL(`**/${locale}/admin/activity`);
      await expect(card(page, WORDS[locale].admin.mfa.setup.title)).toBeVisible();
    });
  }
});

test.describe("the team's second step, no must yet @real", () => {
  test("M1: a new owner meets the set-up card; Später opens the console, and a reload asks again @real", async ({ page }) => {
    const owner = await newMember("mfa-new", "owner");
    await signIn(page, owner.email, "/de/admin");
    await expect(card(page, MFA.setup.title)).toBeFocused();
    await expect(page.locator("main")).toContainText(plain(MFA.setup.lead));
    await button(page, MFA.setup.later).click();
    await expect(inConsole(page)).toBeVisible();
    await page.reload();
    await expect(card(page, MFA.setup.title)).toBeVisible();
    await expect(inConsole(page)).toHaveCount(0);
  });

  test("M2: signed in with the typed code, a member scans or copies the key, types a code and is in; the Team screen and the log say so @real", async ({ page }) => {
    const owner = await newMember("mfa-set", "owner");
    await typedSignIn(page, owner.email);
    await page.waitForURL("**/de/app");
    await page.goto("/de/admin");
    await button(page, MFA.setup.start).click();
    await expect(page.getByRole("img", { name: plain(MFA.setup.qr), exact: true })).toBeVisible();
    // The card turned to its next part: its heading has the focus, and the lead says what to do now.
    await expect(card(page, MFA.setup.title)).toBeFocused();
    await expect(page.locator("main")).toContainText(plain(MFA.setup.scan));
    const secret = await shownKey(page);
    await codeBox(page).fill(totp(secret));
    await expect(inConsole(page)).toBeVisible();

    const { registered, confirmed, factors } = await secondStep(owner);
    expect(registered).not.toBe("none");
    expect({ confirmed, factors }).toEqual({ confirmed: registered, factors: 1 });
    // Past the gate for as long as this session lasts: a full load asks nothing.
    await page.goto("/de/admin/team");
    const today = new Intl.DateTimeFormat("de", { day: "numeric", month: "short", year: "numeric" }).format(new Date());
    await expect(teamRow(page, owner.email)).toContainText(WORDS.de.admin.team.mfaSince.replace("{date}", today));
    await page.goto("/de/admin/activity");
    // Every test account has this name; whose line it is, the log's own row says.
    await expect(page.locator("main")).toContainText(WORDS.de.admin.activity.actions.member_mfa.replace("{actor}", "Real Creator"));
    const { data: logged } = await service().from("audit_log").select("actor").eq("action", "member.mfa").eq("target_id", owner.id);
    expect(logged).toEqual([{ actor: owner.email }]);
  });

  test("M3: a wrong code says so at the field and keeps the card and its key; the right one works @real", async ({ page }) => {
    const member = await newMember("mfa-wrong", "admin");
    await atTheGate(page, member);
    await button(page, MFA.setup.start).click();
    const secret = await shownKey(page);
    await codeBox(page).fill(wrongTotp(secret));
    await expect(page.getByText(plain(MFA.errors.wrong), { exact: true })).toBeVisible();
    await expect(codeBox(page)).toHaveAttribute("aria-invalid", "true");
    await expect(codeBox(page)).toBeFocused();
    await expect(codeBox(page)).toHaveValue("");
    expect((await shownKey(page)) === secret, "the same key is still there").toBe(true);
    expect((await secondStep(member)).registered).toBe("none");
    await codeBox(page).fill(totp(secret));
    await expect(inConsole(page)).toBeVisible();
  });

  test("M4: the next sign-in asks for the code; it can be skipped, and after another sign-in the code opens the console @real", async ({ page }) => {
    const member = await createTeamMember("mfa-next", "admin");
    await signIn(page, member.email, "/de/admin");
    await expect(card(page, MFA.code.title)).toBeVisible();
    await expect(codeBox(page)).toBeFocused();
    await button(page, MFA.code.skip).click();
    await expect(inConsole(page)).toBeVisible();

    await signIn(page, member.email, "/de/admin");
    await expect(card(page, MFA.code.title)).toBeVisible();
    await codeBox(page).fill(totp(member.secret));
    await expect(inConsole(page)).toBeVisible();
    await page.reload();
    await expect(inConsole(page)).toBeVisible();
  });

  test("M5: an hour after the code from the e-mail, setting up asks for a new sign-in, with no key and no factor made @real", async ({ page }) => {
    const member = await newMember("mfa-late", "admin");
    await atTheGate(page, member, { minutesAgo: 61 });
    await button(page, MFA.setup.start).click();
    await expect(card(page, MFA.mail.title)).toBeFocused();
    // The words that matter: type the code, a tap on the link does not count.
    await expect(page.locator("main")).toContainText(plain(MFA.mail.lead));
    await expect(page.getByRole("img", { name: plain(MFA.setup.qr) })).toHaveCount(0);
    await expect(codeBox(page)).toHaveCount(0);
    expect((await secondStep(member)).factors).toBe(0);
    await button(page, MFA.mail.submit).click();
    await page.waitForURL(/\/de\/login\?next=/);
  });

  test("M6: a password, a link and the iPhone app's hand-off prove no mailbox: their factor is not taken, the member is told, and an owner can reset it @real", async ({ page, browser, request }) => {
    test.setTimeout(120_000);
    const password = `Pw-${randomUUID()}`;
    const ways = {
      password: async (account: RealAccount) => {
        const { error } = await service().auth.admin.updateUserById(account.id, { password });
        expect(error).toBeNull();
        const client = sessionClient();
        expect((await client.auth.signInWithPassword({ email: account.email, password })).error).toBeNull();
        return client;
      },
      link: (account: RealAccount) => clientAs(account.email),
      handoff: async (account: RealAccount) => {
        const app = await clientAs(account.email);
        const answer = await request.post("/api/auth/handoff", { headers: { authorization: `Bearer ${await tokenOf(app)}` }, data: { deviceId: `dev_${randomUUID().replaceAll("-", "").slice(0, 12)}` } });
        expect(answer.status()).toBe(200);
        const token_hash = new URL(((await answer.json()) as { url: string }).url, "http://localhost").searchParams.get("token_hash") ?? "";
        const client = sessionClient();
        expect((await client.auth.verifyOtp({ token_hash, type: "magiclink" })).error).toBeNull();
        return client;
      },
    };
    const members: RealAccount[] = [];
    for (const [way, session] of Object.entries(ways)) {
      const member = await newMember(`mfa-${way}`, "admin");
      const client = await session(member);
      const { factorId } = await enrolFactor(client);
      expect((await client.rpc("team_mfa_register", { factor: factorId })).error?.message, way).toContain("linkyo:mailCodeRequired");
      expect(await secondStep(member), way).toEqual({ registered: "none", confirmed: factorId, factors: 1 });
      members.push(member);
    }

    // The member themselves, signed in with the typed code: told that something nobody confirmed is there, and not kept out by it.
    const member = members[0]!;
    await atTheGate(page, member);
    await expect(card(page, MFA.foreign.title)).toBeVisible();
    await expect(page.locator("main")).toContainText(plain(MFA.foreign.notMine));
    await button(page, MFA.setup.later).click();
    await expect(inConsole(page)).toBeVisible();

    const owner = await createTeamMember("mfa-resets", "owner");
    const context = await browser.newContext();
    const desk = await context.newPage();
    await signInTeam(desk, owner, "/de/admin/team");
    const row = teamRow(desk, member.email);
    await expect(row).toContainText(WORDS.de.admin.team.mfaForeign);
    await resetButton(row).click();
    await button(desk.getByRole("alertdialog"), WORDS.de.admin.team.mfaResetConfirm).click();
    await expect(row).toContainText(WORDS.de.admin.team.mfaMissing);
    expect(await secondStep(member)).toEqual({ registered: "none", confirmed: "none", factors: 0 });
    await context.close();
  });

  test("M7: an owner resets a member: they are signed out everywhere and set it up again @real", async ({ page, browser }) => {
    test.setTimeout(120_000);
    const member = await createTeamMember("mfa-lost", "admin");
    const open = await teamClientAs(member);
    const token = await tokenOf(open);
    await signInTeam(page, member, "/de/admin");
    await expect(inConsole(page)).toBeVisible();

    const owner = await createTeamMember("mfa-owner", "owner");
    const context = await browser.newContext();
    const desk = await context.newPage();
    await signInTeam(desk, owner, "/de/admin/team");
    const row = teamRow(desk, member.email);
    await expect(row).toContainText("Zweiter Schritt seit");
    await resetButton(row).click();
    const dialog = desk.getByRole("alertdialog");
    await expect(dialog).toContainText(plain(WORDS.de.admin.team.mfaResetBody));
    await button(dialog, WORDS.de.admin.team.cancel).click();
    await expect(dialog).toBeHidden();
    expect((await secondStep(member)).registered).toBe(member.factorId);
    await resetButton(row).click();
    await button(dialog, WORDS.de.admin.team.mfaResetConfirm).click();
    await expect(row).toContainText(WORDS.de.admin.team.mfaMissing);
    await expect(resetButton(row)).toHaveCount(0);
    await context.close();

    // Every session of the member is over at Supabase; a token still out reads until it runs out, while this is no must.
    expect((await open.auth.getUser()).error).not.toBeNull();
    expect((await open.auth.refreshSession()).error).not.toBeNull();
    const still = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_me`, { method: "POST", headers: { apikey: PUBLISHABLE_KEY, authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" });
    expect(await still.json()).toMatchObject({ role: "admin", mfa: { here: false, state: "none", mailFresh: false } });
    // The open console: the set-up card, which leads to a new sign-in; there the typed code is the way back.
    await page.reload();
    await button(page, MFA.setup.start).click();
    await expect(card(page, MFA.mail.title)).toBeVisible();
    await button(page, MFA.mail.submit).click();
    await page.waitForURL(/\/de\/login\?next=/);
    await typedSignIn(page, member.email);
    await page.waitForURL("**/de/app");
    await page.goto("/de/admin");
    await setItUp(page);
    const again = await secondStep(member);
    expect(again.registered).not.toBe(member.factorId);
    expect(again).toMatchObject({ confirmed: again.registered, factors: 1 });
  });

  test("M8: the member's own dashboard asks for nothing, and its menu leads to the team area @real", async ({ page }) => {
    const member = await createTeamMember("mfa-dash", "editor");
    await signIn(page, member.email, "/de/app");
    await page.waitForURL("**/de/app");
    await expect(page.locator("#main")).toBeVisible();
    await expect(codeBox(page)).toHaveCount(0);
    await page.goto("/de/app/settings");
    const team = page.locator("a[href='/de/admin']").locator("visible=true");
    await expect(team.first()).toBeVisible();
    await team.first().click();
    await expect(card(page, MFA.code.title)).toBeVisible();
  });

  test("M9: the session ended elsewhere while the code card is open: it says so, then the sign-in @real", async ({ page }) => {
    const member = await createTeamMember("mfa-ended", "admin");
    await signIn(page, member.email, "/de/admin");
    await expect(card(page, MFA.code.title)).toBeVisible();
    await sql(`delete from auth.sessions where user_id = ${literal(member.id)};`);
    await codeBox(page).fill(totp(member.secret));
    await expect(page.getByText(plain(MFA.errors.session)).first()).toBeVisible();
    await page.waitForURL(/\/de\/login\?next=/);
  });

  test("M10: every card in German, English and Arabic: axe, no sideways scrolling, touch targets, boxes left to right; no QR code before it is asked for @real", async ({ page, isMobile }) => {
    test.setTimeout(300_000);
    if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
    const [fresh, late, code, foreign, lost] = await Promise.all([
      newMember("mfa-card-a", "owner"),
      newMember("mfa-card-b", "owner"),
      createTeamMember("mfa-card-c", "owner"),
      newMember("mfa-card-d", "owner"),
      createTeamMember("mfa-card-e", "owner"),
    ]);
    await enrolFactor(await clientAs(foreign.email));
    await sql(`delete from auth.mfa_factors where user_id = ${literal(lost.id)};`);

    const files: string[] = [];
    page.on("request", (sent) => {
      if (sent.resourceType() === "script") files.push(sent.url());
    });
    const looks = async (locale: (typeof LOCALES)[number], name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      expect(await axe(page), `${name} ${locale}`).toEqual([]);
      expect(await sideways(page), `${name} ${locale}`).toEqual([]);
      expect(await smallTargets(page.locator("main")), `${name} ${locale}`).toEqual([]);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      if ((await codeBox(page).count()) > 0) expect(await codeBox(page).evaluate((input) => getComputedStyle(input).direction), `${name} ${locale}`).toBe("ltr");
      await shot(page, `${name}-${locale}`);
    };

    const cards = [
      { name: "code", member: code, title: (words: typeof MFA) => words.code.title },
      { name: "foreign", member: foreign, title: (words: typeof MFA) => words.foreign.title },
      { name: "lost", member: lost, title: (words: typeof MFA) => words.lost.title },
      { name: "setup", member: late, title: (words: typeof MFA) => words.setup.title },
    ];
    for (const { name, member, title } of cards) {
      await atTheGate(page, member, name === "setup" ? { minutesAgo: 61 } : {});
      for (const locale of LOCALES) {
        await page.goto(`/${locale}/admin`);
        const words = WORDS[locale].admin.mfa;
        await expect(card(page, title(words))).toBeVisible();
        await looks(locale, name);
        if (name !== "setup") continue;
        await button(page, words.setup.start).click();
        await expect(card(page, words.mail.title)).toBeVisible();
        await looks(locale, "mail");
      }
    }

    // The scan card: the picture's code is loaded only by the press on "Jetzt einrichten".
    await atTheGate(page, fresh);
    for (const locale of LOCALES) {
      files.length = 0;
      await page.goto(`/${locale}/admin`);
      const words = WORDS[locale].admin.mfa;
      await expect(card(page, words.setup.title)).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("img", { name: isolated(words.setup.qr) })).toHaveCount(0);
      const before = new Set(files);
      await button(page, words.setup.start).click();
      const qr = page.getByRole("img", { name: isolated(words.setup.qr) });
      await expect(qr).toBeVisible();
      expect(files.filter((file) => !before.has(file)).length, "the picture's own script comes with the press").toBeGreaterThan(0);
      // Large enough to scan, square, and dark on white whatever the theme.
      const box = await qr.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThan(160);
      expect(Math.abs((box?.width ?? 0) - (box?.height ?? 0))).toBeLessThan(2);
      await looks(locale, "scan");
    }
  });

  test("the Team screen at 390 px: no words under a member's controls, in German and Arabic @real", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const owner = await createTeamMember("mfa-rows", "owner");
    const registered = await createTeamMember("mfa-a-long-name", "admin");
    const missing = await newMember("mfa-rows-without", "viewer");
    await signInTeam(page, owner, "/de/admin/team");
    for (const locale of ["de", "ar"] as const) {
      await page.goto(`/${locale}/admin/team`);
      for (const { email } of [owner, registered, missing]) {
        const row = teamRow(page, email);
        await row.scrollIntoViewIfNeeded();
        await expect(row).toBeVisible();
        const under = await row.evaluate((element) => {
          const controls = [...element.querySelectorAll("button, select")].map((control) => control.getBoundingClientRect()).filter((box) => box.width > 0);
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          const found: string[] = [];
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const holder = node.parentElement;
            if (!holder || holder.closest("button, select, .sr-only") || node.textContent?.trim() === "") continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            // A truncated text is as wide as its box, not as its words.
            const words = range.getBoundingClientRect();
            const clip = holder.getBoundingClientRect();
            const box = { left: Math.max(words.left, clip.left), right: Math.min(words.right, clip.right), top: words.top, bottom: words.bottom };
            for (const control of controls)
              if (box.left < control.right - 1 && box.right > control.left + 1 && box.top < control.bottom - 1 && box.bottom > control.top + 1) found.push(node.textContent?.trim() ?? "");
          }
          return found;
        });
        expect(under, `${email} ${locale}`).toEqual([]);
      }
      expect(await sideways(page)).toEqual([]);
      await shot(page, `team-390-${locale}`);
    }
    expect(await axe(page)).toEqual([]);
  });
});
