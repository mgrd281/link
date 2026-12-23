import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { applyCell, axe, capture, type Cell } from "./matrix";

/**
 * The team's own screens in the demo (D6): a role changes only after a question that names what the person gains and
 * loses, the activity log comes page by page with groups and a search, and the way to the team area says whose sign-in
 * it is. On a phone and a laptop; with real accounts: admin-team-failures-app.spec.ts and team-mfa-global-app.spec.ts.
 */
const TEAM_CODE = "linkyo-team-4827";
const WORDS = { de, ar } as const;
type Lang = keyof typeof WORDS;
const STORE = "linkyo.admin.v1";

/** Arabic texts carry <bdi> tags; on screen they read without them. */
const plain = (text: string) => text.replace(/<\/?bdi>/g, "");
const fill = (text: string, values: Record<string, string>) => Object.entries(values).reduce((all, [name, value]) => all.replace(`{${name}}`, value), plain(text));

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

async function owner(page: Page, lang: Lang = "de") {
  const name = `role-${unique()}`;
  await page.goto(`/${lang}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${lang}/app/welcome`);
  await page.goto(`/${lang}/admin`);
  await page.locator("#team-code").fill(TEAM_CODE);
  await page.locator("form button[type=submit]").click();
  await expect(page.locator("#team-code")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: WORDS[lang].admin.nav.label }).locator("visible=true").first()).toBeVisible();
}

/** The Team screen with Sara on it, as Editor; gives her row. */
async function withSara(page: Page, lang: Lang = "de") {
  const words = WORDS[lang].admin.team;
  const email = `sara-${unique()}@example.com`;
  await page.goto(`/${lang}/admin/team`);
  await page.getByRole("button", { name: words.add, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: words.addSheet.title });
  await sheet.locator("#member-name").fill("Sara");
  await sheet.locator("#member-email").fill(email);
  await sheet.getByRole("button", { name: words.addSheet.submit, exact: true }).click();
  await expect(page.getByText(fill(words.addSheet.added, { name: "Sara" }), { exact: true })).toBeVisible();
  await expect(sheet).toBeHidden();
  // Not by its role: an open question hides the page behind it from getByRole().
  const role = page.locator("section[aria-labelledby='members-title'] li").filter({ hasText: email }).locator("select");
  await expect(role).toHaveValue("editor");
  return { email, role };
}

