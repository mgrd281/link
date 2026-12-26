import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * Settings › Versionen (ADR 0120) on the demo build: the page's earlier versions (kept in this browser's storage under
 * linkyo.demo.v1), one opened in a sheet as the page looked then, and restored after a question into the working copy
 * (one step to undo, the page as it was now kept as a version first, the visibility settings untouched). Desktop and
 * mobile, German and Arabic, axe on the screen, the sheet and the question. Real accounts: the store's reads and the SQL
 * are covered by unit tests and supabase/tests/version_history.test.sql.
 *
 *   npx playwright test versions-app.spec.ts --project desktop --project mobile
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const STORAGE_KEY = "linkyo.demo.v1";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.VERSIONS_SHOTS ?? "";
const stubEnabled = process.env.E2E_STUB === "1";

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const heading = (page: Page) => page.locator("#main h1").first();
const toasts = (page: Page) => page.locator("[role=region][aria-label$='(F8)'] li[data-state=open]");

async function signedIn(page: Page, locale: Locale) {
  const name = `vr-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(heading(page)).toBeVisible();
  return MESSAGES[locale];
}

interface StoredPage {
  profile: { bio?: string; displayName: string; visibility?: Record<string, unknown> | undefined };
  blocks: { id: string; type: string; title?: string }[];
}
interface StoredDb {
  session: { accountId: string };
  sites: Record<string, { page: StoredPage; theme: Record<string, unknown>; updatedAt: string }>;
  versions?: Record<string, { id: number; createdAt: string; savedAt: string; snapshot: { page: StoredPage; theme: Record<string, unknown> } }[]>;
}

/**
 * The page now: bio "Jetzt", a link "Tickets", out of search engines. Two versions: "Früher" (a day ago, a link
 * "Merch") and "Noch früher" (a week ago). Then a reload, so the dashboard reads them.
 */
async function seed(page: Page) {
  await page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as StoredDb;
    const id = db.session.accountId;
    const site = db.sites[id];
    if (!site) throw new Error("no site");
    const link = (blockId: string, title: string) => ({ id: blockId, type: "link", title, url: `https://example.com/${blockId}`, visible: true, highlight: false });
    site.page.profile.bio = "Jetzt";
    site.page.profile.visibility = { search: false };
    site.page.blocks = [link("l-tickets", "Tickets")];
    const day = 86_400_000;
    const version = (ago: number, bio: string, blocks: ReturnType<typeof link>[]) => ({
      id: Date.now() - ago,
      createdAt: new Date(Date.now() - ago + 60_000).toISOString(),
      savedAt: new Date(Date.now() - ago).toISOString(),
      snapshot: { page: { ...site.page, profile: { ...site.page.profile, bio, visibility: undefined }, blocks }, theme: site.theme },
    });
    db.versions = { ...db.versions, [id]: [version(day, "Früher", [link("l-merch", "Merch")]), version(7 * day, "Noch früher", [])] };
    window.localStorage.setItem(key, JSON.stringify(db));
  }, STORAGE_KEY);
  await page.reload();
  await expect(heading(page)).toBeVisible();
}

const stored = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as StoredDb;
    const id = db.session.accountId;
    return { page: db.sites[id]?.page, versions: db.versions?.[id] ?? [] };
  }, STORAGE_KEY);

async function axe(page: Page, include?: string) {
  // Measured mid-fade, a sheet's text reads as too faint: wait for the running animations that end (a skeleton's pulse
  // or a live dot never does) to end first.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity))
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const builder = new AxeBuilder({ page }).withTags(WCAG);
  const results = await (include ? builder.include(include) : builder).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });
}

