import { randomUUID } from "node:crypto";

import { tokens } from "@linkyo/tokens";
import type { APIRequestContext, Page } from "@playwright/test";

import { booking as bookingPanel, button, contact, customerTab, fact, futureField, futureSwitch, giveReason, heading, lookup, lookUp, lookupField, mail, misfits, openSuspend, place, question, record, say, T, toasts, W } from "./admin-bookings";
import { accountStatus, book, creator, logged, mailsTo, REASON, recordAt, removeCreators, runJob, sendsAgain, statusOf, stepUp, suspendsAndCancels, typeCode, VISITOR } from "./admin-bookings-real";
import { bookingByReference, bookingSecretKnown, bookingsOn, hourIn, nextAddress, outboxOf, removeBookingAccount, seedBookingAccount, type BookingAccount } from "./bookings";
import { field, literal, session, sleeping } from "./db";
import { axe, settle } from "./matrix";
import { addTeamMember, clientAs, createRealAccount, createTeamMember, expect, openAs, readCapturedMail, realEnabled, service, signInTeam, teamClientAs, test, tokenOf, uniqueName, type TeamMember } from "./real";
import { codeBox, MFA } from "./team-mfa";
import de from "../src/messages/de.json" with { type: "json" };

/**
 * "Buchungen" in the team console with real accounts (ADR 0110 §15; supabase/migrations/20261225100000_booking_team.sql;
 * programme B8): what leaves the database, what is written into the log and which e-mails go out. The demo's side is
 * admin-bookings-app.spec.ts, the team's second step as a must admin-bookings-global-real.spec.ts.
 *
 * Every creator is seeded in SQL and deleted again; every visitor's address is fresh. Visitors book through the public
 * route, as the booking page does.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");
test.skip(process.env.EMAIL_TRANSPORT !== "capture", "Needs EMAIL_TRANSPORT=capture (the server's and this run's).");

/** The words of the visitor's report form. */
const R = de.report;

test.afterEach(removeCreators);

/** A visitor's report from the booking page, as the form files it. */
async function reportBookings(request: APIRequestContext, account: BookingAccount): Promise<string> {
  const reporter = `${uniqueName("melder").username}@example.com`;
  const answer = await request.post("/api/reports", {
    headers: { "x-forwarded-for": nextAddress() },
    data: { page: `linkyo.app/${account.username}/termin`, category: "fraud", explanation: "Diese Seite bietet Termine an, zu denen niemand erscheint.", name: "Kai Beispiel", email: reporter, goodFaith: true, locale: "de" },
  });
  expect(answer.status()).toBe(201);
  const { data } = await service().from("reports").select("id").eq("reporter_email", reporter).single();
  return data?.id ?? "";
}

/** An account seeded in SQL leaves Auth's token columns null, and then Auth cannot read the account, nor its address, back. */
async function readableByAuth(account: BookingAccount): Promise<void> {
  const columns = ["confirmation_token", "recovery_token", "email_change_token_new", "email_change", "email_change_token_current", "phone_change", "phone_change_token", "reauthentication_token"];
  const run = await session(`update auth.users set ${columns.map((column) => `${column} = coalesce(${column}, '')`).join(", ")} where id = ${literal(account.id)};`);
  expect(run.code, run.messages).toBe(0);
}

/** The toast after a mass cancellation: how many, and under it whether the creator heard of it. Readable as it stands. */
async function cancelledAndSaid(page: Page, count: number, sentence: string): Promise<void> {
  const done = toasts(page).filter({ hasText: say("future.done", { count }) });
  await expect(done).toContainText(sentence);
  // The reader has it before it goes: the pointer on it keeps it, as it keeps every toast.
  await done.hover();
  expect(await misfits(page)).toEqual([]);
  await settle(page);
  expect(await axe(page, "[role=region][aria-label$='(F8)']")).toEqual([]);
}

