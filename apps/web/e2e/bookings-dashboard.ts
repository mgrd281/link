import { readFile } from "node:fs/promises";

import { expect, type Locator, type Page } from "@playwright/test";

import { enterDemoCode } from "./auth";
import type { MatrixLocale } from "./matrix";

/**
 * Helpers for the specs of Buchungen in the dashboard (plan B6 items 1, 2 and 2a): the demo's
 * (e2e/bookings-dashboard-app.spec.ts) and the real accounts' (e2e/bookings-dashboard-real-app.spec.ts). Both drive
 * the same screens in German; only how the bookings get there and how a test reads them back differ.
 */

export type Pane = "overview" | "services" | "hours" | "options";
export const PANE_PATH: Record<Pane, string> = { overview: "", services: "/services", hours: "/hours", options: "/options" };
export const PANES = Object.keys(PANE_PATH) as Pane[];

/**
 * Monday 10 May 2027, 09:20 in Berlin. The clock runs on from there (timers fire as they would), so the sample, drawn a
 * few seconds later, has Lea at 11:00 (the next half hour 90 minutes ahead), Mia at 09:00 and Ali's request lapsing
 * ten minutes after it was drawn.
 */
export const PINNED = new Date("2027-05-10T07:20:00Z");

/** The welcome flow's way past it. */
export const SKIP: Record<MatrixLocale, string> = { de: "Später", en: "Skip for now", ar: "لاحقًا" };

