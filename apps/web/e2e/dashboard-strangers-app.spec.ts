import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { bookingsOn } from "./bookings";
import { actions, fromMore, openAdd, openDemo, ready, visibleButton } from "./bookings-dashboard";
import { realEnabled } from "./real";

/**
 * What people who saw the dashboard for the first time ran into (phase D5): numbers that stayed old until a reload,
 * typed values that went without a word, a focus that fell to the page, and words over each other on a small phone.
 * Demo mode, both projects.
 */

const PHONE = { width: 390, height: 844 };
const BOOKINGS = "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.";
const words = de.app.bookings;

const tab = (page: Page, name: string) => page.locator("[data-bookings-place]").getByRole("tab", { name, exact: true });
/** The pane `name`: by its tab on phones, by the section panel on laptops. */
async function openPane(page: Page, name: "services" | "hours" | "options" | "overview") {
  const label = words.panes[name];
  const panel = page.locator("#nav-panel").getByRole("link", { name: label, exact: true });
  if (await panel.isVisible()) await panel.click();
  else await tab(page, label).click();
  await ready(page, name);
}
/** Home without a load: by the tab bar, or by the way back in the top bar. */
async function toHome(page: Page) {
  await page.getByRole("link", { name: new RegExp(`(^|: )${de.app.nav.home}$`) }).locator("visible=true").first().click();
  await page.waitForURL("**/de/app");
}
const question = (page: Page) => page.getByRole("alertdialog", { name: de.app.edit.discardTitle });
const focused = (target: Locator) => target.evaluate((element) => element.contains(document.activeElement));

/** The words inside `scope` that are cut, or stand over other words beside them. */
const crowded = (scope: Locator) =>
  scope.evaluate((root) => {
    const texts: { text: string; box: DOMRect }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!node.textContent?.trim() || !parent || parent.closest(".sr-only") || !parent.checkVisibility()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      texts.push({ text: node.textContent.trim(), box: range.getBoundingClientRect() });
    }
    const over: string[] = [];
    for (const [index, a] of texts.entries())
      for (const b of texts.slice(index + 1))
        if (a.box.left < b.box.right - 1 && b.box.left < a.box.right - 1 && a.box.top < b.box.bottom - 1 && b.box.top < a.box.bottom - 1) over.push(`${a.text} / ${b.text}`);
    return over;
  });

