import type { Page } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };
import { CSP_ENFORCED } from "../src/lib/csp-areas";

import { book, creator, removeCreators } from "./admin-bookings-real";
import { bookingsOn } from "./bookings";
import { collectViolations, expectNone, isEnforced, scrollThrough } from "./csp";
import { typedSignIn } from "./mailpit";
import { createRealAccount, createTeamMember, expect, realEnabled, seedMedia, seedPage, service, signInTeam, test, uniqueName } from "./real";
import { MFA, button, newMember, plain } from "./team-mfa";
import { seededOrder } from "./team-money";

/**
 * The enforced policy where the browser talks to Supabase itself (H2.2): signed pictures in the team area, an upload from
 * the dashboard, and the log-out request that must outlive the login page's reload. `@real`, on the local stack.
 */

test.skip(!realEnabled, "Needs real accounts (E2E_SUPABASE=1).");

/** The console's screen under this address is up: its heading stands and nothing is still being read. */
async function screen(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator("main h1").first(), path).toBeVisible();
  await expect(page.locator("main [aria-busy=true]"), path).toHaveCount(0);
  await scrollThrough(page);
}

test("setting up the second step shows its QR picture @real", async ({ page }) => {
  const found = await collectViolations(page);
  const owner = await newMember("csp-mfa", "owner");
  // Setting it up asks for a code from the mailbox typed just now.
  await typedSignIn(page, owner.email);
  await page.waitForURL("**/de/app");
  await page.goto("/de/admin");
  await button(page, MFA.setup.start).click();
  const qr = page.getByRole("img", { name: plain(MFA.setup.qr), exact: true });
  await expect(qr).toBeVisible();
  expect(await isEnforced(page)).toBe(CSP_ENFORCED.team);
  expectNone("the second step", found);
});

test("an order's photos, a customer, bookings, reports and the overview @real", async ({ page }) => {
  test.setTimeout(180_000);
  const found = await collectViolations(page);
  const { username, email } = uniqueName("csp-order");
  const customer = await createRealAccount({ email, username, locale: "de", onboarded: true });
  const order = await seededOrder(customer);
  const photo = await seedMedia(customer.id, { bucket: "briefing", folder: order.id });
  const briefing = { links: [], photos: [photo.path], wishes: "Ruhig.", pageLocale: "de" };
  const { error } = await service().from("orders").update({ briefing: briefing }).eq("id", order.id);
  expect(error).toBeNull();
  const owner = await createTeamMember("csp-team", "owner");
  await signInTeam(page, owner, `/de/admin/orders/${order.id}`);
  const picture = page.getByRole("img", { name: `${de.admin.orders.detail.photos} 1` });
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  for (const path of ["/de/admin", `/de/admin/customers/${customer.id}`, "/de/admin/bookings", "/de/admin/reports"]) await screen(page, path);
  expectNone("the team area with real accounts", found);
});

test("one booking's record, and a report that hides a block @real", async ({ page, request, baseURL }) => {
  test.setTimeout(180_000);
  const found = await collectViolations(page);
  const { username, email } = uniqueName("csp-report");
  await createRealAccount({ email, username, locale: "de", onboarded: true, page: seedPage(username, "de", {}, [{ id: "t1", type: "link", title: "Über mich", url: "https://example.com/ueber", visible: true, highlight: false }]) });
  const sent = await service().rpc("submit_report", { page: username, category: "other", explanation: "Der Abschnitt nennt eine fremde Privatadresse ohne Einwilligung.", good_faith: true, reporter_name: "Kai Beispiel", reporter_email: `${uniqueName("reporter").username}@example.com` });
  expect(sent.error).toBeNull();
  const owner = await createTeamMember("csp-decide", "owner");
  await signInTeam(page, owner, "/de/admin/reports");
  const report = page.locator("[data-report]").filter({ hasText: `linkyo.app/${username}` });
  await report.getByRole("button", { name: de.admin.reports.decide }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: new RegExp(de.admin.reports.decisions.hide_block) }).check();
  await sheet.getByRole("radio", { name: "Über mich" }).check();
  await sheet.getByLabel(de.admin.reports.dialog.reason).fill("Der Abschnitt nennt eine Privatadresse ohne Einwilligung.");
  await sheet.getByRole("button", { name: de.admin.reports.dialog.confirm }).click();
  await expect(page.getByText(de.admin.reports.toast.done, { exact: true }).first()).toBeVisible();
  await page.getByRole("tab", { name: de.admin.reports.tabs.decided }).click();
  await expect(report).toBeVisible();
  await scrollThrough(page);

  // A booking's record (a build with bookings).
  if (bookingsOn) {
    const taken = await creator();
    const booked = await book(request, baseURL, taken);
    expect(booked.status).toBe(201);
    await screen(page, `/de/admin/bookings/${booked.reference}`);
    // The record stands (the visitor's name and e-mail are masked until the team asks to see them).
    await expect(page.locator("main")).toContainText(booked.reference);
    await removeCreators();
  }
  expectNone("a hidden block and a booking's record", found);
});

test("log in by e-mail code, upload a picture in the dashboard, and log out: the server's session ends @real", async ({ page }) => {
  test.setTimeout(120_000);
  const found = await collectViolations(page);
  const { username, email } = uniqueName("csp-out");
  await createRealAccount({ email, username, locale: "de", onboarded: true });
  await typedSignIn(page, email);
  await page.waitForURL("**/de/app");
  await page.goto("/de/app/editor");
  await page.getByRole("button", { name: /^Profil bearbeiten/ }).first().click();
  const chooser = page.waitForEvent("filechooser");
  const uploaded = page.waitForResponse((response) => response.url().includes("/storage/v1/object/media/") && response.request().method() === "POST");
  await page.getByRole("button", { name: de.app.form.uploadNamed.replace("{label}", de.app.profile.avatar) }).click();
  await (await chooser).setFiles("src/assets/samples/mila-avatar.jpg");
  expect((await uploaded).ok()).toBe(true);
  // A signed-in dashboard keeps talking to Supabase, so the page's own words are waited for, not a quiet network.
  await page.goto("/de/app/settings");
  await expect(page.getByRole("button", { name: de.app.settings.logout }).last()).toBeVisible();
  const ended = page.waitForResponse((response) => response.url().includes("/auth/v1/logout?scope=local"), { timeout: 15_000 });
  await page.getByRole("button", { name: de.app.settings.logout }).last().click();
  expect((await ended).ok()).toBe(true);
  await page.waitForURL("**/de/login?next=*");
  await expect(page.locator("input[type=email]")).toBeVisible();
  expectNone("the dashboard with real accounts", found);
});
