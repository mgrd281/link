import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { applyCell, axe, capture, cellName, matrix, type MatrixLocale } from "./matrix";

/**
 * The owner's System card in the demo (ADR 0128, H3.3): made-up values that say so, nothing asked of the server, for
 * owners only. Runs in a build with bookings and one without: without them the demo shows nothing of them. With real
 * accounts: admin-system-real.spec.ts.
 */

const WORDS = { de, en, ar } as const;
const TILES = ["bookings-job", "booking-mails", "cron", "client-errors"] as const;
const bookingsOn = process.env.NEXT_PUBLIC_BOOKINGS === "1";

const card = (page: Page) => page.locator("[data-system]");

/** A new demo account that opens the team area with the team code: its owner. */
async function owner(page: Page, locale: MatrixLocale): Promise<void> {
  const name = `team-${randomUUID().slice(0, 8)}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.goto(`/${locale}/admin`);
  await page.locator("#team-code").fill("linkyo-team-4827");
  await page.locator("form button[type=submit]").click();
  await expect(page.locator("main [data-kpis]")).toBeVisible();
}

/** What leaves the screen sideways: the page itself, or a part of `main` that no scrolling box holds. */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = document.documentElement.scrollWidth > width + 1 ? [`the page: ${String(document.documentElement.scrollWidth)} px of ${String(width)}`] : [];
    const held = (element: Element): boolean => {
      for (let box = element.parentElement; box && box !== document.body; box = box.parentElement) if (getComputedStyle(box).overflowX !== "visible") return true;
      return false;
    };
    const out = [...document.querySelectorAll("[data-system] *")].filter((element) => {
      const box = element.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && (box.right > width + 1 || box.left < -1) && !held(element);
    });
    return [...wide, ...out.slice(0, 5).map((element) => `${element.tagName}: ${element.textContent.trim().slice(0, 40)}`)];
  });

test("it opens the Overview: four tiles, made up and saying so, and nothing is asked of the server", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/admin/system") asked.push(request.url());
  });
  await owner(page, "de");
  await expect(page.locator("main h2").first()).toHaveText(de.admin.overview.system.title);
  await expect(card(page).locator("[data-system-check]")).toHaveCount(TILES.length);
  for (const check of TILES) await expect(card(page).locator(`[data-system-check="${check}"]`)).toBeVisible();
  await expect(card(page).getByText(de.admin.overview.system.demo, { exact: true })).toBeVisible();

  // With bookings the job's tile says how old its last good run is; without them it is simply not in use, never red.
  const job = card(page).locator("[data-system-check='bookings-job']");
  await expect(job).toHaveAttribute("data-level", bookingsOn ? "ok" : "idle");
  await expect(job).toContainText(bookingsOn ? de.admin.overview.system.level.ok : de.admin.overview.system.level.idle);

  await card(page).getByRole("button", { name: de.admin.overview.system.refresh, exact: true }).click();
  await expect(card(page).getByRole("status")).not.toBeEmpty();
  expect(asked).toEqual([]);
});

test("seen as an admin, an editor or a viewer it is not there; back as the owner it is", async ({ page }) => {
  await owner(page, "en");
  const viewAs = async (role: "owner" | "admin" | "editor" | "viewer") => {
    await page.getByRole("button", { name: /^Account/ }).filter({ visible: true }).first().click();
    await page.getByRole("menuitemradio", { name: en.admin.roles[role].name }).click();
  };
  await expect(card(page)).toBeVisible();
  for (const role of ["admin", "editor", "viewer"] as const) {
    await viewAs(role);
    await expect(card(page), role).toHaveCount(0);
    await expect(page.locator("main [data-kpis]")).toBeVisible();
    await viewAs("owner");
    await expect(card(page)).toBeVisible();
  }
});

test("by keyboard: refresh keeps the focus and says how it stands, the details open and close", async ({ page }) => {
  await owner(page, "en");
  const words = en.admin.overview.system;
  const refresh = card(page).getByRole("button", { name: words.refresh, exact: true });
  await refresh.focus();
  await page.keyboard.press("Enter");
  await expect(card(page).getByRole("status")).toHaveText(/As of/);
  await expect(refresh).toBeFocused();

  await expect(card(page).getByRole("heading", { level: 3 })).toHaveCount(0);
  await card(page).getByRole("button", { name: words.details.show }).focus();
  await page.keyboard.press("Enter");
  const hide = card(page).getByRole("button", { name: words.details.hide });
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  await expect(card(page).getByRole("heading", { level: 3, name: words.details.setup })).toBeVisible();
  // Nothing of bookings where there are none.
  await expect(card(page).getByRole("heading", { level: 3, name: words.details.bookings })).toHaveCount(bookingsOn ? 1 : 0);
  await page.keyboard.press("Enter");
  await expect(card(page).getByRole("heading", { level: 3 })).toHaveCount(0);
});

for (const cell of matrix({ widths: [390, 1440], motions: ["reduce"], forcedColors: true })) {
  test(`the matrix: ${cellName(cell)}`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "The matrix sets its own widths.");
    test.setTimeout(90_000);
    await applyCell(page, cell);
    await owner(page, cell.locale);
    const words = WORDS[cell.locale].admin.overview.system;
    for (const check of TILES) {
      const tile = card(page).locator(`[data-system-check="${check}"]`);
      const level = (await tile.getAttribute("data-level")) as keyof typeof words.level;
      // Never by colour alone: a sign and a word, also where the browser takes the colours away.
      await expect(tile.locator("svg")).toBeVisible();
      await expect(tile).toContainText(words.level[level]);
    }
    await capture(page, "h", "system-closed", cell, { of: card(page) });
    await card(page).getByRole("button", { name: words.details.show }).click();
    await expect(card(page).getByRole("table").first()).toBeVisible();
    expect(await sideways(page)).toEqual([]);
    // Forced colours take the page's own colours away, so axe has nothing of ours to measure there.
    if (!cell.forcedColors) expect(await axe(page, "[data-system]")).toEqual([]);
    await capture(page, "h", "system-open", cell, { of: card(page) });
  });
}
