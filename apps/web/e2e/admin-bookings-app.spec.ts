import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { account, booking, button, contact, covered, customerTab, events, fact, futureField, futureSwitch, giveReason, heading, largeText, lookup, lookUp, lookupField, mail, misfits, openSuspend, place, question, record, say, T, toasts, W, WORDS } from "./admin-bookings";
import { enterDemoCode } from "./auth";
import { smallTargets } from "./bookings-dashboard";
import { applyCell, axe, capture, cellName, keyboardOpen, matrix, settle, type Cell, type MatrixLocale } from "./matrix";

/**
 * "Buchungen" in the team console, in the demo (ADR 0110 §15; programme B8): looking a booking up by its number, by a
 * page and by an address, the person masked until a member asks for them, cancelling, sending an e-mail again, the
 * customer's tab and the switch in the dialogs that stop an account. Runs in a build with bookings and one without:
 * without them the console says nothing of them (B16). With real accounts: bookings-admin-real-app.spec.ts; on a
 * database without the migration: admin-hosted-app.spec.ts.
 */

const bookingsOn = process.env.NEXT_PUBLIC_BOOKINGS === "1";
const BOOKINGS_ON = "needs a build with NEXT_PUBLIC_BOOKINGS=1";

/** The sample (features/admin/bookings/sample.ts, features/moderation/sample.ts). */
const MORITZ = { page: "moritzlange164", href: "/de/admin/customers/cus_f0dc7448ec7816" };
const NOAH = { href: "/de/admin/customers/cus_d3459fd06f6469" };
const JONAS = { name: "Jonas Weber", email: "jonas.weber@example.com", phone: "+49 30 23125 014" };
const REPORT = "[data-report='5a3e1c00-0000-4000-8000-000000000005']";
const PLACE = "/de/admin/bookings";
/** Everybody of the sample whose details nobody opens here: they are nowhere on a page. */
const NOBODY = /lea\.sommer|amira\.haddad|nele\.fuchs|tom\.adler|paula\.stern|emil\.roth|sofia\.lindner|Lea Sommer|Amira Haddad|Karl Brandt|Nele Fuchs|Tom Adler|Paula Stern|Emil Roth|Sofia Lindner|23125/;

/** A new demo account that opens the team area with the team code: its owner. */
async function owner(page: Page, locale: MatrixLocale = "de"): Promise<void> {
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

/** The owner, on an address of the console. */
async function ownerAt(page: Page, address: string): Promise<void> {
  await owner(page);
  await page.goto(address);
}

/** A place of the console through its own menu: the demo's changes live until a reload. */
async function menuTo(page: Page, isMobile: boolean, item: "activity" | "bookings"): Promise<void> {
  const name = new RegExp(`^${T.nav[item]}`);
  if (isMobile) {
    await page.getByRole("button", { name: new RegExp(`^${T.nav.more}`) }).last().click();
    await page.getByRole("menuitem", { name }).click();
  } else await page.locator("aside nav").getByRole("link", { name }).click();
}

async function viewAs(page: Page, role: keyof typeof T.roles): Promise<void> {
  await page.getByRole("button", { name: new RegExp(`^(${T.shell.account}|${T.shell.accountMenu})`) }).filter({ visible: true }).first().click();
  await page.getByRole("menuitemradio", { name: T.roles[role].name, exact: true }).click();
}

/** The way back above a booking: "Zurück: Buchungen", drawn above the title on a phone and beside it on a laptop. */
const backToPlace = (page: Page) => page.locator("#main").getByRole("link", { name: new RegExp(`: ${W.title}$`) }).filter({ visible: true });

/**
 * "3 künftige Buchungen abgesagt", and not a word of an e-mail to the creator: the demo sends none. With real accounts each
 * of the three sentences stands under it (bookings-admin-real-app.spec.ts).
 */
async function saysOnlyHowMany(page: Page, count: number): Promise<void> {
  const done = toasts(page).filter({ hasText: say("future.done", { count }) });
  await expect(done).toBeVisible();
  for (const sentence of [W.future.creatorMailed, W.future.creatorNotMailed, W.future.creatorUnclear]) await expect(done).not.toContainText(sentence);
}

/** What the demo's log holds of bookings, the newest last: `action target`. */
const logged = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem("linkyo.admin.v1") ?? "{}") as { activity?: { action: string; target: string }[] };
    return (db.activity ?? [])
      .filter((event) => event.action.startsWith("booking."))
      .map((event) => `${event.action} ${event.target}`)
      .reverse();
  });

/** Everything this browser keeps, and what the page says of itself. */
const kept = (page: Page): Promise<string> =>
  page.evaluate(() => JSON.stringify([location.href, document.title, document.cookie, history.state, Object.entries(localStorage), Object.entries(sessionStorage), [...document.querySelectorAll("[role=status]")].map((element) => element.textContent)]));