let counter = 0;
/** A name no other test of the run uses. */
export const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Signs up a demo account with the clock pinned (as console-theme-app.spec.ts does), skips the welcome flow, opens Buchungen. */
export async function openDemo(page: Page, { locale = "de", pane = "overview" }: { locale?: MatrixLocale; pane?: Pane } = {}): Promise<void> {
  await page.clock.install({ time: PINNED });
  const name = `bk-${unique()}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(`linkyo.app/${name}`)).toBeVisible();
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: SKIP[locale] }).click();
  await page.waitForURL(`**/${locale}/app`);
  await page.goto(`/${locale}/app/bookings${PANE_PATH[pane]}`);
  await ready(page, pane);
}

/** The file "Meine Daten exportieren" under Einstellungen makes, as text. */
export async function exportedData(page: Page): Promise<string> {
  await page.goto("/de/app/settings");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Meine Daten exportieren", exact: true }).click();
  return readFile(await (await download).path(), "utf8");
}

/** The pane has read its data: no skeleton left in the place. */
export async function ready(page: Page, pane: Pane): Promise<void> {
  await expect(page.locator(`[data-bookings-place="${pane}"]`)).toBeVisible();
  await expect(page.locator(`[data-bookings-${pane}]`)).toBeVisible();
  if (pane === "overview") await expect(page.locator("[data-agenda]")).toBeVisible();
  await expect(page.locator("[data-bookings-place] [aria-busy]")).toHaveCount(0);
}

/** The one visible button of that name: phones and wide screens draw some sheet buttons in different places. */
export const visibleButton = (scope: Locator | Page, name: string) => scope.getByRole("button", { name, exact: true }).locator("visible=true").first();

export const toasts = (page: Page) => page.locator("[role=region][aria-label$='(F8)'] li[data-state=open]");
export const rows = (page: Page) => page.locator("[data-agenda]").getByRole("button");
export const detailSheet = (page: Page) => page.getByRole("dialog").filter({ has: page.locator("[data-booking-detail]") });
export const actions = (sheet: Locator) => sheet.locator("[data-detail-actions]");

/** Opens a booking from the agenda; resolves once its detail is read. */
export async function openBooking(page: Page, name: string): Promise<Locator> {
  await rows(page).filter({ hasText: name }).first().click();
  const sheet = detailSheet(page);
  await expect(actions(sheet)).toBeVisible();
  await expect(sheet.getByRole("heading", { name, exact: true })).toBeVisible();
  return sheet;
}

/** Closes a sheet with its X (Escape would close an open toast first: it is the top layer). */
export async function closeSheet(sheet: Locator): Promise<void> {
  await visibleButton(sheet, "Schließen").click();
  await expect(sheet).toBeHidden();
}

/** "Buchung eintragen" from the toolbar (a labelled icon on phones). */
export async function openAdd(page: Page): Promise<Locator> {
  await visibleButton(page.locator("#main"), "Buchung eintragen").click();
  const sheet = page.getByRole("dialog", { name: "Buchung eintragen" });
  await expect(sheet.locator("[data-add-booking]")).toBeVisible();
  await expect(sheet.getByLabel("Leistung")).not.toHaveValue("");
  return sheet;
}

/** Fills "Buchung eintragen": the option whose label starts with `service` and ends with `place`, the day, the time and the person. */
export async function fillAdd(sheet: Locator, entry: { service: string; place: string; day: string; time: string; name: string; email?: string }): Promise<void> {
  const select = sheet.getByLabel("Leistung");
  const labels = await select.locator("option").allTextContents();
  const label = labels.find((text) => text.startsWith(entry.service) && text.endsWith(entry.place));
  expect(label, `${entry.service} at ${entry.place} in ${labels.join(" | ")}`).toBeDefined();
  await select.selectOption({ label: label ?? "" });
  await sheet.getByLabel("Datum").fill(entry.day);
  await sheet.getByLabel("Uhrzeit").fill(entry.time);
  await sheet.getByLabel("Name", { exact: true }).fill(entry.name);
  if (entry.email) await sheet.getByLabel("E-Mail (optional)").fill(entry.email);
}

/** An item of the toolbar's "Mehr" menu. */
export async function fromMore(page: Page, item: string): Promise<void> {
  await page.locator("#main").getByRole("button", { name: "Mehr", exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

/** The place reads again, as when the window gets the focus back. */
export const focusAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

/** The cells of a CSV line whose every cell is quoted (lib/csv.ts). */
export function csvCells(line: string): string[] {
  return [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map((match) => (match[1] ?? "").replaceAll('""', '"'));
}

/** The export's 28 columns in German, in their order (`CSV_COLUMNS` in features/app/bookings/agenda.ts). */
export const CSV_COLUMNS = [
  "Buchungsnummer",
  "Status",
  "Quelle",
  "Beginn",
  "Ende",
  "Zeitzone",
  "Minuten",
  "Leistung",
  "Ort",
  "Art des Orts",
  "Preisart",
  "Preis",
  "Währung",
  "Name",
  "E-Mail",
  "Telefon",
  "Adresse",
  "Notiz",
  "Grund der Absage",
  "Gebucht am",
  "Bestätigt am",
  "Abgesagt am",
  "Sprache",
  "Zeitzone beim Buchen",
  "Verlauf",
  "E-Mails",
  "Widerrufsfrist bis",
  "Widerruf eingegangen am",
] as const;

/**
 * The demo account without the contract for data processing (or with an `accepted` version that no longer counts) and the
 * health answer; the place reads it with its next load.
 */
export const withoutAgreement = (page: Page, accepted: string | null = null) =>
  page.evaluate((version) => {
    const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string } };
    const key = `linkyo.demoBookings.${demo.session?.accountId ?? ""}`;
    const data = JSON.parse(localStorage.getItem(key) ?? "{}") as { dpaAccepted: string | null; settings: { healthAnswer: "no" | "yes" | null } };
    data.dpaAccepted = version;
    data.settings.healthAnswer = null;
    localStorage.setItem(key, JSON.stringify(data));
  }, accepted);

/** Something focus has come to, on the screen and behind neither the bar at the top nor a toast. */
export async function focusedOnScreen(title: Locator): Promise<void> {
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport();
  expect(
    await title.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }),
  ).toBe(true);
}

/** The title of a card under "Was noch fehlt", with the focus. */
export const atCard = (page: Page, reason: "legal" | "dpa" | "health") => focusedOnScreen(page.locator(`[data-gate-reason=${reason}] h3`));

/** What an own entry or a calendar still waits for (ADR 0110 §17): "dpa health". */
export const gaps = (scope: Locator | Page) => scope.locator("[data-agreement]");

/**
 * Every visible control in the place (or another part of the page) and its open sheet: at least 24 × 24 px, or a hidden
 * input inside its label (WCAG 2.5.8).
 */
export async function smallTargets(page: Page, place = "[data-bookings-place]"): Promise<string[]> {
  return page.evaluate((selector) => {
    const scopes = [document.querySelector(selector), ...document.querySelectorAll("[role=dialog], [role=alertdialog]")].filter((scope): scope is Element => scope !== null);
    const found: string[] = [];
    for (const scope of scopes) {
      for (const element of scope.querySelectorAll<HTMLElement>("a[href], button, input:not([type=hidden]), select, textarea, [role=tab], [role=radio], [role=switch]")) {
        const box = element.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) continue;
        if (getComputedStyle(element).visibility === "hidden") continue;
        // The week's bookings repeat the agenda's rows beside it, which open the same detail at full size (WCAG 2.5.8's
        // "Equivalent" exception): a quarter of an hour is 12 px tall there.
        if (element.hasAttribute("data-grid-booking") && document.querySelector("[data-agenda]")) continue;
        // A radio's target is its label, whether its dot is drawn (RadioCard) or hidden; a row's title button covers its
        // row (DataList's ::after).
        const after = getComputedStyle(element, "::after");
        const target =
          (box.width <= 1 && box.height <= 1) || element.matches("label input[type=radio]")
            ? element.closest("label")?.getBoundingClientRect()
            : after.position === "absolute" && after.content !== "none"
              ? (element.offsetParent ?? element).getBoundingClientRect()
              : box;
        if (!target || target.width < 24 || target.height < 24) found.push(`${element.tagName.toLowerCase()} "${(element.getAttribute("aria-label") ?? element.textContent).trim().slice(0, 40)}" ${String(Math.round(target?.width ?? 0))}×${String(Math.round(target?.height ?? 0))}`);
      }
    }
    return found;
  }, place);
}

/** Wider than the window: a reader at 320 px would scroll sideways (WCAG 1.4.10). */
export const sideways = (page: Page) =>
  page.evaluate(() => {
    const over = (element: Element) => element.scrollWidth > element.clientWidth + 1;
    const sheet = document.querySelector("[data-sheet-body]");
    return { page: document.documentElement.scrollWidth > window.innerWidth + 1, sheet: sheet ? over(sheet) : false };
  });
