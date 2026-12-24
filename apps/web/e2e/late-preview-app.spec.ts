import { expect, test, type Page } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { keepBack } from "./late-files";

/**
 * The phone beside a screen draws its page with a file of its own (features/app/preview-renderer.tsx, the media kit's
 * media-kit/kit-preview-renderer.tsx). The screen does not wait for it: the phone stands in its size, the page comes into
 * it, goes to the block that is open by then, and nothing jumps. A file that does not come takes the page in the phone
 * with it and nothing else, and is asked for again with the phone's button or by the next preview; so does a part that a
 * template brings in a file of its own (Laufbahn's index). On the demo; the frame alone: src/features/app/preview.test.tsx.
 */

const { app } = de;
/** What only the files that draw a page, or a kit, say. */
const PAGE = /"data-block-ids":/;
const KIT = /"data-media-kit":/;
/** And the file with Laufbahn's own parts (features/directions/poster/laufbahn-index.tsx). */
const LAUFBAHN = /"lb-sheet"/;
const FAR = "Der letzte Link";

let counter = 0;
const heading = (page: Page) => page.locator("#main h1").first();
/** The phone's screen in the column beside the screen; by its attribute, because an open sheet takes it from the roles. */
const phone = (page: Page) => page.locator("[data-preview-aside] [role=region]");

const crashed = (page: Page) => page.getByRole("heading", { name: app.crash.title });
const template = (page: Page, id: string) => page.locator("#main label").filter({ has: page.locator(`input[type="radio"][value="${id}"]`) }).first();

/** An account of the demo with thirteen links on its page: the last one is far below the phone's edge. */
async function signedIn(page: Page, look?: string): Promise<string> {
  const name = `lp-${Date.now().toString(36)}${(counter++).toString(36)}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/de/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL("**/de/app/welcome");
  await page.getByRole("button", { name: app.welcome.skip }).click();
  await page.waitForURL("**/de/app");
  // A new account's manual publishing goes on by itself (ADR 0098): not cut off half-way.
  await page.waitForFunction(() => (window.localStorage.getItem("linkyo.demo.v1") ?? "").includes('"release":'));
  await page.evaluate(([last, chosen]) => {
    const db = JSON.parse(window.localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { blocks: unknown[] }; theme: { template: string } }> };
    const site = db.sites[db.session.accountId];
    if (!site) throw new Error("no site");
    const link = (id: string, title: string) => ({ id, type: "link", title, url: `https://example.com/${id}`, visible: true, highlight: false });
    site.page.blocks = [...Array.from({ length: 12 }, (_, at) => link(`l-${String(at)}`, `Link ${String(at + 1)}`)), link("l-last", last)];
    if (chosen) site.theme = { ...site.theme, template: chosen };
    window.localStorage.setItem("linkyo.demo.v1", JSON.stringify(db));
  }, [FAR, look ?? ""] as const);
  return name;
}

/** Opens a page whose file is held back: "load" does not come before that file when it was asked for early. */
async function visit(page: Page, path: string) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
}

