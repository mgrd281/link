import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Helpers for the specs of Buchungen in the dashboard (plan B6 items 1, 2 and 2a): the demo's
 * (e2e/bookings-dashboard-app.spec.ts) and the real accounts' (e2e/bookings-dashboard-real-app.spec.ts). Both drive
 * the same screens in German; only how the bookings get there and how a test reads them back differ.
 */

export type Pane = "overview" | "services" | "hours" | "options";
export const PANE_PATH: Record<Pane, string> = { overview: "", services: "/services", hours: "/hours", options: "/options" };
export const PANES = Object.keys(PANE_PATH) as Pane[];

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

/** The export's 22 columns in German, in their order (`CSV_COLUMNS` in features/app/bookings/agenda.ts). */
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
] as const;