test.describe("Buchungen, as a stranger uses it", () => {
  test.skip(realEnabled, "Demo mode.");
  test.skip(!bookingsOn, BOOKINGS);
  test.beforeEach(async ({ page }) => {
    test.setTimeout(150_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("a request answered in Buchungen is gone from Home at once", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await openDemo(page);
    await toHome(page);
    const notice = page.locator('[data-home-notice="request"]');
    await expect(notice).toBeVisible();
    await notice.getByRole("link").click();
    await ready(page, "overview");
    const sheet = page.getByRole("dialog").filter({ has: page.locator("[data-booking-detail]") });
    await actions(sheet).getByRole("button", { name: "Annehmen", exact: true }).click();
    await expect(actions(sheet).getByRole("button", { name: "Annehmen", exact: true })).toHaveCount(0);
    await visibleButton(sheet, "Schließen").click();
    await expect(sheet).toBeHidden();
    await toHome(page);
    // The card under it has read the state, so the notice would stand here by now.
    await expect(page.locator("#main").getByRole("heading", { name: words.home.next.title })).toBeVisible();
    await expect(notice).toHaveCount(0);
  });

  test("the weekly hours and the texts are kept while another pane is open, and thrown away only by „Verwerfen“", async ({ page }) => {
    await openDemo(page, { pane: "hours" });
    const from = page.locator("[data-week-editor]").getByLabel(/^Montag, Zeitraum 1: von/);
    const save = page.getByRole("button", { name: words.hours.week.save, exact: true });
    const before = await from.inputValue();
    await expect(save).toHaveAttribute("aria-disabled", "true");
    await from.fill("06:15");
    await expect(save).not.toHaveAttribute("aria-disabled", "true");
    await openPane(page, "options");
    const policy = page.getByLabel(words.options.texts.policy);
    await policy.fill("Bis 24 Stunden vorher kostenlos.");
    await openPane(page, "hours");
    await expect(from).toHaveValue("06:15");
    // Saving keeps the focus on the button, which then rests.
    await save.focus();
    await page.keyboard.press("Enter");
    await expect(save).toHaveAttribute("aria-disabled", "true");
    await expect(save).toBeFocused();
    await expect(from).toHaveValue("06:15");
    await from.fill("07:00");
    await page.getByRole("button", { name: words.hours.week.reset, exact: true }).click();
    await expect(from).toHaveValue("06:15");
    await expect(save).toBeFocused();
    expect(before).not.toBe("06:15");
    await openPane(page, "options");
    await expect(policy).toHaveValue("Bis 24 Stunden vorher kostenlos.");
  });

  test("a sheet asks before it throws typed values away, starts on its own first field and shows the first mistake", async ({ page }) => {
    await openDemo(page);
    // Buchung eintragen: nothing typed closes at once.
    let sheet = await openAdd(page);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    sheet = await openAdd(page);
    await expect.poll(() => focused(sheet)).toBe(true);
    await visibleButton(sheet, words.add.save).click();
    await expect(sheet.locator("[aria-invalid=true]").first()).toBeFocused();
    await sheet.getByLabel("Name", { exact: true }).fill("Kim Neu");
    await page.keyboard.press("Escape");
    await expect(question(page)).toBeVisible();
    await question(page).getByRole("button", { name: de.app.edit.keepEditing, exact: true }).click();
    await expect(sheet.getByLabel("Name", { exact: true })).toHaveValue("Kim Neu");
    await visibleButton(sheet, de.app.edit.cancel).click();
    await question(page).getByRole("button", { name: de.app.edit.discard, exact: true }).click();
    await expect(sheet).toBeHidden();

    // Abwesenheit: the switch's hidden checkbox takes no focus, so the sheet itself or its first field has it.
    await fromMore(page, words.timeOff.title);
    const away = page.getByRole("dialog", { name: words.timeOff.title });
    await expect(away.locator("[data-time-off-form]")).toBeVisible();
    await expect.poll(() => focused(away)).toBe(true);
    await away.getByLabel(words.timeOff.label).fill("Urlaub");
    await page.keyboard.press("Escape");
    await question(page).getByRole("button", { name: de.app.edit.discard, exact: true }).click();
    await expect(away).toBeHidden();
  });

  test("a row that removes itself hands the focus on, and an arrow at its end keeps it", async ({ page }) => {
    await openDemo(page, { pane: "hours" });
    const week = page.locator("[data-week-editor]");
    await week.getByRole("button", { name: words.hours.week.addRange }).first().click();
    const removes = week.locator("[data-row-remove]");
    const count = await removes.count();
    await removes.last().focus();
    await page.keyboard.press("Enter");
    await expect(removes).not.toHaveCount(count);
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("BUTTON");

    await openPane(page, "services");
    const down = page.locator("[data-bookings-services]").getByRole("button", { name: /nach unten/ });
    if ((await down.count()) > 1) {
      const last = down.nth((await down.count()) - 2);
      const name = (await last.getAttribute("aria-label")) ?? "";
      await last.focus();
      await page.keyboard.press("Enter");
      const moved = page.getByRole("button", { name, exact: true });
      await expect(moved).toHaveAttribute("aria-disabled", "true");
      await expect(moved).toBeFocused();
    }
  });

  test("the arrow keys walk through the panes without a step for „Zurück“ each", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await openDemo(page);
    const steps = await page.evaluate(() => window.history.length);
    await tab(page, words.panes.overview).focus();
    await page.keyboard.press("ArrowRight");
    await ready(page, "services");
    await expect(page).toHaveURL(/\/app\/bookings\/services$/);
    expect(await page.evaluate(() => window.history.length)).toBe(steps);
    await tab(page, words.panes.hours).click();
    await ready(page, "hours");
    expect(await page.evaluate(() => window.history.length)).toBe(steps + 1);
  });

  test("an unfinished legal notice is named as what is missing, never as something to publish", async ({ page }) => {
    await openDemo(page, { pane: "options" });
    const fix = page.locator("[data-legal-fix]");
    await expect(fix.or(page.locator("[data-bookings-options]")).first()).toBeVisible();
    if ((await fix.count()) === 0) return;
    await fix.getByLabel(/Anschrift/).fill("Lindenstraße 4, 10969 Berlin");
    await fix.getByRole("button", { name: words.options.legal.save }).click();
    await expect(page.locator("[data-bookings-options]")).not.toContainText(words.options.reasons.publish);
  });

  for (const width of [320, 340, 360] as const) {
    test(`the filter's words stand apart at ${String(width)} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openDemo(page);
      const filter = page.getByRole("radiogroup", { name: words.filter.label }).or(page.locator("[data-bookings-overview] [role=group]")).first();
      await expect(filter).toBeVisible();
      expect(await crowded(filter)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    });
  }
});

test.describe("the dashboard on a small phone", () => {
  test.skip(realEnabled, "Demo mode.");
  const MESSAGES = { de, ar } as const;

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: Settings' rows keep their names and values apart at 320 px, and each says its state`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await openDemoAccount(page, locale);
      await page.goto(`/${locale}/app/settings`);
      await expect(page.locator("#main h1").first()).toBeVisible();
      expect(await crowded(page.locator("#main"))).toEqual([]);
      const row = page.locator("#main").getByRole("link", { name: new RegExp(`^${MESSAGES[locale].app.settings.rows.visibility}`) });
      await expect(row).toContainText(MESSAGES[locale].app.visibility.state.public);
      // Light, dark and automatic stand whole beside each other: nothing scrolls under the edge.
      const appearance = page.locator("#main").getByRole("radiogroup", { name: MESSAGES[locale].app.settings.theme, exact: true });
      await expect(appearance).toBeVisible();
      expect(await appearance.evaluate((track) => track.scrollWidth - track.clientWidth)).toBeLessThanOrEqual(0);
    });
  }

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: the publish sheet's title stands whole at 320 px, clear of its two buttons`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await openDemoAccount(page, locale);
      const m = MESSAGES[locale].app.publishing;
      await page.goto(`/${locale}/app/design`);
      await page.locator("section").filter({ has: page.getByRole("tab") }).first().getByRole("radio").nth(2).check({ force: true });
      await page.getByRole("button", { name: new RegExp(`^(${m.button}|${m.buttonLong})`) }).locator("visible=true").first().click();
      const sheet = page.getByRole("dialog").filter({ has: page.locator("[data-publish-sheet]") });
      await expect(sheet).toBeVisible();
      const title = sheet.getByRole("heading").first();
      expect(await title.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
      expect(await crowded(sheet)).toEqual([]);
    });
  }

  test("Design: „Alles zurücksetzen“ pressed with a key leaves the focus beside it", async ({ page }) => {
    await openDemoAccount(page, "de");
    await page.goto("/de/app/design");
    const panel = page.locator("section").filter({ has: page.getByRole("tab") }).first();
    await panel.getByRole("radio").nth(2).check({ force: true });
    const reset = panel.getByRole("button", { name: de.app.design.resetAll }).locator("visible=true");
    await reset.focus();
    await page.keyboard.press("Enter");
    await expect(reset).toHaveCount(0);
    await expect(panel.getByRole("tab", { selected: true })).toBeFocused();
  });

  test("Settings › Veröffentlichen says what the switch's position means, on and off", async ({ page }) => {
    await openDemoAccount(page, "de");
    await page.goto("/de/app/settings/publishing");
    const words = de.app.publishing.setting;
    const main = page.locator("#main");
    const toggle = page.getByRole("switch", { name: words.label });
    if (await toggle.isChecked()) {
      await expect(main).toContainText(words.hint);
      await expect(main).toContainText(words.demo);
      await toggle.click();
      const ask = page.getByRole("alertdialog");
      if (await ask.isVisible()) await ask.getByRole("button", { name: words.offConfirm }).click();
      await expect(toggle).not.toBeChecked();
    }
    await expect(main).toContainText(words.off);
    await expect(main).toContainText(words.demoOff);
    await expect(main).not.toContainText(words.hint);
    await expect(main).not.toContainText(/Sofort gelten immer/);
    // Its name stands once: the way to the article has words of its own.
    await expect(main.getByText(words.label, { exact: true })).toHaveCount(1);
  });
});

/** Signs up a demo account, past the welcome flow, without Buchungen. */
async function openDemoAccount(page: Page, locale: "de" | "ar") {
  const name = `sg-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: { de, ar }[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
}
