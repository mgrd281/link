import { expect, test, type Page } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { keepBack, scriptWith } from "./late-files";

/**
 * Sheets that come in a file of their own (ADR 0137): the profile, in the editor and in Settings, and the media kit's six.
 * Their buttons used to open them at once. So the file is fetched once the screen stands, a sheet that comes late never
 * opens over something else, and one whose file does not come takes nothing with it. On the demo; the rules alone:
 * src/features/app/sheet-file.test.ts.
 */

const app = de.app;
const kit = app.mediaKit;
const COULD_NOT = app.invite.sheet.errors.serverError;
/** What only the profile's form asks for, and what only one of the kit's sheets does. */
const PROFILE = /\("nameRequired"\)/;
const KIT = /\("workHint"\)/;

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const heading = (page: Page) => page.locator("#main h1").first();
const dialogs = (page: Page) => page.getByRole("dialog");
const profile = (page: Page) => page.getByRole("dialog", { name: app.profile.title, exact: true });

async function signedIn(page: Page): Promise<void> {
  const name = `ls-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/de/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL("**/de/app/welcome");
  await page.getByRole("button", { name: app.welcome.skip }).click();
  await page.waitForURL("**/de/app");
  await expect(heading(page)).toBeVisible();
}

const SCREENS = [
  { name: "the editor", path: "/de/app/editor", file: PROFILE, press: (page: Page) => page.locator("#main").getByRole("button", { name: app.editor.editProfile }).first(), title: app.profile.title },
  { name: "Settings", path: "/de/app/settings", file: PROFILE, press: (page: Page) => page.locator("#main").getByRole("button", { name: app.settings.rows.profile }).first(), title: app.profile.title },
  { name: "the media kit", path: "/de/app/media-kit", file: KIT, press: (page: Page) => page.locator("#main").getByRole("button", { name: kit.reach.add, exact: true }), title: kit.reach.addTitle },
];

for (const { name, path, file, press, title } of SCREENS) {
  test.describe(name, () => {
    test("has its sheet once it stands: a press opens it offline, too", async ({ page, context }) => {
      await signedIn(page);
      const fetched = scriptWith(page, file);
      await page.goto(path);
      await expect(press(page)).toBeVisible();
      await fetched;
      await page.waitForLoadState("networkidle");
      await context.setOffline(true);
      await press(page).click();
      await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
      await expect(heading(page)).toBeAttached();
    });

    test("a file that does not come: a sentence says so, the screen stays, and a later press opens the sheet", async ({ page }) => {
      await signedIn(page);
      const away = await keepBack(page, file, "refuse");
      await page.goto(path);
      const before = await heading(page).textContent();
      await expect.poll(() => away.kept.length).toBeGreaterThan(0);
      await press(page).click();
      await expect(page.getByText(COULD_NOT, { exact: true }).first()).toBeVisible();
      await expect(heading(page)).toHaveText(before ?? "");
      await expect(page.getByRole("heading", { name: app.crash.title })).toHaveCount(0);
      await expect(dialogs(page)).toHaveCount(0);
      away.release();
      await press(page).click();
      await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
    });
  });
}

test("a press while the file is on its way opens the sheet when it is there, a second press on the same button too", async ({ page }) => {
  await signedIn(page);
  const late = await keepBack(page, PROFILE, "hold");
  await page.goto("/de/app/editor");
  const button = SCREENS[0]?.press(page);
  if (!button) throw new Error("no button");
  await button.click();
  await expect.poll(() => late.kept.length).toBeGreaterThan(0);
  await button.click();
  await expect(dialogs(page)).toHaveCount(0);
  late.release();
  await expect(profile(page)).toBeVisible();
  await expect(dialogs(page)).toHaveCount(1);
});

test("another button pressed meanwhile: its sheet alone is there, also when the file has come", async ({ page }) => {
  await signedIn(page);
  const late = await keepBack(page, PROFILE, "hold");
  await page.goto("/de/app/editor");
  await SCREENS[0]?.press(page).click();
  await expect.poll(() => late.kept.length).toBeGreaterThan(0);
  await page.getByRole("button", { name: new RegExp(`^(${app.nav.add}|${app.editor.addFirst})$`) }).locator("visible=true").first().click();
  await expect(dialogs(page)).toHaveCount(1);
  const fetched = scriptWith(page, PROFILE);
  late.release();
  await fetched;
  await page.waitForTimeout(500);
  await expect(dialogs(page)).toHaveCount(1);
  await expect(profile(page)).toHaveCount(0);
});

test("somebody types on in the media kit: the sentence stays whole, and no sheet comes over it", async ({ page }) => {
  await signedIn(page);
  const late = await keepBack(page, KIT, "hold");
  await page.goto("/de/app/media-kit");
  await SCREENS[2]?.press(page).click();
  await expect.poll(() => late.kept.length).toBeGreaterThan(0);
  const intro = page.getByLabel(kit.intro.label, { exact: true });
  await intro.click();
  await page.keyboard.type("Ich mache ");
  const fetched = scriptWith(page, KIT);
  late.release();
  await fetched;
  await page.waitForTimeout(500);
  await page.keyboard.type("Musik.");
  await expect(intro).toHaveValue("Ich mache Musik.");
  await expect(dialogs(page)).toHaveCount(0);
  await SCREENS[2]?.press(page).click();
  await expect(page.getByRole("dialog", { name: kit.reach.addTitle, exact: true })).toBeVisible();
});