test.describe("Settings › Versions (ADR 0120)", () => {
  test.skip(stubEnabled, "Runs on the demo build: it signs in with the demo code.");

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: list, preview, the question, restore, undo; mirrored in Arabic; axe`, async ({ page }) => {
      const m = await signedIn(page, locale);
      const v = m.app.versions;
      await seed(page);

      // From Settings › Deine Seite: a row of the list, or on a laptop the panel beside it (ADR 0135).
      await page.goto(`/${locale}/app/settings`);
      await page.locator("#main, #nav-panel").getByRole("link", { name: m.app.settings.panes.versions, exact: true }).filter({ visible: true }).first().click();
      await page.waitForURL(`**/${locale}/app/settings/versions`);
      await expect(heading(page)).toHaveText(v.title);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");

      // Newest first, each with how long ago and when (a <time> with the moment it was saved).
      const list = page.locator('section[aria-labelledby="versions-list"]');
      await expect(page.locator("#versions-list")).toHaveText(v.groups.list);
      const rows = list.getByRole("button");
      await expect(rows).toHaveCount(2);
      const times = await list.locator("time").evaluateAll((elements) => elements.map((element) => element.getAttribute("datetime") ?? ""));
      expect(times).toHaveLength(2);
      expect(Date.parse(times[0] ?? "")).toBeGreaterThan(Date.parse(times[1] ?? ""));
      // Arabic keeps Latin digits, as everywhere in Linkyo.
      if (locale === "ar") await expect(rows.first()).toContainText(/\d/);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        expect(await axe(page), `${locale} ${scheme} screen`).toEqual([]);
      }
      await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
      await shot(page, `versions-${locale}`);

      // The newest version in a sheet, drawn by the page's renderer, read-only.
      await rows.first().click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      const preview = sheet.getByRole("region");
      await expect(preview).toBeVisible();
      await expect(preview).toContainText("Früher");
      await expect(preview).toContainText("Merch");
      expect(await preview.locator("[inert]").count()).toBeGreaterThan(0);
      expect(await axe(page, '[role="dialog"]'), `${locale} sheet`).toEqual([]);
      await shot(page, `versions-sheet-${locale}`);

      // Nothing has changed yet.
      expect((await stored(page)).page?.profile.bio).toBe("Jetzt");

      // The question: what happens, that the page now is kept, and (manual publishing is on for a new account) that
      // visitors see it once published. Cancel is the safe choice and has focus.
      await sheet.getByRole("button", { name: v.restore }).click();
      const question = page.getByRole("alertdialog");
      await expect(question).toBeVisible();
      await expect(question).toContainText(v.confirm.title);
      await expect(question).toContainText(v.confirm.manual);
      await expect(question.getByRole("button", { name: v.confirm.cancel })).toBeFocused();
      expect(await axe(page, '[role="alertdialog"]'), `${locale} question`).toEqual([]);
      await shot(page, `versions-question-${locale}`);
      await question.getByRole("button", { name: v.restore }).click();

      // Restored into the working copy: the version's texts and blocks, the visibility settings as they were now.
      const toast = toasts(page).filter({ hasText: v.toast.restored });
      await expect(toast).toBeVisible();
      await expect(toast).toContainText(m.app.publishing.appliedNote);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect.poll(async () => (await stored(page)).page?.profile.bio).toBe("Früher");
      const after = await stored(page);
      expect(after.page?.blocks.map((block) => block.title)).toEqual(["Merch"]);
      expect(after.page?.profile.visibility).toEqual({ search: false });
      // The page as it was before the restore is the newest version now, and the restore's own save kept nothing more.
      expect(after.versions.map((version) => version.snapshot.page.profile.bio)).toEqual(["Jetzt", "Früher", "Noch früher"]);
      await expect(rows).toHaveCount(3);

      // One step to undo it.
      await toast.getByRole("button", { name: v.undo }).click();
      await expect.poll(async () => (await stored(page)).page?.profile.bio).toBe("Jetzt");
      expect((await stored(page)).page?.blocks.map((block) => block.title)).toEqual(["Tickets"]);
      expect((await stored(page)).versions).toHaveLength(3);

      // The kept version says that the page looks like it now, and offers no restore.
      await rows.first().click();
      await expect(page.getByRole("dialog").getByText(v.sheet.same)).toBeVisible();
      await expect(page.getByRole("dialog").getByRole("button", { name: v.restore })).toHaveAttribute("aria-disabled", "true");
    });
  }

  test("no versions yet: the list says so, and how they come", async ({ page }) => {
    const m = await signedIn(page, "de");
    await page.goto("/de/app/settings/versions");
    await expect(heading(page)).toHaveText(m.app.versions.title);
    await expect(page.locator('section[aria-labelledby="versions-list"]')).toContainText(m.app.versions.empty);
    await expect(page.locator('section[aria-labelledby="versions-list"]').getByRole("button")).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
  });
});