const question = (page: Page, lang: Lang = "de") => page.getByRole("alertdialog", { name: fill(WORDS[lang].admin.team.roleDialog.title, { name: "Sara" }), exact: true });
const stored = (page: Page, email: string) =>
  page.evaluate(([key, who]) => (JSON.parse(localStorage.getItem(key) ?? "{}") as { members?: { email: string; role: string }[] }).members?.find((member) => member.email === who)?.role, [STORE, email] as const);
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("a member's role", () => {
  test("changes only after the question: Escape and Abbrechen leave it, and the focus is on the list again", async ({ page }) => {
    await owner(page);
    const { email, role } = await withSara(page);
    const words = de.admin.team.roleDialog;
    const names = de.admin.roles;
    const can = de.admin.permissions;
    const dialog = question(page);

    await role.focus();
    await role.selectOption("viewer");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(fill(words.body, { from: names.editor.name, to: names.viewer.name }));
    const gains = dialog.getByRole("list", { name: words.gains, exact: true });
    const loses = dialog.getByRole("list", { name: words.loses, exact: true });
    // The fourth, `bookings.view`, is named only where Linkyo has bookings.
    for (const right of [can.customers_view, can.billing_view, can.security_view]) await expect(gains.getByText(right, { exact: true })).toBeVisible();
    await expect(loses.getByRole("listitem")).toHaveText([can.pages_create, can.pages_edit]);
    await expect(dialog.getByText(words.ownerNote)).toHaveCount(0);
    // The safe answer has the focus, and the list still shows the role she has.
    await expect(dialog.getByRole("button", { name: de.admin.team.cancel, exact: true })).toBeFocused();
    await expect(role).toHaveValue("editor");

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(role).toHaveValue("editor");
    await expect(role).toBeFocused();
    expect(await stored(page, email)).toBe("editor");

    await role.selectOption("viewer");
    await dialog.getByRole("button", { name: de.admin.team.cancel, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(role).toBeFocused();
    expect(await stored(page, email)).toBe("editor");

    await role.selectOption("viewer");
    await dialog.getByRole("button", { name: words.confirm, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(fill(de.admin.team.roleChanged, { name: "Sara", role: names.viewer.name }), { exact: true })).toBeVisible();
    await expect(role).toHaveValue("viewer");
    await expect(role).toBeFocused();
    expect(await stored(page, email)).toBe("viewer");
    await page.reload();
    await expect(role).toHaveValue("viewer");
  });

  test("an owner gains everything and loses nothing: one heading, and what that means", async ({ page }) => {
    await owner(page);
    const { role } = await withSara(page);
    const words = de.admin.team.roleDialog;
    await role.selectOption("owner");
    const dialog = question(page);
    await expect(dialog.getByRole("heading", { level: 3 })).toHaveText([words.gains]);
    await expect(dialog.getByText(de.admin.permissions.team_manage, { exact: true })).toBeVisible();
    await expect(dialog.getByText(words.ownerNote, { exact: true })).toBeVisible();
  });

  for (const lang of ["de", "ar"] as const) {
    test(`${lang}: the question passes axe, and on 320 × 568 both buttons can be reached`, async ({ page, isMobile }) => {
      test.setTimeout(120_000);
      await owner(page, lang);
      const { role } = await withSara(page, lang);
      const words = WORDS[lang].admin.team;
      const dialog = question(page, lang);
      const sizes: Partial<Cell>[] = isMobile ? [{ width: 320 }, { width: 390 }] : [{ width: 1440 }];
      for (const size of sizes) {
        for (const scheme of ["light", "dark"] as const) {
          const cell: Cell = { ...size, locale: lang, scheme, motion: "reduce" };
          const at = `${String(size.width)} ${scheme}`;
          await applyCell(page, cell);
          // The longest question there is: from the most rights to the fewest, and the one with the note.
          for (const to of ["viewer", "owner"] as const) {
            await role.selectOption(to);
            await expect(dialog).toBeVisible();
            expect(await axe(page), `${at} ${to}`).toEqual([]);
            expect(await sideways(page), `${at} ${to}`).toBeLessThanOrEqual(0);
            await capture(page, "team", `role-${to}`, cell, { fullPage: false });
            for (const name of [words.cancel, words.roleDialog.confirm]) {
              const button = dialog.getByRole("button", { name, exact: true });
              await button.scrollIntoViewIfNeeded();
              await expect(button, `${at} ${to}`).toBeInViewport({ ratio: 1 });
            }
            await page.keyboard.press("Escape");
            await expect(dialog).toBeHidden();
          }
        }
      }
      await capture(page, "team", "team", { locale: lang, scheme: "dark", motion: "reduce", ...sizes.at(-1) });
    });
  }
});

/** What the demo keeps of its log: 60 entries, one every five hours, so that days have several and pages cut through one. */
async function seedLog(page: Page): Promise<{ money: number; mila: number }> {
  await page.evaluate((key) => {
    const db = JSON.parse(localStorage.getItem(key) ?? "{}") as { members?: { email: string }[] };
    const actor = db.members?.[0]?.email ?? "";
    const start = Date.now() - 60_000;
    const activity = Array.from({ length: 60 }, (_, index) => ({
      id: `entry-${String(index)}`,
      at: new Date(start - index * 5 * 60 * 60 * 1000).toISOString(),
      actor,
      action: index % 6 === 0 ? "customer.refund" : "customer.note",
      target: index % 20 === 0 ? `mila-${String(index)}` : `kunde-${String(index)}`,
      targetId: null,
    }));
    localStorage.setItem(key, JSON.stringify({ ...db, activity }));
  }, STORE);
  return { money: 10, mila: 3 };
}

test.describe("the activity log", () => {
  const words = de.admin.activity;
  const shown = (count: number) => `${String(count)} Einträge angezeigt`;
  const kind = (page: Page, name: string) => page.getByRole("radiogroup", { name: words.filter }).getByRole("radio", { name, exact: true });
  const query = (page: Page) => new URL(page.url()).search;

  test("comes page by page, by kind and by name, and Back finds the filter again", async ({ page }) => {
    await owner(page);
    const { money, mila } = await seedLog(page);
    await page.goto("/de/admin/activity");
    const status = page.locator("#main").getByRole("status");
    const entries = page.locator("#main time");
    await expect(status).toHaveText(shown(50));
    await expect(entries).toHaveCount(50);
    // Not the whole log yet, so nothing says so.
    await expect(page.getByText(words.end, { exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: words.more, exact: true }).click();
    await expect(status).toHaveText(shown(60));
    await expect(entries).toHaveCount(60);
    await expect(page.getByRole("button", { name: words.more, exact: true })).toHaveCount(0);
    // The last sentence took the button's place, and its focus.
    await expect(page.getByText(words.end, { exact: true })).toBeFocused();
    // A day the page cut through is one card.
    const days = await page.locator("#main section h2").allTextContents();
    expect(days.length).toBeGreaterThan(10);
    expect(new Set(days).size).toBe(days.length);

    await kind(page, words.filters.money).click();
    await expect(status).toHaveText(shown(money));
    await expect(page.getByText(words.endFiltered, { exact: true })).toBeVisible();
    await expect.poll(() => query(page)).toBe("?kind=money");

    await page.locator("#activity-search").fill("mila");
    // Both hold: of the entries about Mila one is a refund.
    await expect(status).toHaveText("1 Eintrag angezeigt");
    await kind(page, words.filters.all).click();
    await expect(status).toHaveText(shown(mila));
    // What somebody searches for is never in the address.
    await expect.poll(() => query(page)).toBe("?q=1");
    await page.locator("#activity-search").fill("gibt es nicht");
    await expect(page.getByText(words.noMatch, { exact: true })).toBeVisible();
    await expect(page.getByText(words.empty, { exact: true })).toHaveCount(0);
    await page.locator("#activity-search").fill("");

    await kind(page, words.filters.money).click();
    await expect.poll(() => query(page)).toBe("?kind=money");
    await page.goto("/de/admin/team");
    await expect(page.getByRole("heading", { level: 1, name: de.admin.team.title })).toBeVisible();
    await page.goBack();
    await expect(kind(page, words.filters.money)).toBeChecked();
    await expect(status).toHaveText(shown(money));
  });

  for (const lang of ["de", "ar"] as const) {
    test(`${lang}: passes axe and stays inside the screen, with entries and without`, async ({ page, isMobile }) => {
      test.setTimeout(120_000);
      await owner(page, lang);
      await seedLog(page);
      const sizes = isMobile ? [320, 390] : [1440, 768];
      for (const width of sizes) {
        for (const scheme of ["light", "dark"] as const) {
          const cell: Cell = { width, locale: lang, scheme, motion: "reduce" };
          await applyCell(page, cell);
          for (const [name, address] of [["log", "?kind=money"], ["log-all", ""]] as const) {
            await page.goto(`/${lang}/admin/activity${address}`);
            await expect(page.locator("#main time").first()).toBeVisible();
            expect(await axe(page), `${name} ${String(width)} ${scheme}`).toEqual([]);
            expect(await sideways(page), `${name} ${String(width)} ${scheme}`).toBeLessThanOrEqual(0);
            await capture(page, "team", name, cell);
          }
        }
      }
      await page.locator("#activity-search").fill("nobody-of-that-name");
      await expect(page.getByText(plain(WORDS[lang].admin.activity.noMatch), { exact: true })).toBeVisible();
      expect(await axe(page)).toEqual([]);
      await capture(page, "team", "log-none", { width: sizes.at(-1) ?? 390, locale: lang, scheme: "dark", motion: "reduce" });
    });
  }
});

test.describe("the way to the team area", () => {
  for (const lang of ["de", "ar"] as const) {
    test(`${lang}: says that it is the team's, and invites nobody to make a page`, async ({ page }) => {
      const words = WORDS[lang].auth.login;
      await page.goto(`/${lang}/login?next=%2Fadmin`);
      await expect(page.getByRole("heading", { level: 1, name: words.teamTitle, exact: true })).toBeVisible();
      await expect(page.getByText(words.teamLead, { exact: true })).toBeVisible();
      await expect(page.locator("#main").getByRole("link", { name: words.signup, exact: true })).toHaveCount(0);
      await expect(page.getByText(words.noAccount)).toHaveCount(0);
      expect(await axe(page)).toEqual([]);
      await capture(page, "team", "login", { locale: lang, scheme: "light", motion: "reduce" });

      // Everybody else's sign-in is as it was.
      await page.goto(`/${lang}/login`);
      await expect(page.getByRole("heading", { level: 1, name: words.title, exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: words.signup, exact: true })).toBeVisible();
    });
  }
});