/** From the next page on: everything outside the phone that moved without somebody's hand. */
async function watchShifts(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const moved: string[] = [];
    Object.assign(window, { linkyoMoved: moved });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { hadRecentInput: boolean; sources?: { node?: Node | null }[] })[]) {
        if (entry.hadRecentInput) continue;
        for (const { node } of entry.sources ?? []) {
          const element = node instanceof Element ? node : node?.parentElement;
          if (!element?.closest("[data-preview-aside] [role=region]")) moved.push(element?.outerHTML.slice(0, 120) ?? "gone");
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  return () => page.evaluate(() => (window as unknown as { linkyoMoved: string[] }).linkyoMoved);
}

test.describe("on a laptop", () => {
  test.beforeEach(({ isMobile }) => test.skip(isMobile, "Phones have no column beside the screen."));

  for (const { name, path, file, inside } of [
    { name: "Home", path: "/de/app", file: PAGE, inside: (page: Page) => phone(page).getByText("Link 1", { exact: true }) },
    { name: "the media kit", path: "/de/app/media-kit", file: KIT, inside: (page: Page) => phone(page).locator("[data-media-kit]") },
  ]) {
    test(`${name}: the screen stands before the phone's page is there, and nothing moves when it comes`, async ({ page }) => {
      await signedIn(page);
      const late = await keepBack(page, file, "hold");
      const moved = await watchShifts(page);
      await visit(page, path);
      await expect(heading(page)).toBeVisible();
      await expect.poll(() => late.kept.length).toBeGreaterThan(0);
      await expect(phone(page)).toBeVisible();
      const before = await phone(page).boundingBox();
      await expect(inside(page)).toHaveCount(0);
      // The column beside the phone; how long it gets is its own affair (with bookings on, Home reads them meanwhile).
      const column = async () => {
        const box = await page.locator("#main").boundingBox();
        return box && { x: box.x, y: box.y, width: box.width };
      };
      const beside = await column();
      late.release();
      await expect(inside(page)).toBeVisible();
      expect(await phone(page).boundingBox()).toEqual(before);
      expect(await column()).toEqual(beside);
      expect(await moved()).toEqual([]);
    });

    test(`${name}: a file that does not come leaves the screen as it is, and the phone says so`, async ({ page }) => {
      await signedIn(page);
      const away = await keepBack(page, file, "refuse");
      await page.goto(path);
      await expect.poll(() => away.kept.length).toBeGreaterThan(0);
      await expect(phone(page).getByText(app.crash.title, { exact: true })).toBeVisible();
      await expect(heading(page)).toBeVisible();
      await expect(crashed(page)).toHaveCount(0);
      // Its button asks again, right there: nothing is loaded anew, and the keyboard stays in the phone.
      await page.evaluate(() => Object.assign(window, { linkyoStays: true }));
      const again = phone(page).getByRole("button", { name: app.crash.retry, exact: true });
      const before = away.kept.length;
      await again.click();
      await expect.poll(() => away.kept.length).toBeGreaterThan(before);
      await expect(again).toBeEnabled();
      away.release();
      await again.press("Enter");
      await expect(inside(page)).toBeVisible();
      await expect(phone(page)).toBeFocused();
      expect(await page.evaluate(() => "linkyoStays" in window)).toBe(true);
    });
  }

  test("a file that did not come is asked for again by the next screen with a phone", async ({ page }) => {
    await signedIn(page);
    const away = await keepBack(page, PAGE, "refuse");
    await page.goto("/de/app/editor");
    await expect(phone(page).getByText(app.crash.title, { exact: true })).toBeVisible();
    away.release();
    await page.locator('a[href="/de/app/design"]').locator("visible=true").first().click();
    await page.waitForURL("**/de/app/design");
    await expect(phone(page).getByText("Link 1", { exact: true })).toBeVisible();
  });

  for (const path of ["/de/app", "/de/app/editor"])
    test(`a template's own part that does not come takes the phone's page with it, and the screen stays (${path})`, async ({ page }) => {
      await signedIn(page, "laufbahn");
      const away = await keepBack(page, LAUFBAHN, "refuse");
      await page.goto(path);
      await expect.poll(() => away.kept.length).toBeGreaterThan(0);
      await expect(phone(page).getByText(app.crash.title, { exact: true })).toBeVisible();
      await expect(phone(page).getByText(app.crash.body, { exact: true })).toBeVisible();
      await expect(heading(page)).toBeVisible();
      await expect(crashed(page)).toHaveCount(0);
    });

  test("a block opened before the page is there: the page comes with that block in view, outlined", async ({ page }) => {
    await signedIn(page);
    const late = await keepBack(page, PAGE, "hold");
    await visit(page, "/de/app/editor");
    await page.locator("[data-row-edit]", { hasText: FAR }).click();
    await expect(page.getByRole("dialog", { name: app.edit.editTitle.replace("{type}", de.dashboard.types.link), exact: true })).toBeVisible();
    await expect.poll(() => late.kept.length).toBeGreaterThan(0);
    late.release();
    const open = phone(page).locator("[data-editing]");
    await expect(open).toContainText(FAR);
    await expect(open).toBeInViewport();
    expect(await phone(page).evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
  });

  test("a part of the kit chosen before the kit is there: the kit comes with that part in view", async ({ page }) => {
    await signedIn(page);
    const late = await keepBack(page, KIT, "hold");
    await visit(page, "/de/app/media-kit");
    await expect.poll(() => late.kept.length).toBeGreaterThan(0);
    await page.locator("#main").getByRole("button", { name: app.mediaKit.reach.add, exact: true }).click();
    await expect(page.getByRole("dialog", { name: app.mediaKit.reach.addTitle, exact: true })).toBeVisible();
    late.release();
    await expect(phone(page).locator("#mkp-reach-title")).toBeInViewport();
    expect(await phone(page).evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
  });
});

test("Design, a template whose own part does not come: the phone says so, and the next template stands there", async ({ page, isMobile }) => {
  await signedIn(page);
  const away = await keepBack(page, LAUFBAHN, "refuse");
  await page.goto("/de/app/design");
  // Phones have a small copy pinned under the bar.
  const screen = isMobile ? page.locator("#main [role=region]").filter({ visible: true }).first() : phone(page);
  await expect(screen.getByText("Link 1", { exact: true })).toBeVisible();
  // On a laptop the grid shows its first looks until somebody asks for all of them.
  const all = page.locator("#main fieldset button[aria-expanded=false]").filter({ visible: true });
  if (!isMobile) await all.first().click();
  await template(page, "laufbahn").click();
  await expect.poll(() => away.kept.length).toBeGreaterThan(0);
  await expect(screen.getByText(app.crash.title, { exact: true })).toBeVisible();
  await expect(heading(page)).toBeVisible();
  await expect(crashed(page)).toHaveCount(0);
  await template(page, "nocturne").click();
  await expect(screen.getByText("Link 1", { exact: true })).toBeVisible();
});

test("the preview of a phone that did not come: closed and opened again, it asks again", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The button is there where no phone stands beside the screen.");
  await signedIn(page);
  const away = await keepBack(page, PAGE, "refuse");
  await page.goto("/de/app/editor");
  await page.locator("[data-row-edit]").first().click();
  const show = page.getByRole("dialog").getByRole("button", { name: app.preview.show, exact: true });
  await show.click();
  const screen = page.getByRole("dialog").locator("[role=region]");
  await expect(screen.getByText(app.crash.title, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: app.preview.close, exact: true }).click();
  await expect(screen).toHaveCount(0);
  away.release();
  await show.click();
  await expect(screen.getByText("Link 1", { exact: true })).toBeVisible();
});

test("the preview over a sheet on a phone: its frame stands at once, and its X closes it alone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The button is there where no phone stands beside the screen.");
  await signedIn(page);
  const late = await keepBack(page, PAGE, "hold");
  await visit(page, "/de/app/editor");
  await page.locator("[data-row-edit]").first().click();
  const sheet = page.getByRole("dialog", { name: app.edit.editTitle.replace("{type}", de.dashboard.types.link), exact: true });
  await sheet.getByRole("button", { name: app.preview.show, exact: true }).click();
  await expect.poll(() => late.kept.length).toBeGreaterThan(0);
  const screen = page.getByRole("dialog").locator("[role=region]");
  await expect(screen).toBeVisible();
  const before = await screen.boundingBox();
  late.release();
  await expect(screen.getByText("Link 1", { exact: true })).toBeVisible();
  expect(await screen.boundingBox()).toEqual(before);
  await page.getByRole("button", { name: app.preview.close, exact: true }).click();
  await expect(screen).toHaveCount(0);
  await expect(sheet).toBeVisible();
});