test.describe("Buchungen in the team console with real accounts @real", () => {
  test("R1: a member looks a booking up, and nothing that names the visitor reaches the browser @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host, { phone: "+49 30 23125 099", note: "Bitte hinten klingeln." });
    expect(visit.status).toBe(201);
    await mailsTo(visit.email, "booking-confirmation", 1);
    const admin = await createTeamMember("bk-admin", "admin");
    const answers: Promise<string>[] = [];
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());
      if (pathname.startsWith("/rest/") || pathname.startsWith("/api/")) answers.push(response.text().catch(() => ""));
    });
    await signInTeam(page, admin, "/de/admin/bookings");
    await expect(place(page)).toHaveAttribute("data-bookings", "ready");
    await lookUp(page, "reference", visit.reference.toLowerCase());
    await expect(bookingPanel(page, visit.reference)).toBeVisible();
    await expect(fact(page, "person")).toContainText("V•••");
    await expect(fact(page, "person")).toContainText("b•••@e•••");
    await expect(fact(page, "page")).toContainText(`@${host.username}`);
    await expect(mail(page, "confirmation")).toBeVisible();
    const bodies = await Promise.all(answers);
    expect(bodies.some((body) => body.includes(visit.reference))).toBe(true);
    for (const body of [...bodies, await page.content()]) for (const detail of [VISITOR, "Besucherin", visit.email, visit.email.split("@")[0] ?? "", "23125", "klingeln"]) expect(body, detail).not.toContain(detail);
    // Reading leaves no line in the log.
    expect(await logged(admin)).toEqual([]);
  });

  test("R2: an e-mail goes out again, once, and the history says who sent it @real", async ({ page, request, baseURL }) => {
    await sendsAgain({ page, request, baseURL });
  });

  test("R2b: three e-mails a day for one booking, whoever sent them: then a sentence stands in place of the button @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    await mailsTo(visit.email, "booking-confirmation", 1);
    // The creator sent two of them today.
    const { id } = await bookingByReference(visit.reference);
    const sent = await session(`insert into public.booking_events (booking_id, profile_id, at, actor, action) select ${literal(id)}, ${literal(host.id)}, now(), 'owner', 'resent' from generate_series(1, 2);`);
    expect(sent.code, sent.messages).toBe(0);
    await signInTeam(page, await createTeamMember("bk-admin", "admin"), recordAt(visit.reference));
    await expect(page.locator("[data-resend-limit]")).toHaveCount(0);
    await button(page, say("mails.resendLabel", { kind: W.mails.kinds.confirmation })).click();
    await mailsTo(visit.email, "booking-confirmation", 2);
    await page.reload();
    await expect(page.locator("[data-resend-limit]")).toHaveText(W.errors.limitResend);
    await expect(page.locator("[data-mails]").getByRole("button")).toHaveCount(0);
    // Only the e-mails have a limit.
    await expect(button(page, W.cancel.open)).toBeVisible();
  });

  test("R3 and R4: the contact details ask for a fresh code; closed, nothing happens; typed, the log names the booking only @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    const admin = await createTeamMember("bk-admin", "admin");
    await signInTeam(page, admin, recordAt(visit.reference), { minutesAgo: 11 });
    await button(page, W.contact.open).click();
    await giveReason(page, "creator_asked", W.contact.confirm);
    await expect(codeBox(stepUp(page))).toBeFocused();
    await button(stepUp(page), MFA.stepUp.cancel).click();
    await expect(toasts(page).filter({ hasText: MFA.stepUp.cancelled })).toBeVisible();
    await expect(contact(page)).toHaveCount(0);
    expect(await logged(admin)).toEqual([]);

    // The reason is still chosen, so a second try is one press.
    await button(page, W.contact.open).click();
    await expect(question(page).getByRole("radio", { name: W.reason.creator_asked, exact: true })).toBeChecked();
    await button(question(page), W.contact.confirm).click();
    await typeCode(page, admin);
    await expect(contact(page).locator("[data-contact=name]")).toContainText(VISITOR);
    await expect(contact(page).locator("[data-contact=email]")).toContainText(visit.email);
    await expect(contact(page).locator("[data-contact=phone]")).toContainText(W.contact.none);
    await expect(heading(page, 2, W.contact.title)).toBeFocused();
    expect(await logged(admin)).toEqual([`booking.contact_viewed ${visit.reference} {"reason": "creator_asked"}`]);
  });

  test("R5: a cancelled booking tells both sides, and its time can be booked again @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    await mailsTo(visit.email, "booking-confirmation", 1);
    expect((await book(request, baseURL, host, { startsAt: visit.startsAt })).status, "the time is taken").toBe(409);
    const admin = await createTeamMember("bk-admin", "admin");
    await signInTeam(page, admin, recordAt(visit.reference));
    await button(page, W.cancel.open).click();
    await expect(question(page)).toContainText(W.cancel.askMail);
    await giveReason(page, "visitor_asked", W.cancel.confirm);
    await expect(toasts(page).filter({ hasText: W.cancel.done })).toBeVisible();
    await expect(record(page).locator("[data-status=cancelled_owner]")).toBeVisible();
    await expect(button(page, W.cancel.open)).toHaveCount(0);
    const [off] = await mailsTo(visit.email, "booking-cancelled", 1);
    expect(off?.text).toContain(visit.reference);
    // Not in the creator's name: she did not ask for it.
    expect(off?.text).toContain("ist abgesagt.");
    expect(off?.text).not.toContain("hat deinen Termin abgesagt");
    await mailsTo(host.email, "booking-owner-cancelled", 1);
    expect(await logged(admin)).toEqual([`booking.cancel ${visit.reference} {"reason": "visitor_asked"}`]);
    expect((await book(request, baseURL, host, { startsAt: visit.startsAt })).status, "the time is free again").toBe(201);
  });

  test("R6: one address, two creators: both bookings, masked; the log says how many, never for whom @real", async ({ page, request, baseURL }) => {
    const [one, two] = [await creator(), await creator({ title: "Coaching" })];
    const first = await book(request, baseURL, one);
    const second = await book(request, baseURL, two, { email: first.email });
    const admin = await createTeamMember("bk-admin", "admin");
    const asked: string[] = [];
    page.on("request", (sent) => asked.push(sent.url()));
    await signInTeam(page, admin, "/de/admin/bookings");
    await lookUp(page, "email", first.email.toUpperCase());
    await expect(heading(page, 2, say("lookup.email.title", { count: 2 }))).toBeFocused();
    const found = page.locator("[data-found]");
    for (const [visit, host] of [[first, one], [second, two]] as const) {
      await expect(found.getByRole("link", { name: new RegExp(visit.reference) })).toBeVisible();
      await expect(found).toContainText(`@${host.username}`);
    }
    await expect(found).not.toContainText(VISITOR);
    expect(await logged(admin)).toEqual(['booking.find  {"count": 2}']);
    const address = first.email.split("@")[0] ?? "";
    expect(asked.filter((url) => url.toLowerCase().includes(address))).toEqual([]);
    const log = await session(`select 'hits', count(*) from public.audit_log where to_jsonb(audit_log)::text ilike ${literal(`%${address}%`)};`);
    expect(field(log, "hits")).toBe("0");
  });

  test("R7: without the second step the place reads, and whatever needs a code is closed, in the console and in the database @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    const admin = await createRealAccount({ ...uniqueName("bk-plain"), locale: "de", onboarded: true });
    await addTeamMember(admin, "admin");
    const client = await clientAs(admin.email);
    await openAs(page, client, "/de/admin/bookings");
    // The gate offers the second step first; put off for now, the console opens.
    await button(page, MFA.setup.later).click();
    await expect(place(page)).toHaveAttribute("data-bookings", "ready");
    await page.getByRole("radio", { name: W.lookup.ways.email, exact: true }).click();
    await expect(lookup(page).locator("[data-second-step-note]")).toContainText(W.secondStep.lookup);
    await expect(lookupField(page)).toHaveCount(0);
    await lookUp(page, "reference", visit.reference);
    await expect(bookingPanel(page, visit.reference).locator("[data-second-step-note]")).toContainText(W.secondStep.record);
    await expect(button(page, W.contact.open)).toHaveCount(0);
    await expect(button(page, W.cancel.open)).toHaveCount(0);

    const refused = await Promise.all([
      client.rpc("admin_booking_contact", { ref: visit.reference, reason: "legal" }),
      client.rpc("admin_booking_find", { email: visit.email }),
      client.rpc("admin_booking_cancel", { ref: visit.reference, reason: "legal" }),
      client.rpc("admin_bookings_cancel_future", { customer: host.id }),
    ]);
    expect(refused.map(({ data, error }) => [data, error?.message])).toEqual(Array.from({ length: 4 }, () => [null, "linkyo:mfaRequired"]));
    expect(await statusOf(visit.reference)).toBe("confirmed");
    expect(await logged(admin)).toEqual([]);
  });

  test("R8: a viewer reads and does nothing; an editor gets nothing at all, not even a line of the log @real", async ({ request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    await mailsTo(visit.email, "booking-confirmation", 1);
    const sent = field(await session(`select 'mail', n.id from public.booking_notifications n join public.bookings b on b.id = n.booking_id where b.reference = ${literal(visit.reference)} and n.kind = 'confirmation';`), "mail");
    const [viewer, editor, admin] = [await createTeamMember("bk-viewer", "viewer"), await createTeamMember("bk-editor", "editor"), await createTeamMember("bk-admin", "admin")];
    const calls = async (member: TeamMember) => {
      const client = await teamClientAs(member);
      const answers = {
        summary: await client.rpc("admin_bookings_summary"),
        account: await client.rpc("admin_bookings_account", { customer: host.id }),
        booking: await client.rpc("admin_booking", { ref: visit.reference }),
        contact: await client.rpc("admin_booking_contact", { ref: visit.reference, reason: "legal" }),
        find: await client.rpc("admin_booking_find", { email: visit.email }),
        resend: await client.rpc("admin_booking_resend", { ref: visit.reference, notification: sent }),
        cancel: await client.rpc("admin_booking_cancel", { ref: visit.reference, reason: "legal" }),
        cancelFuture: await client.rpc("admin_bookings_cancel_future", { customer: host.id }),
      };
      const headers = { authorization: `Bearer ${await tokenOf(client)}`, "x-forwarded-for": nextAddress() };
      const route = await request.post("/api/admin/bookings", { headers, data: { action: "cancel", reference: visit.reference, reason: "legal" } });
      return {
        said: Object.fromEntries(Object.entries(answers).map(([name, { data, error }]) => [name, error?.message ?? (data === null ? "nothing" : "ok")])),
        route: [route.status(), await route.json()],
        read: JSON.stringify(answers.booking.data),
        activity: JSON.stringify((await client.rpc("admin_activity", { max_rows: 200 })).data),
      };
    };
    // One line of the log to be seen, or not.
    expect((await (await teamClientAs(admin)).rpc("admin_booking_contact", { ref: visit.reference, reason: "legal" })).error).toBeNull();
    const no = "linkyo:forbidden";
    const writes = { contact: no, find: no, resend: no, cancel: no, cancelFuture: no };
    const seen = await calls(viewer);
    expect(seen.said).toEqual({ summary: "ok", account: "ok", booking: "ok", ...writes });
    expect(seen.route).toEqual([403, { ok: false, error: "forbidden" }]);
    expect(seen.read).not.toContain(visit.email);
    expect(seen.read).not.toContain("Besucherin");
    expect(seen.activity).toContain("booking.contact_viewed");
    const hidden = await calls(editor);
    expect(hidden.said).toEqual({ summary: no, account: no, booking: no, ...writes });
    expect(hidden.route).toEqual([403, { ok: false, error: "forbidden" }]);
    expect(hidden.activity).not.toContain("booking.");
    expect(hidden.activity).not.toContain(visit.reference);
    expect(await statusOf(visit.reference)).toBe("confirmed");
  });

  test("R9: from the booking page's own Melden to the team's decision and back @real", async ({ page, browser, request, baseURL }) => {
    // Her page has a block of her own with the id "bookings": hiding the bookings must not touch it.
    const host = await creator({ blocks: [{ id: "bookings", type: "link", visible: true, highlight: false, title: "Buchungsablauf", url: "https://example.com/ablauf" }] });
    const guest = await browser.newContext({ ...(baseURL ? { baseURL } : {}), extraHTTPHeaders: { "x-forwarded-for": nextAddress() } });
    const visitor = await guest.newPage();
    await visitor.goto(`/${host.username}/termin`);
    await expect(visitor.locator("[data-booking-flow]")).not.toHaveAttribute("data-booking-flow", "unavailable");
    const href = (await visitor.locator("footer").getByRole("link", { name: "Melden" }).getAttribute("href")) ?? "";
    await visitor.goto(href.replace(/^https?:\/\/[^/]+/, ""));
    const reporter = `${uniqueName("melder").username}@example.com`;
    await visitor.getByRole("radio").first().check();
    await visitor.getByLabel(R.form.explanation).fill("Diese Seite bietet Termine an, zu denen niemand erscheint.");
    await visitor.getByLabel(R.form.name).fill("Kai Beispiel");
    await visitor.getByLabel(R.form.email).fill(reporter);
    await visitor.getByRole("checkbox", { name: R.form.goodFaith }).check();
    await visitor.getByRole("button", { name: R.form.submit }).click();
    await expect(visitor.getByRole("heading", { name: R.done.title })).toBeVisible();
    const { data: filed } = await service().from("reports").select("id, url, profile_id").eq("reporter_email", reporter).single();
    expect(filed?.profile_id).toBe(host.id);
    expect(filed?.url).toMatch(new RegExp(`/${host.username}/termin$`));
    // Somebody else reports the same page, typed without https://.
    const second = await reportBookings(request, host);

    const admin = await createTeamMember("bk-admin", "admin");
    await signInTeam(page, admin, "/de/admin/reports");
    const card = page.locator(`[data-report="${filed?.id ?? ""}"]`);
    await expect(card.getByText(T.reports.bookings, { exact: true })).toBeVisible();
    await expect(page.locator(`[data-report="${second}"]`).getByText(T.reports.bookings, { exact: true })).toBeVisible();
    const sheet = page.getByRole("dialog");
    await button(card, T.reports.decide).click();
    await sheet.getByRole("radio", { name: new RegExp(`^${T.reports.decisions.hide_block}`) }).click();
    await expect(sheet.getByRole("radio", { name: T.reports.dialog.bookings, exact: true })).toBeChecked();
    await expect(sheet.getByRole("radio", { name: "Buchungsablauf", exact: true })).toBeEnabled();
    await sheet.getByRole("textbox").fill(REASON);
    await button(sheet, T.reports.dialog.confirm).click();
    await expect(toasts(page).filter({ hasText: T.reports.toast.done })).toBeVisible();

    await visitor.goto(`/${host.username}/termin`);
    await expect(visitor.locator("[data-booking-flow]")).toHaveAttribute("data-booking-flow", "unavailable");
    expect((await book(request, baseURL, host)).status).not.toBe(201);
    await visitor.goto(`/${host.username}`);
    await expect(visitor.getByRole("link", { name: /Buchungsablauf/ })).toBeVisible();

    // Opened again from the second report: the bookings are hidden already, her block is not.
    await button(page.locator(`[data-report="${second}"]`), T.reports.decide).click();
    await sheet.getByRole("radio", { name: new RegExp(`^${T.reports.decisions.hide_block}`) }).click();
    await expect(sheet.getByRole("radio", { name: T.reports.dialog.blockHidden.replace("{label}", T.reports.dialog.bookings), exact: true })).toBeDisabled();
    await expect(sheet.getByRole("radio", { name: "Buchungsablauf", exact: true })).toBeEnabled();
    await button(sheet, T.reports.dialog.cancel).click();

    await page.getByRole("tab", { name: T.reports.tabs.decided }).click();
    await button(card, T.reports.inForce.lift).click();
    await question(page).getByRole("textbox").fill("Der Creator hat es geklärt.");
    await button(question(page), T.reports.inForce.liftConfirm).click();
    await expect(toasts(page).filter({ hasText: T.reports.toast.lifted })).toBeVisible();
    await visitor.goto(`/${host.username}/termin`);
    await expect(visitor.locator("[data-booking-flow]")).not.toHaveAttribute("data-booking-flow", "unavailable");
    expect((await book(request, baseURL, host)).status).toBe(201);
    await guest.close();
  });

  test("R10: a suspension is in force before the code is typed; then every future booking is cancelled and the job tells the visitors @real", async ({ page, request, baseURL }) => {
    await suspendsAndCancels({ page, request, baseURL });
  });

  test("R11: the code dialog closed: suspended, the bookings stand, and the customer's tab cancels them later @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    await readableByAuth(host);
    const visit = await book(request, baseURL, host);
    await mailsTo(visit.email, "booking-confirmation", 1);
    const admin = await createTeamMember("bk-admin", "admin");
    await signInTeam(page, admin, `/de/admin/customers/${host.id}`, { minutesAgo: 11 });
    const dialog = await openSuspend(page, REASON);
    await futureSwitch(page).click();
    await button(dialog, T.customer.actions.suspend).click();
    await button(stepUp(page), MFA.stepUp.cancel).click();
    await expect(toasts(page).filter({ hasText: W.future.notDone })).toBeVisible();
    // The stop stands, so nobody says that nothing was changed.
    await expect(toasts(page).filter({ hasText: MFA.stepUp.cancelled })).toHaveCount(0);
    expect(await accountStatus(host)).toBe("suspended");
    expect(await statusOf(visit.reference)).toBe("confirmed");

    await customerTab(page, "bookings").click();
    await page.locator("[data-cancel-future]").getByRole("button", { name: W.future.label }).click();
    await button(question(page), say("future.confirm", { count: 1 })).click();
    // Nobody writes to the creator before something is cancelled.
    expect(await readCapturedMail({ to: host.email, tag: "bookings-cancelled" })).toEqual([]);
    await typeCode(page, admin);
    await cancelledAndSaid(page, 1, W.future.creatorMailed);
    await expect(page.locator("[data-cancel-future]")).toHaveCount(0);
    expect(await statusOf(visit.reference)).toBe("cancelled_owner");

    // The creator reads what was cancelled and the reason of the suspension, and nothing of who had booked.
    const [told] = await mailsTo(host.email, "bookings-cancelled", 1);
    expect(told?.subject).toBe("Wir haben 1 künftige Buchung auf deiner Seite abgesagt");
    expect(told?.text).toContain(`/${host.username} abgesagt.`);
    expect(told?.text).toContain(`„${REASON}“`);
    for (const detail of [VISITOR, visit.email, visit.reference]) expect(`${told?.text ?? ""}${told?.html ?? ""}`, detail).not.toContain(detail);
  });

  test("R11b: an account stopped without a decision on file: the bookings are cancelled, and the console asks the member to write to the creator @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    await readableByAuth(host);
    const visits = [await book(request, baseURL, host, { startsAt: hourIn(3) }), await book(request, baseURL, host, { startsAt: hourIn(4) })];
    expect((await session(`update public.profiles set status = 'suspended' where id = ${literal(host.id)};`)).code).toBe(0);
    const admin = await createTeamMember("bk-admin", "admin");
    // On a phone: the longest of the sentences, over the tab bar.
    await page.setViewportSize({ width: 360, height: 740 });
    await signInTeam(page, admin, `/de/admin/customers/${host.id}`);
    await customerTab(page, "bookings").click();
    await page.locator("[data-cancel-future]").getByRole("button", { name: W.future.label }).click();
    await button(question(page), say("future.confirm", { count: 2 })).click();
    await cancelledAndSaid(page, 2, W.future.creatorNotMailed);
    // There is something to do: the sentence stays past a toast's time, until the member closes it.
    const task = toasts(page).filter({ hasText: W.future.creatorNotMailed });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(tokens.motion.delay.toast + 1_000);
    await expect(task).toBeVisible();
    await task.getByRole("button").click();
    await expect(task).toHaveCount(0);
    for (const { reference } of visits) expect(await statusOf(reference)).toBe("cancelled_owner");
    expect(await readCapturedMail({ to: host.email, tag: "bookings-cancelled" })).toEqual([]);
  });

  test("R12: hiding the bookings and taking the page offline leave the bookings, unless the member says otherwise @real", async ({ page, request, baseURL }) => {
    const admin = await createTeamMember("bk-admin", "admin");
    for (const decision of ["hide_block", "unpublish"] as const) {
      const host = await creator();
      const visit = await book(request, baseURL, host);
      const report = await reportBookings(request, host);
      await signInTeam(page, admin, "/de/admin/reports");
      await button(page.locator(`[data-report="${report}"]`), T.reports.decide).click();
      const sheet = page.getByRole("dialog");
      await sheet.getByRole("radio", { name: new RegExp(`^${T.reports.decisions[decision]}`) }).click();
      await expect(futureSwitch(page)).not.toBeChecked();
      await expect(futureField(page)).toContainText("Es ist 1 Buchung.");
      await sheet.getByRole("textbox").fill(REASON);
      await button(sheet, T.reports.dialog.confirm).click();
      await expect(toasts(page).filter({ hasText: T.reports.toast.done })).toBeVisible();
      expect(await statusOf(visit.reference), decision).toBe("confirmed");
    }
    expect(await logged(admin)).toEqual([]);
  });

  test("R13: another member was faster: the page says so and shows how the booking stands @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    const [admin, other] = [await createTeamMember("bk-admin", "admin"), await createTeamMember("bk-other", "admin")];
    await signInTeam(page, admin, recordAt(visit.reference));
    await expect(button(page, W.cancel.open)).toBeVisible();
    expect((await (await teamClientAs(other)).rpc("admin_booking_cancel", { ref: visit.reference, reason: "abuse" })).error).toBeNull();
    await button(page, W.cancel.open).click();
    await giveReason(page, "visitor_asked", W.cancel.confirm);
    await expect(toasts(page).filter({ hasText: W.errors.state })).toBeVisible();
    await expect(record(page).locator("[data-status=cancelled_owner]")).toBeVisible();
    await expect(button(page, W.cancel.open)).toHaveCount(0);
    // The button that had the focus is gone; how the booking stands has it now.
    await expect(heading(page, 2, W.record.facts)).toBeFocused();
    expect(await logged(admin)).toEqual([]);
  });

  test("R13b: what could not be read is read again, and the focus stays with it @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    const admin = await createTeamMember("bk-admin", "admin");
    let fails = true;
    await page.route(/\/rest\/v1\/rpc\/(admin_booking|admin_bookings_account)$/, (route) => (fails ? route.abort() : route.continue()));
    await signInTeam(page, admin, recordAt(visit.reference));
    const notice = page.locator("#main [data-load-failed]");
    const again = notice.getByRole("button");
    const inVain = () => Promise.all([page.waitForEvent("requestfailed"), again.press("Enter")]);
    const title = page.locator("#main h1", { hasText: visit.reference });
    await inVain();
    await expect(title).toBeFocused();
    await expect(notice).toBeVisible();
    fails = false;
    await again.press("Enter");
    await expect(bookingPanel(page, visit.reference)).toBeVisible();
    await expect(title).toBeFocused();

    // The same where an account's bookings stand.
    fails = true;
    await page.goto(`/de/admin/customers/${host.id}`);
    await customerTab(page, "bookings").click();
    await inVain();
    await expect(heading(page, 2, W.title)).toBeFocused();
    fails = false;
    await again.press("Enter");
    await expect(page.locator("[data-account-bookings=ready]")).toBeVisible();
    await expect(heading(page, 2, W.title)).toBeFocused();
  });

  test("R14: an answer lost on its way is looked up, never sent again: one cancellation for each visitor @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    await readableByAuth(host);
    const visits = [await book(request, baseURL, host, { startsAt: hourIn(3) }), await book(request, baseURL, host, { startsAt: hourIn(4) }), await book(request, baseURL, host, { startsAt: hourIn(5) })];
    for (const visit of visits) await mailsTo(visit.email, "booking-confirmation", 1);
    const admin = await createTeamMember("bk-admin", "admin");
    const posted: string[] = [];
    // The database writes it, and the answer never arrives.
    await page.route("**/api/admin/bookings", async (route) => {
      posted.push((route.request().postDataJSON() as { action: string }).action);
      const answered = await route.fetch();
      expect(answered.status()).toBe(200);
      await route.fulfill({ status: 502, contentType: "text/html", body: "<h1>Bad gateway</h1>" });
    });
    const [first] = visits;
    if (!first) throw new Error("no booking");
    await signInTeam(page, admin, recordAt(first.reference));
    await button(page, W.cancel.open).click();
    await giveReason(page, "visitor_asked", W.cancel.confirm);
    await expect(toasts(page).filter({ hasText: W.cancel.done })).toBeVisible();
    await expect(record(page).locator("[data-status=cancelled_owner]")).toBeVisible();

    await page.goto(`/de/admin/customers/${host.id}`);
    const dialog = await openSuspend(page, REASON);
    await expect(futureField(page)).toContainText("Es sind 2 Buchungen.");
    await futureSwitch(page).click();
    await button(dialog, T.customer.actions.suspend).click();
    // Only the lost answer knew of the creator's e-mail. It went out, once, and the member hears that nobody can say.
    await cancelledAndSaid(page, 2, W.future.creatorUnclear);
    expect(posted).toEqual(["cancel", "cancelFuture"]);
    const [told] = await mailsTo(host.email, "bookings-cancelled", 1);
    expect(told?.subject).toBe("Wir haben 2 künftige Buchungen auf deiner Seite abgesagt");
    expect(told?.text).toContain(REASON);
    await runJob(request);
    for (const visit of visits) {
      expect(await statusOf(visit.reference)).toBe("cancelled_owner");
      await mailsTo(visit.email, "booking-cancelled", 1);
      expect((await outboxOf((await bookingByReference(visit.reference)).id)).filter(({ kind }) => kind === "cancelled")).toHaveLength(1);
    }
    await mailsTo(host.email, "bookings-cancelled", 1);
    expect((await logged(admin)).map((line) => line.split(" ")[0])).toEqual(["booking.cancel", "booking.cancel_future"]);
  });

  test("R15: suspended, cancelled and deleted before the job ran: every visitor still hears of it, without a link to a booking that is gone @real", async ({ request, baseURL }) => {
    const host = await seedBookingAccount({ prefix: "team" });
    const visits = [await book(request, baseURL, host, { startsAt: hourIn(3) }), await book(request, baseURL, host, { startsAt: hourIn(4) })];
    for (const visit of visits) await mailsTo(visit.email, "booking-confirmation", 1);
    const owner = await createTeamMember("bk-owner", "owner");
    const client = await teamClientAs(owner);
    const suspended = await request.post(`/api/admin/customers/${host.id}/status`, {
      headers: { authorization: `Bearer ${await tokenOf(client)}`, "x-forwarded-for": nextAddress() },
      data: { next: "suspended", ground: "terms", reason: REASON },
    });
    expect(suspended.status()).toBe(200);
    // All in one transaction, so no job of another spec comes between the cancellation and the deletion.
    const claims = JSON.stringify(JSON.parse(Buffer.from((await tokenOf(client)).split(".")[1] ?? "", "base64url").toString("utf8")));
    const gone = await session(`begin;
select set_config('request.jwt.claims', ${literal(claims)}, true) is not null; set local role authenticated;
select 'cancelled', public.admin_bookings_cancel_future(${literal(host.id)}) ->> 'cancelled';
reset role;
delete from auth.users where id = ${literal(host.id)};
commit;`);
    expect(gone.code, gone.messages).toBe(0);
    expect(field(gone, "cancelled")).toBe("2");
    await runJob(request);
    for (const visit of visits) {
      const [off] = await mailsTo(visit.email, "booking-cancelled", 1);
      expect(off?.text).toContain(visit.reference);
      expect(`${off?.text ?? ""}${off?.html ?? ""}`).not.toMatch(/termin#/);
    }
    await removeBookingAccount(host);
  });

  test("R16: one action at a time: while the contact details are on their way nothing else opens a question, and then it does @real", async ({ page, request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    await mailsTo(visit.email, "booking-confirmation", 1);
    const admin = await createTeamMember("bk-admin", "admin");
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route("**/rest/v1/rpc/admin_booking_contact", async (route) => {
      await held;
      await route.continue();
    });
    await signInTeam(page, admin, recordAt(visit.reference));
    await button(page, W.contact.open).click();
    await giveReason(page, "creator_asked", W.contact.confirm);
    const waiting = button(page, W.contact.open);
    await expect(waiting).toHaveAttribute("aria-busy", "true");
    // The others stand back where everybody sees it: a question that opened now would close on a call nobody makes.
    await expect(button(page, W.cancel.open)).toBeDisabled();
    await expect(button(page, say("mails.resendLabel", { kind: W.mails.kinds.confirmation }))).toBeDisabled();
    await waiting.press("Enter");
    await expect(question(page)).toHaveCount(0);

    answer();
    await expect(contact(page).locator("[data-contact=email]")).toContainText(visit.email);
    await button(page, W.cancel.open).click();
    await giveReason(page, "visitor_asked", W.cancel.confirm);
    await expect(toasts(page).filter({ hasText: W.cancel.done })).toBeVisible();
    expect(await statusOf(visit.reference)).toBe("cancelled_owner");
  });

  test("R17: a page is looked up on its own, and a look-up that failed never reads as a page that is not there @real", async ({ page }) => {
    const host = await creator();
    const admin = await createTeamMember("bk-admin", "admin");
    let answer: () => void = () => undefined;
    let fails = false;
    let held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route("**/rest/v1/rpc/admin_customer_lookup", async (route) => {
      await held;
      if (fails) await route.abort();
      else await route.continue();
    });
    await signInTeam(page, admin, "/de/admin/bookings");
    const search = button(lookup(page), W.lookup.submit);
    await lookUp(page, "page", host.username);
    await expect(search).toHaveAttribute("aria-busy", "true");
    await expect(lookup(page).getByRole("status").filter({ hasText: W.lookup.searching })).toHaveCount(1);
    await expect(lookup(page).getByRole("alert")).toHaveCount(0);
    answer();
    await expect(page.locator("[data-account-bookings]")).toBeVisible();
    await expect(heading(page, 2, say("lookup.page.title", { page: host.username }))).toBeFocused();

    // Not readable: the field says that, and the next search asks again.
    held = Promise.resolve();
    fails = true;
    await page.reload();
    await lookUp(page, "page", host.username);
    await expect(lookup(page)).toContainText(W.lookup.page.failed);
    await expect(lookupField(page)).toBeFocused();
    fails = false;
    await search.click();
    await expect(page.locator("[data-account-bookings]")).toBeVisible();
    await expect(lookup(page)).not.toContainText(W.lookup.page.failed);

    // The database answered, so a page it does not know does not exist.
    await lookUp(page, "page", "gibt-es-hier-nicht");
    await expect(lookup(page)).toContainText(say("lookup.page.unknown", { page: "gibt-es-hier-nicht" }));
  });

  test("two at once: a stop lifted while the cancellation waits cancels nothing @real", async ({ request, baseURL }) => {
    const host = await creator();
    const visit = await book(request, baseURL, host);
    const client = await teamClientAs(await createTeamMember("bk-admin", "admin"));
    const decision = field(
      await session(`insert into public.moderation_decisions (profile_id, username, action, block_id, block_label, ground, reason, decided_by)
  values (${literal(host.id)}, ${literal(host.username)}, 'hide_block', 'profile.bookings', 'Buchungen', 'terms', ${literal(REASON)}, null) returning 'decision', id;`),
      "decision",
    );
    // Somebody holds the account's row; the cancellation waits for it, and meanwhile the stop is lifted.
    const marker = `held-${randomUUID().slice(0, 8)}`;
    const holder = session(`begin; select 1 from public.booking_settings where profile_id = ${literal(host.id)} for update; select ${literal(marker)}, pg_sleep(1.5); commit;`);
    await sleeping(marker);
    const waiting = client.rpc("admin_bookings_cancel_future", { customer: host.id }).then((answer) => answer);
    await expect
      .poll(async () => field(await session("select 'waiting', count(*) from pg_stat_activity where wait_event_type = 'Lock' and query like '%admin_bookings_cancel_future%';"), "waiting"), { intervals: [50] })
      .toBe("1");
    expect((await session(`update public.moderation_decisions set lifted_at = now() where id = ${literal(decision)};`)).code).toBe(0);
    const { error } = await waiting;
    expect([error?.message, error?.details]).toEqual(["linkyo:state", "notStopped"]);
    await holder;
    expect(await statusOf(visit.reference)).toBe("confirmed");
  });
});