test.describe("Buchungen in the team console (ADR 0110 §15)", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);

  test("B1: the menu has it under the reports, and the place has its four parts", async ({ page, isMobile }) => {
    await owner(page);
    if (isMobile) {
      await page.getByRole("button", { name: new RegExp(`^${T.nav.more}`) }).last().click();
      const items = await page.getByRole("menuitem").allTextContents();
      const at = items.findIndex((item) => item.startsWith(T.nav.reports));
      expect(at).toBeGreaterThanOrEqual(0);
      expect(items[at + 1]).toBe(T.nav.bookings);
      await page.getByRole("menuitem", { name: T.nav.bookings, exact: true }).click();
    } else {
      const items = await page.locator("aside nav a").allTextContents();
      const at = items.findIndex((item) => item.startsWith(T.nav.reports));
      expect(at).toBeGreaterThanOrEqual(0);
      expect(items[at + 1]).toBe(T.nav.bookings);
      await page.locator("aside nav").getByRole("link", { name: T.nav.bookings, exact: true }).click();
    }
    await expect(page).toHaveURL(new RegExp(`${PLACE}$`));
    await expect(place(page)).toHaveAttribute("data-bookings", "ready");
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(heading(page, 1, W.title)).toBeVisible();
    await expect(page.locator("#main").getByRole("heading", { level: 2 })).toHaveText([W.lookup.title, say("figures.title", { count: 30 }), W.health.title, W.problems.title]);
    await expect(page.locator("[data-figures] dt")).toHaveCount(5);
    // The three jobs with a word and a sign each, never by colour alone.
    const jobs = page.locator("[data-job]");
    await expect(jobs).toHaveCount(3);
    for (const job of await jobs.all()) {
      const level = (await job.getAttribute("data-level")) as keyof typeof T.overview.system.level;
      await expect(job).toContainText(T.overview.system.level[level]);
      await expect(job.locator("svg")).toBeVisible();
    }
    // Three e-mails of the sample went wrong; two lead to their booking, a withdrawal's receipt belongs to none (ADR 0143).
    await expect(page.locator("[data-problems]")).toHaveAttribute("data-problems", "3");
    await expect(page.locator("[data-problems]").getByRole("link")).toHaveCount(2);
    await expect(page.locator("[data-problems]").getByText(W.problems.noBooking, { exact: true })).toBeVisible();
    await expect(page.locator("[data-problems]")).toContainText(W.mails.kinds.withdrawal);
    await expect(page.locator("[data-problems]").getByRole("link", { name: "LY-4K7QX2" })).toHaveAttribute("href", `${PLACE}/LY-4K7QX2`);
    await expect(page.getByText(W.demo, { exact: true })).toBeVisible();
    // Counts only: nobody who books on somebody's page is listed.
    expect(await page.content()).not.toMatch(NOBODY);
    await expect(page.locator("#main")).not.toContainText("•••");
  });

  test("B2: a number, typed as people type it, opens the booking with the person masked", async ({ page }) => {
    await ownerAt(page, PLACE);
    await lookupField(page).fill("ly 4k7qx2");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`${PLACE}/LY-4K7QX2$`));
    await expect(booking(page, "LY-4K7QX2")).toBeVisible();
    await expect(page.locator("h1")).toHaveText(/LY-4K7QX2/);
    await expect(page).toHaveTitle(/LY-4K7QX2|Buchung/);
    await expect(fact(page, "person")).toContainText("J•••");
    await expect(fact(page, "person")).toContainText("j•••@e•••");
    await expect(fact(page, "person")).toContainText(W.record.masked);
    await expect(fact(page, "service")).toContainText("Coaching, eine Stunde");
    await expect(fact(page, "place")).toContainText("Praxis am Stadtpark");
    await expect(fact(page, "page").getByRole("link", { name: `@${MORITZ.page}` })).toHaveAttribute("href", MORITZ.href);
    await expect(events(page)).toHaveCount(2);
    await expect(events(page).first()).toContainText(W.history.actions.created);
    await expect(mail(page, "confirmation").locator("[data-mail-state]")).toHaveText(W.mails.states.undeliverable);
    await expect(mail(page, "reminder").locator("[data-mail-state]")).toHaveText(W.mails.states.queued);
    const html = await page.content();
    for (const detail of [JONAS.name, JONAS.email, JONAS.phone, "Weber"]) expect(html, detail).not.toContain(detail);

    // A person whose details are deleted is said to be gone, and there is nobody to ask for.
    await page.goto(`${PLACE}/LY-9T6XE1`);
    await expect(fact(page, "person")).toHaveText(new RegExp(W.record.gone.retention));
    await expect(button(page, W.contact.open)).toHaveCount(0);
    // An address as it stands in the browser's bar, small letters and all, is the same booking.
    await page.goto(`${PLACE}/ly-8m2rt5`);
    await expect(booking(page, "LY-8M2RT5")).toBeVisible();
    expect(await page.content()).not.toMatch(NOBODY);
  });

  test("B2b: a member on another clock reads whose clock the e-mails and the history are on", async ({ browser }) => {
    for (const [timezoneId, names] of [["Asia/Dubai", 2], ["Europe/Berlin", 0]] as const) {
      const context = await browser.newContext({ timezoneId });
      const page = await context.newPage();
      await ownerAt(page, `${PLACE}/LY-4K7QX2`);
      await expect(record(page)).toBeVisible();
      const clocks = record(page).locator("[data-clock]");
      await expect(clocks, timezoneId).toHaveCount(names);
      for (const clock of await clocks.all()) await expect(clock).toHaveText(/Uhr des Creators: Mitteleuropäische \S+ \(UTC\+[12]\)/);
      await context.close();
    }
  });

  test("B3: a wrong number is said at the field; one nobody has leads back to the search", async ({ page }) => {
    await ownerAt(page, PLACE);
    await lookUp(page, "reference", "LY-12");
    await expect(lookup(page).getByText(say("lookup.reference.error"), { exact: true })).toBeVisible();
    await expect(lookupField(page)).toBeFocused();
    await expect(lookupField(page)).toHaveAttribute("aria-invalid", "true");
    await expect(page).toHaveURL(new RegExp(`${PLACE}$`));
    // Typing again takes the error away.
    await lookupField(page).fill("LY-000000");
    await expect(lookup(page).getByText(say("lookup.reference.error"), { exact: true })).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(heading(page, 2, W.record.missing.title)).toBeVisible();
    await expect(page.locator("#main")).toContainText(say("record.missing.lead", { reference: "LY-000000" }));
    await page.getByRole("link", { name: W.record.missing.action, exact: true }).click();
    await expect(place(page)).toBeVisible();
  });

  test("B3b: without a network the typed number stays, and the field says that it did not work", async ({ page, context }) => {
    await ownerAt(page, PLACE);
    await context.setOffline(true);
    await lookUp(page, "reference", "LY-4K7QX2");
    await expect(lookup(page)).toContainText(W.errors.failed);
    await expect(lookupField(page)).toBeFocused();
    await expect(lookupField(page)).toHaveValue("LY-4K7QX2");
    await context.setOffline(false);
    await button(lookup(page), W.lookup.submit).click();
    await expect(booking(page, "LY-4K7QX2")).toBeVisible();
  });

  test("B3c: the search says that it runs until the booking is there", async ({ page }) => {
    await ownerAt(page, PLACE);
    let arrive: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    await page.route(/\/admin\/bookings\/LY-/, async (route) => {
      await held;
      await route.continue();
    });
    await lookUp(page, "reference", "LY-4K7QX2");
    await expect(button(lookup(page), W.lookup.submit)).toHaveAttribute("aria-busy", "true");
    await expect(lookup(page).getByRole("status").filter({ hasText: W.lookup.searching })).toHaveCount(1);
    arrive();
    await expect(booking(page, "LY-4K7QX2")).toBeVisible();
  });

  test("B4: a page's name or its whole address shows how its bookings stand, never who booked", async ({ page }) => {
    await ownerAt(page, PLACE);
    for (const typed of [MORITZ.page, `linkyo.app/${MORITZ.page}`, `https://linkyo.app/${MORITZ.page}/termin`]) {
      await lookUp(page, "page", typed);
      await expect(heading(page, 2, say("lookup.page.title", { page: MORITZ.page })), typed).toBeFocused();
      await expect(fact(account(page), "state")).toContainText(W.tab.on);
      await expect(fact(account(page), "upcoming")).toContainText("3");
      await expect(fact(account(page), "requests")).toContainText("1");
    }
    await expect(account(page).getByRole("listitem").filter({ hasText: "Gruppentermin" })).toContainText(W.tab.serviceOff);
    expect(await page.content()).not.toMatch(NOBODY);
    await expect(page.locator("#main")).not.toContainText("•••");

    await lookUp(page, "page", "gibt-es-nicht");
    await expect(lookup(page).getByText(say("lookup.page.unknown", { page: "gibt-es-nicht" }), { exact: true })).toBeVisible();
    await expect(lookupField(page)).toBeFocused();
    // The answer before belongs to another page: it goes.
    await expect(account(page)).toHaveCount(0);
    await lookUp(page, "page", "!!");
    await expect(lookup(page).getByText(W.lookup.page.error, { exact: true })).toBeVisible();

    await lookUp(page, "page", MORITZ.page);
    await page.getByRole("link", { name: W.tab.customer, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${MORITZ.href}$`));
  });

  test("B5: an address finds its bookings, stays nowhere, and the list is there again on the way back", async ({ page }) => {
    const seen: string[] = [];
    page.on("request", (request) => seen.push(`${request.url()} ${request.postData() ?? ""}`));
    page.on("console", (message) => seen.push(message.text()));
    await ownerAt(page, PLACE);
    await lookUp(page, "email", "Jonas.Weber@example.com ");
    const title = say("lookup.email.title", { count: 2 });
    await expect(heading(page, 2, title)).toBeFocused();
    const list = page.locator("[data-found]");
    await expect(list).toHaveAttribute("data-found", "2");
    for (const reference of ["LY-4K7QX2", "LY-6P3WN8"]) await expect(list.getByRole("link", { name: new RegExp(reference) })).toBeVisible();
    await expect(list).toContainText("J•••");
    await expect(list).toContainText(W.lookup.email.deleted);

    await list.getByRole("link", { name: /LY-6P3WN8/ }).click();
    await expect(booking(page, "LY-6P3WN8")).toBeVisible();
    await backToPlace(page).click();
    await expect(heading(page, 2, title)).toBeVisible();
    // The list somebody comes back to does not take the focus, and the field is empty.
    await expect(heading(page, 2, title)).not.toBeFocused();
    await expect(lookupField(page)).toHaveValue("");
    await page.getByRole("radio", { name: W.lookup.ways.email, exact: true }).click();
    await expect(lookupField(page)).toHaveValue("");

    // The log says that somebody searched, and how much was found, not for whom.
    expect(await logged(page)).toEqual([expect.stringMatching(/^booking\.find /)]);
    for (const text of [await kept(page), ...(await logged(page)), ...seen]) expect(text).not.toMatch(/jonas|weber/i);

    await lookUp(page, "email", "niemand@example.com");
    await expect(heading(page, 2, say("lookup.email.title", { count: 0 }))).toBeFocused();
    await lookUp(page, "email", "jonas.weber");
    await expect(lookup(page).getByText(W.lookup.email.error, { exact: true })).toBeVisible();
    await expect(lookupField(page)).toBeFocused();
  });

  test("B6: the contact details show for a reason, and leave by hand, on the way out and after ten minutes", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await owner(page);
    await page.clock.install();
    await page.goto(`${PLACE}/LY-4K7QX2`);
    const open = button(page, W.contact.open);
    const show = async () => {
      await open.click();
      await expect(question(page)).toContainText(W.contact.askBody);
      await expect(button(question(page), W.contact.confirm)).toBeDisabled();
      await giveReason(page, "visitor_asked", W.contact.confirm);
      await expect(contact(page)).toBeVisible();
    };
    await show();
    await expect(heading(page, 2, W.contact.title)).toBeFocused();
    await expect(contact(page).locator("[data-contact=name]")).toContainText(JONAS.name);
    await expect(contact(page).locator("[data-contact=email]")).toContainText(JONAS.email);
    await expect(contact(page).locator("[data-contact=phone]")).toContainText(JONAS.phone);
    await expect(contact(page)).toContainText(W.contact.note);
    await expect(open).toHaveCount(0);
    await button(contact(page), say("contact.copy", { label: W.contact.email })).click();
    await expect(toasts(page).filter({ hasText: say("contact.copied", { label: W.contact.email }) })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(JONAS.email);

    // By hand.
    await button(contact(page), W.contact.hide).click();
    await expect(contact(page)).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect(record(page).getByRole("status")).toHaveText(W.contact.hiddenNews);
    expect(await page.content()).not.toContain(JONAS.email);

    // On the way out: back here they are asked for again.
    await show();
    await backToPlace(page).click();
    await expect(place(page)).toBeVisible();
    await page.goBack();
    await expect(open).toBeVisible();
    await expect(contact(page)).toHaveCount(0);
    expect(await kept(page)).not.toMatch(/jonas|weber/i);

    // After ten minutes, not before.
    await show();
    await page.clock.runFor(9 * 60_000 + 30_000);
    await expect(contact(page)).toBeVisible();
    await page.clock.runFor(60_000);
    await expect(contact(page)).toHaveCount(0);
    await expect(record(page).getByRole("status")).toHaveText(W.contact.hiddenNews);
    expect(await logged(page)).toEqual(Array.from({ length: 3 }, () => "booking.contact_viewed LY-4K7QX2"));
  });

  test("B6b: details that leave because the member sent an e-mail again are said to be hidden", async ({ page }) => {
    await ownerAt(page, `${PLACE}/LY-4K7QX2`);
    await button(page, W.contact.open).click();
    await giveReason(page, "visitor_asked", W.contact.confirm);
    await expect(contact(page).locator("[data-contact=email]")).toContainText(JONAS.email);
    await button(page, say("mails.resendLabel", { kind: W.mails.kinds.confirmation })).click();
    await expect(toasts(page).filter({ hasText: W.mails.resentDemo })).toBeVisible();
    await expect(contact(page)).toHaveCount(0);
    await expect(record(page).getByRole("status")).toHaveText(W.contact.hiddenNews);
    await expect(heading(page, 2, W.mails.title)).toBeFocused();
    expect(await page.content()).not.toContain(JONAS.email);
    await expect(button(page, W.contact.open)).toBeEnabled();
  });

  test("B7: a cancelled booking says so, its buttons go, and the log names it", async ({ page, isMobile }) => {
    await ownerAt(page, `${PLACE}/LY-8M2RT5`);
    await button(page, W.cancel.open).click();
    await expect(question(page)).toContainText(W.cancel.askMail);
    await expect(button(question(page), W.cancel.confirm)).toBeDisabled();
    // "Nicht absagen" changes nothing.
    await button(question(page), W.cancel.keep).click();
    await expect(button(page, W.cancel.open)).toBeFocused();
    await expect(events(page)).toHaveCount(2);

    await button(page, W.cancel.open).click();
    await giveReason(page, "visitor_asked", W.cancel.confirm);
    await expect(toasts(page).filter({ hasText: W.cancel.demo })).toBeVisible();
    await expect(record(page).locator("[data-status=cancelled_owner]")).toBeVisible();
    await expect(button(page, W.cancel.open)).toHaveCount(0);
    await expect(heading(page, 2, W.record.facts)).toBeFocused();
    await expect(events(page).last()).toContainText(W.history.actions.cancelled);
    await expect(events(page).last()).toContainText(W.history.actors.team);
    await expect(mail(page, "cancelled")).toContainText(W.mails.toVisitor);

    // Without an address only the creator hears of it, and the question says so before.
    await page.goto(`${PLACE}/LY-5D1JK4`);
    await button(page, W.cancel.open).click();
    await expect(question(page)).toContainText(W.cancel.askNoMail);
    await button(question(page), W.cancel.keep).click();
    // What is over cannot be cancelled any more.
    await page.goto(`${PLACE}/LY-7G0SB3`);
    await expect(record(page).locator("[data-status=cancelled_visitor]")).toBeVisible();
    await expect(button(page, W.cancel.open)).toHaveCount(0);
    // It was withdrawn from, and the history says so in words (ADR 0143).
    await expect(page.locator("[data-history] [data-event=withdrawn]")).toContainText(W.history.actions.withdrawn);

    expect(await logged(page)).toEqual(["booking.cancel LY-8M2RT5"]);
    await menuTo(page, isMobile, "activity");
    await expect(page.locator("#main").getByRole("listitem").first()).toContainText("die Buchung LY-8M2RT5 abgesagt");
  });

  test("B8: only the newest e-mail of its kind goes out again", async ({ page }) => {
    await ownerAt(page, `${PLACE}/LY-4K7QX2`);
    const again = (kind: keyof typeof W.mails.kinds) => button(page, say("mails.resendLabel", { kind: W.mails.kinds[kind] }));
    await expect(page.locator("[data-mails]").getByRole("button")).toHaveCount(1);
    await again("confirmation").click();
    await expect(toasts(page).filter({ hasText: W.mails.resentDemo })).toBeVisible();
    await expect(mail(page, "confirmation").locator("[data-mail-state]")).toHaveText(W.mails.states.queued);
    await expect(events(page).last()).toContainText(W.history.actions.resent);
    await expect(events(page).last()).toContainText(W.history.actors.team);
    // It waits, so nothing offers it again; the focus went to the heading of the e-mails with the button.
    await expect(page.locator("[data-mails]").getByRole("button")).toHaveCount(0);
    await expect(heading(page, 2, W.mails.title)).toBeFocused();
    expect(await logged(page)).toEqual(["booking.resend LY-4K7QX2"]);

    // Moved once: the change of now can go again, the confirmation of before cannot, nor what went to the creator.
    await page.goto(`${PLACE}/LY-2V9HC7`);
    await expect(page.locator("[data-mails]").getByRole("button")).toHaveCount(1);
    await expect(mail(page, "updated").getByRole("button")).toBeVisible();
  });

  test("B9: a viewer reads with the person masked; an editor sees nothing of bookings, not even in the log", async ({ page, isMobile }) => {
    await ownerAt(page, `${PLACE}/LY-4K7QX2`);
    await button(page, say("mails.resendLabel", { kind: W.mails.kinds.confirmation })).click();
    await expect(toasts(page)).toHaveCount(1);
    await viewAs(page, "viewer");
    await expect(fact(page, "person")).toContainText("J•••");
    await expect(page.locator("[data-booking-actions]")).toHaveCount(0);
    await expect(page.locator("[data-mails]").getByRole("button")).toHaveCount(0);
    await backToPlace(page).click();
    await expect(lookup(page).getByRole("radio")).toHaveText([W.lookup.ways.reference, W.lookup.ways.page]);
    await menuTo(page, isMobile, "activity");
    await expect(page.locator("#main")).toContainText("LY-4K7QX2");

    await viewAs(page, "owner");
    await viewAs(page, "editor");
    await expect(page.locator("#main")).not.toContainText("LY-4K7QX2");
    await expect(page.locator("#main")).not.toContainText(/Buchung/);
    if (isMobile) await page.getByRole("button", { name: new RegExp(`^${T.nav.more}`) }).last().click();
    await expect(page.locator("nav, [role=menu]").getByText(T.nav.bookings, { exact: true })).toHaveCount(0);
    if (isMobile) await page.keyboard.press("Escape");
    // The address itself: closed, with why and the way back.
    await viewAs(page, "owner");
    await menuTo(page, isMobile, "bookings");
    await expect(place(page)).toBeVisible();
    await viewAs(page, "editor");
    await expect(heading(page, 1, W.hidden.title)).toBeVisible();
    await expect(place(page)).toHaveCount(0);
  });

  test("B10: the customer's tab says how the account's bookings stand", async ({ page }) => {
    await ownerAt(page, NOAH.href);
    await customerTab(page, "bookings").click();
    await expect(account(page)).toBeVisible();
    await expect(fact(account(page), "zone")).toContainText("Mitteleuropäische");
    await expect(fact(account(page), "upcoming")).toContainText("2");
    // Numbered, never named; the second was last read too long ago.
    const calendars = account(page).locator("[data-calendar]");
    await expect(calendars).toHaveCount(2);
    await expect(calendars.nth(0)).toContainText(say("tab.calendar", { number: 1 }));
    await expect(calendars.nth(0)).toContainText(W.tab.calendarStates.ok);
    await expect(calendars.nth(1)).toHaveAttribute("data-calendar", "stale");
    // Nothing to cancel while the account is not stopped, and no way to the page it stands on.
    await expect(page.locator("[data-cancel-future]")).toHaveCount(0);
    await expect(page.getByRole("link", { name: W.tab.customer, exact: true })).toHaveCount(0);

    await page.goto(MORITZ.href);
    await customerTab(page, "bookings").click();
    await expect(account(page).getByRole("listitem").filter({ hasText: "Gruppentermin" })).toContainText(W.tab.serviceOff);

    // At 320 px the strip of tabs scrolls, the page does not.
    await page.setViewportSize({ width: 320, height: 568 });
    await customerTab(page, "overview").click();
    await customerTab(page, "bookings").click();
    await expect(customerTab(page, "bookings")).toBeInViewport({ ratio: 1 });
    expect(await misfits(page)).toEqual([]);

    await page.goto("/de/admin/customers");
    const others = page.locator("#main a[href*='/admin/customers/cus_']:not([href$='cus_f0dc7448ec7816']):not([href$='cus_d3459fd06f6469'])");
    await others.first().click();
    await customerTab(page, "bookings").click();
    await expect(account(page)).toHaveText(new RegExp(W.tab.never));
  });

  test("B11: a suspension offers to cancel the future bookings, and the tab and the history say it did", async ({ page }) => {
    await ownerAt(page, MORITZ.href);
    const dialog = await openSuspend(page);
    // Off until the member turns it on, a suspension included.
    await expect(futureSwitch(page)).not.toBeChecked();
    await expect(futureField(page)).toContainText("Es sind 3 Buchungen.");
    await futureSwitch(page).click();
    await expect(futureSwitch(page)).toBeChecked();
    await button(dialog, T.customer.actions.suspend).click();
    await expect(toasts(page).filter({ hasText: T.customer.toast.suspended })).toBeVisible();
    await saysOnlyHowMany(page, 3);
    await customerTab(page, "bookings").click();
    await expect(fact(account(page), "upcoming")).toContainText("0");
    await expect(page.locator("[data-cancel-future]")).toHaveCount(0);
    expect(await logged(page)).toEqual([`booking.cancel_future ${MORITZ.page}`]);
    await customerTab(page, "notes").click();
    await expect(page.locator("#main")).toContainText("die künftigen Buchungen abgesagt");

    // An account without bookings: the dialog as it always was.
    await page.goto("/de/admin/customers");
    await page.locator("#main a[href*='/admin/customers/cus_']:not([href$='cus_f0dc7448ec7816']):not([href$='cus_d3459fd06f6469'])").first().click();
    await openSuspend(page);
    await expect(button(question(page), T.customer.actions.suspend)).toBeEnabled();
    await expect(futureField(page)).toHaveCount(0);
  });

  test("B11b: with the switch left as it is the bookings stand, and the tab offers to cancel them", async ({ page }) => {
    await ownerAt(page, MORITZ.href);
    const dialog = await openSuspend(page);
    await expect(futureSwitch(page)).not.toBeChecked();
    await button(dialog, T.customer.actions.suspend).click();
    await expect(toasts(page).filter({ hasText: T.customer.toast.suspended })).toBeVisible();
    // Left off is a choice: nobody says that something is still to do.
    await expect(toasts(page)).toHaveCount(1);
    await customerTab(page, "bookings").click();
    await expect(fact(account(page), "upcoming")).toContainText("3");
    // Her own switch is still on, and nobody can book on a suspended account.
    await expect(fact(account(page), "state")).toHaveText(new RegExp(`${W.tab.stopped}$`));
    expect(await logged(page)).toEqual([]);

    await page.locator("[data-cancel-future]").getByRole("button", { name: W.future.label }).click();
    await expect(question(page)).toContainText("Es sind 3 Buchungen.");
    await expect(button(question(page), say("future.keep", { count: 3 }))).toBeVisible();
    await button(question(page), say("future.confirm", { count: 3 })).click();
    await saysOnlyHowMany(page, 3);
    await expect(fact(account(page), "upcoming")).toContainText("0");
    await expect(page.locator("[data-cancel-future]")).toHaveCount(0);
  });

  test("B12: a report from the booking page has the bookings chosen, and each decision its own switch", async ({ page }) => {
    await ownerAt(page, "/de/admin/reports");
    const report = page.locator(REPORT);
    await expect(report.getByText(T.reports.bookings, { exact: true })).toBeVisible();
    await button(report, T.reports.decide).click();
    const sheet = page.getByRole("dialog");
    const choose = (decision: string) => sheet.getByRole("radio", { name: new RegExp(`^${decision}`) }).click();
    await expect(futureField(page)).toHaveCount(0);

    await choose(T.reports.decisions.hide_block);
    await expect(sheet.getByRole("radio", { name: T.reports.dialog.bookings, exact: true })).toBeChecked();
    // Her own block of that name is another one, and stays what it is.
    const own = sheet.getByRole("radio", { name: "Buchungsablauf", exact: true });
    await expect(own).toBeEnabled();
    await expect(futureSwitch(page)).not.toBeChecked();
    await expect(futureField(page)).toContainText("Es sind 3 Buchungen.");
    await own.click();
    await expect(futureField(page)).toHaveCount(0);

    await choose(T.reports.decisions.unpublish);
    await expect(futureSwitch(page)).not.toBeChecked();
    await choose(T.reports.decisions.suspend);
    await expect(futureSwitch(page)).not.toBeChecked();
    await choose(T.reports.decisions.dismiss);
    await expect(futureField(page)).toHaveCount(0);

    // What the member chose stays, whatever the decision becomes.
    await choose(T.reports.decisions.suspend);
    await futureSwitch(page).click();
    await expect(futureSwitch(page)).toBeChecked();
    await choose(T.reports.decisions.unpublish);
    await expect(futureSwitch(page)).toBeChecked();
    await choose(T.reports.decisions.hide_block);
    await sheet.getByRole("radio", { name: T.reports.dialog.bookings, exact: true }).click();
    await expect(futureSwitch(page)).toBeChecked();
  });

  test("B13: the bookings hidden stand under the decisions, and lifting takes it back", async ({ page }) => {
    await ownerAt(page, "/de/admin/reports");
    await button(page.locator(REPORT), T.reports.decide).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("radio", { name: new RegExp(`^${T.reports.decisions.hide_block}`) }).click();
    await sheet.getByRole("textbox").fill("Bietet Termine an, die es nicht gibt.");
    await expect(futureSwitch(page)).not.toBeChecked();
    await button(sheet, T.reports.dialog.confirm).click();
    await expect(toasts(page).filter({ hasText: T.reports.toast.done })).toBeVisible();
    // The switch was off: nothing is cancelled, and nobody says otherwise.
    await expect(toasts(page)).toHaveCount(1);
    expect(await logged(page)).toEqual([]);

    await page.getByRole("tab", { name: T.reports.tabs.decided }).click();
    const decided = page.locator(REPORT);
    await expect(decided).toContainText("Ausgeblendet: Buchungen");
    await button(decided, T.reports.inForce.lift).click();
    await question(page).getByRole("textbox").fill("Der Creator hat es geklärt.");
    await button(question(page), T.reports.inForce.liftConfirm).click();
    await expect(toasts(page).filter({ hasText: T.reports.toast.lifted })).toBeVisible();
    await expect(button(page.locator(REPORT), T.reports.inForce.lift)).toHaveCount(0);
  });

  test("B14: the form that blocks an address asks nothing first, so it says itself that the block ends by itself", async ({ page }) => {
    await ownerAt(page, "/de/admin/security?filter=blocked");
    const form = page.getByRole("form", { name: T.security.blockTitle });
    await expect(form).toContainText("Nach 6 Monaten endet die Sperre von selbst.");
    expect(await misfits(page)).toEqual([]);
    await settle(page);
    expect(await axe(page)).toEqual([]);
  });

  test("B15: every step by keyboard, with the focus where the next one is", async ({ page, isMobile }) => {
    test.skip(isMobile, "a keyboard sits at a desk");
    await ownerAt(page, PLACE);
    const main = page.locator("#main");
    /** Tab until it has the focus: whatever cannot be reached that way fails here. */
    const tabTo = async (target: ReturnType<Page["locator"]>, back = false) => {
      for (let press = 0; press < 40; press += 1) {
        if (await target.evaluate((element) => element === document.activeElement).catch(() => false)) return;
        await page.keyboard.press(back ? "Shift+Tab" : "Tab");
      }
      await expect(target).toBeFocused();
    };
    await main.focus();
    // The address: the ways to search are one stop, the arrows go along them.
    await tabTo(page.getByRole("radio", { name: W.lookup.ways.reference, exact: true }));
    for (const way of ["page", "email"] as const) {
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("radio", { name: W.lookup.ways[way], exact: true })).toBeFocused();
    }
    await page.keyboard.press("Space");
    await tabTo(lookupField(page));
    await page.keyboard.type(JONAS.email);
    await page.keyboard.press("Enter");
    await expect(heading(page, 2, say("lookup.email.title", { count: 2 }))).toBeFocused();
    await tabTo(page.locator("[data-found]").getByRole("link", { name: /LY-4K7QX2/ }));
    await page.keyboard.press("Enter");
    await expect(booking(page, "LY-4K7QX2")).toBeVisible();

    // The contact: the first reason has the focus, Escape brings it back to the button.
    await main.focus();
    await tabTo(button(page, W.contact.open));
    await page.keyboard.press("Enter");
    const first = question(page).getByRole("radio").first();
    await expect(first).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(button(page, W.contact.open)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(first).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await tabTo(button(question(page), W.contact.confirm));
    await page.keyboard.press("Enter");
    await expect(heading(page, 2, W.contact.title)).toBeFocused();
    await tabTo(button(contact(page), W.contact.hide));
    await page.keyboard.press("Enter");
    await expect(button(page, W.contact.open)).toBeFocused();

    // Send again, then cancel.
    await tabTo(button(page, say("mails.resendLabel", { kind: W.mails.kinds.confirmation })));
    await page.keyboard.press("Enter");
    await expect(heading(page, 2, W.mails.title)).toBeFocused();
    await tabTo(button(page, W.cancel.open), true);
    await page.keyboard.press("Enter");
    await expect(first).toBeFocused();
    await page.keyboard.press("Space");
    await tabTo(button(question(page), W.cancel.confirm));
    await page.keyboard.press("Enter");
    await expect(heading(page, 2, W.record.facts)).toBeFocused();
    await expect(record(page).locator("[data-status=cancelled_owner]")).toBeVisible();
  });

  test("B15c: on a phone nothing that takes the focus lies under the console's bars", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ownerAt(page, PLACE);
    await lookUp(page, "email", JONAS.email);
    const found = heading(page, 2, say("lookup.email.title", { count: 2 }));
    await expect(found).toBeFocused();
    expect(await covered(found)).toBe(0);

    // The contact, opened from the foot of the page: its heading and all three lines can be read.
    await page.goto(`${PLACE}/LY-4K7QX2`);
    await button(page, W.contact.open).click();
    await giveReason(page, "legal", W.contact.confirm);
    await expect(heading(page, 2, W.contact.title)).toBeFocused();
    expect(await covered(heading(page, 2, W.contact.title))).toBe(0);
    for (const line of ["name", "email", "phone"]) expect(await covered(contact(page).locator(`[data-contact=${line}]`)), line).toBe(0);

    // By keyboard through the whole page, forward and back.
    const hidden: string[] = [];
    const seen = new Set<string>();
    await page.locator("#main").focus();
    for (const key of ["Tab", "Shift+Tab"]) {
      for (let press = 0; press < 14; press += 1) {
        await page.keyboard.press(key);
        const active = page.locator("#main :focus");
        if ((await active.count()) === 0) continue;
        const name = await active.evaluate((element) => (element.getAttribute("aria-label") ?? element.textContent).trim());
        seen.add(name);
        if ((await covered(active)) > 0) hidden.push(`${key}: ${name}`);
      }
    }
    expect(hidden).toEqual([]);
    expect([...seen]).toContain(W.cancel.open);
  });

  test("B15b: room for a finger", async ({ page }) => {
    await ownerAt(page, PLACE);
    await expect(place(page)).toHaveAttribute("data-bookings", "ready");
    expect(await smallTargets(page, "#main")).toEqual([]);
  });

  test("B15e: on a phone a row's values start under their labels, and a number never breaks at its hyphen", async ({ page, isMobile }) => {
    test.skip(!isMobile, "the cards of a phone");
    test.setTimeout(120_000);
    await owner(page);
    for (const [locale, width] of [["de", 320], ["de", 390], ["en", 320], ["en", 390], ["ar", 320], ["ar", 390]] as const) {
      const at = `${locale} ${String(width)}`;
      await page.setViewportSize({ width, height: 740 });
      await page.goto(`/${locale}/admin/bookings`);
      await expect(place(page)).toHaveAttribute("data-bookings", "ready");
      await lookUp(page, "email", JONAS.email, locale);
      await expect(page.locator("[data-found]")).toBeVisible();
      // Each value directly under its label, also beside a neighbour that takes three lines.
      const gaps = await page.locator("#main li dl > div").evaluateAll((pairs) =>
        pairs.map((pair) => {
          // The letters, not their boxes: a box stretches with its row.
          const [label, value] = ["dt", "dd"].map((part) => {
            const range = document.createRange();
            range.selectNodeContents(pair.querySelector(part) ?? pair);
            return [...range.getClientRects()].filter((line) => line.width > 0);
          });
          return Math.round((value?.[0]?.top ?? Number.NaN) - (label?.at(-1)?.bottom ?? Number.NaN));
        }),
      );
      expect(gaps.length, at).toBeGreaterThan(3);
      // The room of a line's own height, never a neighbour's second line.
      expect.soft(gaps.filter((gap) => !(gap <= 8)), at).toEqual([]);

      await page.goto(`/${locale}${PLACE.replace("/de", "")}/LY-4K7QX2`);
      for (const ask of ["contact", "cancel"] as const) {
        await button(page, WORDS[locale].admin.bookings[ask].open).click();
        const title = question(page).getByRole("heading");
        await expect(title).toContainText("LY-4K7QX2");
        const lines = await title.evaluate((heading) => {
          const walk = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
          for (let node = walk.nextNode(); node; node = walk.nextNode()) {
            const start = node.textContent?.indexOf("LY-4K7QX2") ?? -1;
            if (start < 0) continue;
            const range = document.createRange();
            range.setStart(node, start);
            range.setEnd(node, start + "LY-4K7QX2".length);
            return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
          }
          return 0;
        });
        expect.soft(lines, `${at} ${ask}`).toBe(1);
        await button(question(page), ask === "contact" ? WORDS[locale].admin.bookings.back : WORDS[locale].admin.bookings.cancel.keep).click();
        await expect(question(page)).toHaveCount(0);
      }
    }
  });

  // "Text size 200 %" on a phone, small and usual, in the longest words, the shortest and right to left.
  for (const locale of ["de", "en", "ar"] as const) {
    for (const width of [320, 390]) {
      test(`B15d: letters at twice their size in ${locale} at ${String(width)} px`, async ({ page, isMobile }) => {
        test.skip(isMobile, "sets its own sizes; the desktop project runs it once");
        test.setTimeout(120_000);
        const words = WORDS[locale].admin.bookings;
        const wrong: string[] = [];
        const check = async (what: string, where = "#main") => {
          await settle(page);
          wrong.push(...(await misfits(page)).map((line) => `${what}: ${line}`), ...(await smallTargets(page, where)).map((line) => `${what}: ${line}`));
        };
        await owner(page, locale);
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        await page.goto(`/${locale}/admin/bookings`);
        await expect(place(page)).toHaveAttribute("data-bookings", "ready");
        await largeText(page);
        await check("the place");
        await lookUp(page, "email", JONAS.email, locale);
        await expect(page.locator("[data-found]")).toBeVisible();
        await check("the bookings of an address");
        await page.locator("[data-found]").getByRole("link", { name: /LY-4K7QX2/ }).click();
        await expect(record(page)).toBeVisible();
        await check("one booking");
        await button(page, words.contact.open).click();
        await check("the question", "[role=alertdialog]");
        await question(page).getByRole("radio", { name: words.reason.legal, exact: true }).click();
        await button(question(page), words.contact.confirm).click();
        await expect(contact(page)).toBeVisible();
        await check("the contact");
        await page.goto(MORITZ.href.replace("/de/", `/${locale}/`));
        await page.getByRole("tablist", { name: WORDS[locale].admin.customer.tabs.label }).getByRole("tab", { name: WORDS[locale].admin.customer.tabs.bookings, exact: true }).click();
        await expect(account(page)).toBeVisible();
        await largeText(page);
        await check("the customer's tab", "[data-account-bookings]");
        expect(wrong).toEqual([]);
      });
    }
  }
});

// ── The matrix ──────────────────────────────────────────────────────────────────────────────────

/** What one cell looks at: both pages and their questions, the customer's tab and the question that suspends an account. */
async function look(page: Page, cell: Cell): Promise<void> {
  const { admin } = WORDS[cell.locale];
  const words = admin.bookings;
  const wrong: string[] = [];
  const check = async (name: string, dialog = false) => {
    await settle(page);
    wrong.push(...(await misfits(page)).map((line) => `${name}: ${line}`));
    // Forced colours take the page's own colours away, so axe has nothing of ours to measure there.
    if (!cell.forcedColors) wrong.push(...(await axe(page, dialog ? "[role=alertdialog]" : "#main")).map((line) => `${name}: ${line}`));
    await capture(page, "b8", name, cell, { fullPage: !dialog && !cell.forcedColors && !cell.keyboard });
  };
  await applyCell(page, cell);
  await page.goto(`/${cell.locale}/admin/bookings`);
  await expect(place(page)).toHaveAttribute("data-bookings", "ready");
  await lookUp(page, "page", MORITZ.page, cell.locale);
  await expect(account(page)).toBeVisible();
  if (cell.keyboard) {
    await lookupField(page).focus();
    await keyboardOpen(page);
    await expect(lookupField(page)).toBeInViewport();
  }
  await check("place");
  if (cell.locale === "ar") {
    // Mirrored, with what is Latin still read from left to right.
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(lookupField(page)).toHaveCSS("direction", "ltr");
    for (const reference of await page.locator("[data-problems] a bdi").all()) await expect(reference).toHaveCSS("direction", "ltr");
  }

  await page.goto(`/${cell.locale}/admin/bookings/LY-4K7QX2`);
  await expect(record(page)).toBeVisible();
  if (cell.locale === "ar") await expect(fact(page, "person").locator("bdi[dir=ltr]")).toHaveText("j•••@e•••");
  await check("booking");
  await button(page, words.contact.open).click();
  await expect(question(page)).toBeVisible();
  await check("booking-contact", true);
  await button(question(page), words.back).click();
  await button(page, words.cancel.open).click();
  await expect(question(page)).toBeVisible();
  await check("booking-cancel", true);
  await button(question(page), words.cancel.keep).click();
  await expect(question(page)).toHaveCount(0);

  await page.goto(MORITZ.href.replace("/de/", `/${cell.locale}/`));
  await page.getByRole("tablist", { name: admin.customer.tabs.label }).getByRole("tab", { name: admin.customer.tabs.bookings, exact: true }).click();
  await expect(account(page)).toBeVisible();
  await check("customer-tab");
  await button(page.locator("#main"), admin.customer.actions.more).click();
  await page.getByRole("menuitem", { name: admin.customer.actions.suspend, exact: true }).click();
  await expect(futureField(page).getByRole("switch")).not.toBeChecked();
  await check("suspend", true);
  expect(wrong, cellName(cell)).toEqual([]);
}

const CELLS = matrix({ widths: [320, 360, 390, 768, 1024, 1440, 1920], forcedColors: true, keyboard: true });

test.describe("Buchungen in the team console: the matrix (SA-2, SA-3, SA-4)", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);
  test.skip(({ isMobile }) => isMobile, "the matrix sets its own sizes; the desktop project runs it once");

  // One sign-in for every colour, motion and forced colours of a width in a language.
  const groups = new Map<string, Cell[]>();
  for (const cell of CELLS) {
    const name = cell.keyboard ? `${cell.locale}, the keyboard of a phone open` : `${cell.locale}, ${String(cell.width)} px`;
    groups.set(name, [...(groups.get(name) ?? []), cell]);
  }
  for (const [name, cells] of groups) {
    test(`B14: ${name}`, async ({ page }) => {
      test.setTimeout(240_000);
      await owner(page, cells[0]?.locale);
      for (const cell of cells) await test.step(cellName(cell), () => look(page, cell));
    });
  }
});

// ── Without the flag ────────────────────────────────────────────────────────────────────────────

test("B16: without the flag the console says nothing of bookings", async ({ page, isMobile }) => {
  test.skip(bookingsOn, "a build without NEXT_PUBLIC_BOOKINGS");
  await owner(page);
  for (const address of [PLACE, `${PLACE}/LY-4K7QX2`]) {
    const response = await page.goto(address);
    expect(response?.status(), address).toBe(404);
  }
  /** Words of `admin.bookings` that nothing else in the console says: not even in the page's source. */
  const words = [W.lead, W.demo, W.future.label, W.lookup.title, W.health.title, W.blockEnds];
  const silent = async (where: string) => {
    const html = await page.content();
    for (const word of words) expect(html, where).not.toContain(word);
  };
  await page.goto("/de/admin");
  await expect(page.locator("main [data-kpis]")).toBeVisible();
  if (isMobile) await page.getByRole("button", { name: new RegExp(`^${T.nav.more}`) }).last().click();
  await expect(page.locator("nav, [role=menu]").getByText(T.nav.reports, { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(page.locator("nav, [role=menu]").getByText(T.nav.bookings, { exact: true })).toHaveCount(0);
  await silent("the overview");
  await page.goto("/de/admin/team");
  await expect(page.getByText(T.permissions.reports_manage).filter({ visible: true }).first()).toBeVisible();
  for (const right of [T.permissions.bookings_view, T.permissions.bookings_manage]) await expect(page.locator("#main")).not.toContainText(right);
  await silent("the team");
  await page.goto("/de/admin/security?filter=blocked");
  await expect(page.getByRole("form", { name: T.security.blockTitle })).toBeVisible();
  await silent("Sicherheit");
  await page.goto(MORITZ.href);
  await expect(customerTab(page, "notes")).toBeVisible();
  await expect(customerTab(page, "bookings")).toHaveCount(0);
  await openSuspend(page);
  await expect(futureField(page)).toHaveCount(0);
  await expect(button(question(page), T.customer.actions.suspend)).toBeEnabled();
  await silent("the customer");
  await page.goto("/de/admin/reports");
  await expect(page.locator("[data-report]").first()).toBeVisible();
  await expect(page.locator(REPORT)).toHaveCount(0);
  await silent("the reports");
});
