import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import type { APIRequestContext, Locator, Page } from "@playwright/test";

import { bookingByReference, bookingRequest, bookingSecretKnown, bookingsOn, nextAddress, outboxOf, ownPage, removeBookingAccount, seedBookingAccount, setHeartbeat, type BookingAccount, type SeedOptions } from "./bookings";
import { actions, closeSheet, CSV_COLUMNS, csvCells, exportedData, fillAdd, focusAgain, fromMore, gaps, openAdd, openBooking, ready, rows, toasts, visibleButton } from "./bookings-dashboard";
import { field, literal, session, type Session } from "./db";
import { expect, readCapturedMail, realEnabled, signIn, test } from "./real";

/**
 * Buchungen in the dashboard with a real account (ADR 0110 §4, §14; plan B6 items 1, 2 and 2a): the reads go to the
 * owner's functions as the signed-in user, the actions that send mail through `POST /api/bookings/owner`, and each
 * test reads the database back. The same acceptance with the demo's sample is in e2e/bookings-dashboard-app.spec.ts.
 *
 * Every test seeds an account of its own (e2e/bookings.ts: open around the clock in Berlin, no notice, one studio
 * option "Beratung" of 60 minutes, free), books through the booking route as a visitor would, and changes in SQL only
 * what a visitor cannot: the hours, a buffer, a start in the past, a lapsed request, the day's e-mails. The clock is
 * the real one: the bookings lie on days ahead, in Berlin's time.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");

test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

const DAY = 86_400_000;
const ZONE = "Europe/Berlin";

/** The Berlin date `days` days from now (YYYY-MM-DD). */
const dayAhead = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date(Date.now() + days * DAY));

/** A wall clock time in Berlin on `day` as an ISO instant (no change of clocks falls on the hours used here). */
function berlinAt(day: string, time: string): string {
  const near = new Date(`${day}T${time}:00Z`);
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, timeZoneName: "longOffset" }).formatToParts(near).find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  const sign = offset === "GMT" ? "+00:00" : offset.slice(3);
  return new Date(`${day}T${time}:00${sign}`).toISOString();
}

/** A clock time in a zone, as the dashboard words it in German. */
const clockIn = (zone: string, iso: string) => new Intl.DateTimeFormat("de-DE", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

const accounts: BookingAccount[] = [];

test.afterEach(async () => {
  for (const account of accounts.splice(0)) await removeBookingAccount(account);
});

async function sql(script: string): Promise<Session> {
  const result = await session(script);
  expect(result.code, result.messages).toBe(0);
  return result;
}

/**
 * A fresh account (seedBookingAccount), removed after the test, that can sign in: Auth reads its token columns as
 * text, so the ones the SQL seed leaves null become empty.
 */
async function seed(options: SeedOptions = {}): Promise<BookingAccount> {
  const account = await seedBookingAccount({ prefix: "bd", ...options });
  accounts.push(account);
  await sql(`
update auth.users set confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
  email_change_token_new = coalesce(email_change_token_new, ''), email_change_token_current = coalesce(email_change_token_current, ''),
  email_change = coalesce(email_change, ''), phone_change = coalesce(phone_change, ''), phone_change_token = coalesce(phone_change_token, ''),
  reauthentication_token = coalesce(reauthentication_token, '') where id = ${literal(account.id)};
`);
  return account;
}

/** Hours from 9 to 17 every day, instead of around the clock. */
const dayHours = (account: BookingAccount) =>
  sql(`
delete from public.booking_hours where profile_id = ${literal(account.id)};
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute) select ${literal(account.id)}, d, 540, 1020 from generate_series(1, 7) d;
`);

/** The legal notice, filled in and saved under Einstellungen › Rechtliches. */
async function legalScreen(page: Page, notice: { name: string; address: string }): Promise<void> {
  await page.goto("/de/app/settings/legal");
  await page.getByLabel(/^Vollständiger Name/).fill(notice.name);
  await page.getByLabel(/^Ladungsfähige Anschrift/).fill(notice.address);
  await page.getByLabel(/^Kontakt-E-Mail/).fill("karla@example.com");
  await visibleButton(page, "Impressum speichern").click();
  await expect(toasts(page).filter({ hasText: "Impressum gespeichert" })).toBeVisible();
}

interface Made {
  id: string;
  reference: string;
}

/** A visitor's booking through the booking route (201), as the form sends it. */
async function book(request: APIRequestContext, baseURL: string | undefined, account: BookingAccount, startsAt: string, name: string, overrides: Record<string, unknown> = {}): Promise<Made> {
  const response = await request.post(`/api/bookings/${account.username}`, { headers: ownPage(baseURL, nextAddress()), data: bookingRequest(account, { startsAt, name, ...overrides }) });
  expect(response.status(), await response.text()).toBe(201);
  const reference = ((await response.json()) as { booking: { reference: string } }).booking.reference;
  return { id: (await bookingByReference(reference)).id, reference };
}

/** Moves a booking into the past (`hoursAgo` hours before now, an hour long), as time would. */
const intoThePast = (made: Made, hoursAgo: number) =>
  sql(`update public.bookings set starts_at = now() - make_interval(hours => ${String(hoursAgo)}), ends_at = now() - make_interval(hours => ${String(hoursAgo)}) + interval '1 hour' where id = ${literal(made.id)};`);

interface Row {
  status: string;
  startsAt: string;
  reschedules: number;
  sequence: number;
  flagged: boolean;
  name: string;
  email: string;
  cancelReason: string;
}

/** The booking's row as the database keeps it ("" for null). */
async function row(id: string): Promise<Row> {
  const read = await sql(`
select 'status', status from public.bookings where id = ${literal(id)};
select 'starts', to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS".000Z"') from public.bookings where id = ${literal(id)};
select 'reschedules', reschedules from public.bookings where id = ${literal(id)};
select 'sequence', sequence from public.bookings where id = ${literal(id)};
select 'flagged', flagged from public.bookings where id = ${literal(id)};
select 'name', coalesce(visitor_name, '') from public.bookings where id = ${literal(id)};
select 'email', coalesce(visitor_email::text, '') from public.bookings where id = ${literal(id)};
select 'reason', coalesce(cancel_reason, '') from public.bookings where id = ${literal(id)};
`);
  return {
    status: field(read, "status"),
    startsAt: field(read, "starts"),
    reschedules: Number(field(read, "reschedules")),
    sequence: Number(field(read, "sequence")),
    flagged: field(read, "flagged") === "t",
    name: field(read, "name"),
    email: field(read, "email"),
    cancelReason: field(read, "reason"),
  };
}

/** The booking the owner entered under this name. */
async function ownerBooking(account: BookingAccount, name: string): Promise<{ id: string; mailed: boolean }> {
  const read = await sql(`
select 'id', id from public.bookings where profile_id = ${literal(account.id)} and visitor_name = ${literal(name)} and source = 'owner';
`);
  const id = field(read, "id");
  return { id, mailed: (await outboxOf(id)).some((entry) => entry.recipient === "visitor") };
}

/** Signs the owner in and opens Buchungen. */
async function openReal(page: Page, account: BookingAccount, pane: "" | "/hours" | "/options" = ""): Promise<void> {
  await signIn(page, account.email, `/de/app/bookings${pane}`);
  await page.waitForURL(`**/de/app/bookings${pane}`);
  await ready(page, pane === "" ? "overview" : pane === "/hours" ? "hours" : "options");
}

/** The day button of the move view that is chosen. */
const chosenDay = (view: Locator) => view.locator("[data-move-view] button[aria-pressed=true], button[aria-pressed=true]").first();

test.describe("Buchungen with a real account @real", () => {
  test("DG11: Verschieben is a view pushed in the same sheet, with live times without the booking itself; Back at each level on a phone and from lg; the move saves @real", async ({ page, request, baseURL, isMobile }) => {
    const account = await seed();
    // Half-hour steps, so a time that overlaps the booking's own hour can show that it does not block itself.
    await sql(`update public.booking_settings set slot_step_minutes = 30 where profile_id = ${literal(account.id)};`);
    const day = dayAhead(3);
    const sara = await book(request, baseURL, account, berlinAt(day, "10:00"), "Sara Haddad", { timeZone: "Asia/Dubai" });
    await book(request, baseURL, account, berlinAt(day, "12:00"), "Paul Kern");
    await openReal(page, account);

    const sizes = isMobile ? [null] : [{ width: 390, height: 844 }, { width: 1024, height: 768 }];
    for (const size of sizes) {
      if (size) await page.setViewportSize(size);
      const where = size ? `${String(size.width)} px` : "phone";
      const sheet = await openBooking(page, "Sara Haddad");
      await expect(sheet.locator("[data-visitor-zone]"), where).toContainText("Für Sara Haddad: ");
      await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
      const view = sheet.locator("[data-move-view]");
      await expect(view, where).toBeVisible();
      await expect(sheet.getByRole("heading", { name: "Verschieben" })).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(1);
      // The day's live times from the owner route: not her own 10:00, but 10:30 (which overlaps her hour: the booking
      // does not block itself); not Paul's 12:00 nor 11:30, which runs into it.
      const times = view.locator('input[name="move-times"]');
      await expect(times.first()).toBeAttached();
      const values = await times.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
      expect(values, where).not.toContain(berlinAt(day, "10:00"));
      expect(values, where).toContain(berlinAt(day, "10:30"));
      expect(values, where).toContain(berlinAt(day, "09:00"));
      expect(values, where).not.toContain(berlinAt(day, "11:30"));
      expect(values, where).not.toContain(berlinAt(day, "12:00"));
      expect(values, where).toContain(berlinAt(day, "13:00"));
      // A chosen time is named in her zone as well.
      const later = berlinAt(day, "15:00");
      await view.locator("label").filter({ has: page.locator(`input[value="${later}"]`) }).click();
      await expect(view.locator("[data-visitor-zone]")).toContainText(`Für Sara Haddad: ${clockIn("Asia/Dubai", later)} (`);
      // "Datum wählen" opens the month inline, in the same sheet.
      await view.getByRole("button", { name: "Datum wählen" }).click();
      await expect(view.locator("[data-move-calendar]")).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(1);
      const back = visibleButton(sheet, "Zurück");
      if (size?.width === 390 || isMobile) await expect(back).toHaveText("Zurück");
      else await expect(back).toHaveText("");
      await back.click();
      await expect(view.locator("[data-move-calendar]")).toBeHidden();
      await expect(view).toBeVisible();
      await visibleButton(sheet, "Zurück").click();
      await expect(sheet.locator("[data-move-view]")).toBeHidden();
      await expect(sheet.getByRole("heading", { name: "Sara Haddad" })).toBeVisible();
      expect((await row(sara.id)).startsAt, where).toBe(berlinAt(day, "10:00"));
      await closeSheet(sheet);
    }

    // The move itself: saved by the route, told to her, and not one of her own moves.
    const sheet = await openBooking(page, "Sara Haddad");
    await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
    const view = sheet.locator("[data-move-view]");
    const later = berlinAt(day, "15:00");
    await view.locator("label").filter({ has: page.locator(`input[value="${later}"]`) }).click();
    await visibleButton(sheet, "Verschieben").click();
    await expect(toasts(page).filter({ hasText: "Verschoben" })).toContainText("Sara Haddad wird per E-Mail informiert.");
    await expect(actions(sheet)).toBeVisible();
    const moved = await row(sara.id);
    expect(moved).toMatchObject({ startsAt: later, reschedules: 0, sequence: 1, flagged: false, status: "confirmed" });
    // One update for her, waiting or already sent by the route right after its answer (plan B5).
    const toSara = (await outboxOf(sara.id)).filter((entry) => entry.recipient === "visitor").map((entry) => `${entry.kind}:${entry.state}`);
    expect(toSara.filter((entry) => /^updated:(queued|sent)$/.test(entry))).toHaveLength(1);
  });

  test("a move outside the hours saves after its warning; the visitor's reschedules stay unchanged @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    await dayHours(account);
    const day = dayAhead(3);
    const lea = await book(request, baseURL, account, berlinAt(day, "10:00"), "Lea Brandt");
    await openReal(page, account);
    const sheet = await openBooking(page, "Lea Brandt");
    await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
    const view = sheet.locator("[data-move-view]");
    await expect(view.locator('input[name="move-times"]').first()).toBeAttached();
    const late = berlinAt(day, "19:00");
    await expect(view.locator(`input[value="${late}"]`)).toHaveCount(0);
    await view.getByRole("switch", { name: /^Auch außerhalb meiner Zeiten/ }).click();
    await view.locator("label").filter({ has: page.locator(`input[name="move-times-outside"][value="${late}"]`) }).click();
    await visibleButton(sheet, "Verschieben").click();
    await expect(view.getByText("Außerhalb deiner Zeiten")).toBeVisible();
    await expect(view.getByText("Du kannst den Termin trotzdem verschieben.")).toBeVisible();
    expect((await row(lea.id)).startsAt).toBe(berlinAt(day, "10:00"));
    await visibleButton(sheet, "Trotzdem verschieben").click();
    await expect(toasts(page).filter({ hasText: "Verschoben" })).toContainText("Lea Brandt wird per E-Mail informiert.");
    await expect(actions(sheet)).toBeVisible();
    await expect(sheet.getByText("Außerhalb deiner Zeiten")).toBeVisible();
    await expect(sheet.locator("[data-history] li").last()).toContainText(/^Verschoben: .+10:00 → .+19:00 · von dir/);
    expect(await row(lea.id)).toMatchObject({ startsAt: late, reschedules: 0, sequence: 1, flagged: true });
  });

  test("Absagen asks in a ConfirmDialog; the toast names the person and offers no Undo; the visitor's e-mail is written @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    const lea = await book(request, baseURL, account, berlinAt(dayAhead(3), "10:00"), "Lea Brandt");
    await openReal(page, account);
    const sheet = await openBooking(page, "Lea Brandt");
    await actions(sheet).getByRole("button", { name: "Absagen", exact: true }).click();
    const dialog = page.getByRole("alertdialog", { name: "Buchung absagen?" });
    await expect(dialog).toContainText("Lea Brandt wird per E-Mail informiert. Die Zeit wird wieder frei.");
    await dialog.getByLabel("Nachricht an Lea Brandt (optional)").fill("Ich bin leider krank.");
    await dialog.getByRole("button", { name: "Absagen", exact: true }).click();
    const toast = toasts(page).filter({ hasText: "Abgesagt" });
    await expect(toast).toContainText("Lea Brandt wird per E-Mail informiert.");
    await expect(toast.locator("button")).toHaveCount(1);
    await expect(sheet.locator("[data-status=cancelled_owner]")).toBeVisible();
    // The message goes to her with the cancellation (booking_owner_cancel); the reason stays hers to give.
    expect(await row(lea.id)).toMatchObject({ status: "cancelled_owner", cancelReason: "", sequence: 1 });
    const toLea = (await outboxOf(lea.id)).filter((entry) => entry.recipient === "visitor").map((entry) => `${entry.kind}:${entry.state}`);
    // Written for her, and sent by the route right after its answer (plan B5) or by the job.
    expect(toLea.filter((entry) => /^cancelled:(queued|sent)$/.test(entry))).toHaveLength(1);
    // Her confirmation went before (sent) or is withdrawn (superseded); none goes after the cancellation.
    expect(toLea.filter((entry) => /^confirmation:(sent|superseded)$/.test(entry))).toHaveLength(1);
    // The message is in her cancellation: in its snapshot while it waits, in the e-mail itself once sent (the
    // snapshot is emptied then; the capture file carries the provider id).
    await expect(async () => {
      const read = await sql(`select 'told', state || '|' || coalesce(provider_id, '') || '|' || (snapshot::text like '%Ich bin leider krank.%')::text
        from public.booking_notifications where booking_id = ${literal(lea.id)} and kind = 'cancelled' and recipient = 'visitor';`);
      const [state = "", provider = "", inSnapshot = ""] = field(read, "told").split("|");
      if (state === "queued") {
        expect(inSnapshot).toBe("true");
        return;
      }
      expect(state).toBe("sent");
      const mail = (await readCapturedMail()).find((entry) => provider !== "" && entry.file.includes(provider));
      expect(mail?.text).toContain("Ich bin leider krank.");
    }).toPass({ timeout: 15_000 });
  });

  test("Absagen: one POST to the owner route, pending on the button; a repeat is refused, a lost answer is settled by reading, and one cancellation e-mail is written @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    const lea = await book(request, baseURL, account, berlinAt(dayAhead(3), "10:00"), "Lea Brandt");
    await openReal(page, account);
    const sheet = await openBooking(page, "Lea Brandt");

    // The browser's cancellation is held, sent twice by the test (as a second tap or a retry would), and its answer then
    // lost: the server must cancel once, and the dashboard must find out by reading the booking.
    const sent: string[] = [];
    const repeats: number[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/bookings\/owner$/, async (route) => {
      const body = route.request().postDataJSON() as { action?: string } | null;
      if (body?.action !== "cancel") return route.continue();
      sent.push(body.action);
      await held;
      await route.fetch();
      repeats.push((await route.fetch()).status());
      await route.abort("connectionreset");
    });

    const cancel = actions(sheet).getByRole("button", { name: "Absagen", exact: true });
    await cancel.click();
    await page.getByRole("alertdialog", { name: "Buchung absagen?" }).getByRole("button", { name: "Absagen", exact: true }).click();
    // Pending: the button says so, and a second press does not even open the dialog.
    await expect(cancel).toHaveAttribute("aria-busy", "true");
    await cancel.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    release();

    const toast = toasts(page).filter({ hasText: "Abgesagt" });
    await expect(toast).toContainText("Lea Brandt wird per E-Mail informiert.");
    await expect(sheet.locator("[data-status=cancelled_owner]")).toBeVisible();
    await expect(sheet.getByText("Das hat nicht geklappt.")).toHaveCount(0);
    expect(sent).toEqual(["cancel"]);
    expect(repeats).toEqual([409]);
    expect(await row(lea.id)).toMatchObject({ status: "cancelled_owner", sequence: 1 });
    const cancellations = (await outboxOf(lea.id)).filter((entry) => entry.kind === "cancelled" && entry.recipient === "visitor");
    expect(cancellations).toHaveLength(1);
  });

  test("Annehmen and Ablehnen answer a request, with the toast naming the person @real", async ({ page, request, baseURL }) => {
    const account = await seed({ approval: "manual" });
    const jonas = await book(request, baseURL, account, berlinAt(dayAhead(2), "10:00"), "Jonas Meier");
    const ali = await book(request, baseURL, account, berlinAt(dayAhead(3), "15:00"), "Ali Rahman");
    await openReal(page, account);
    await page.getByRole("radio", { name: /^Anfragen/ }).click();
    await expect(page.getByRole("radio", { name: /^Anfragen/ })).toContainText("2");
    await expect(rows(page)).toHaveCount(2);
    let sheet = await openBooking(page, "Jonas Meier");
    await expect(sheet).toContainText("Antworte bis");
    await actions(sheet).getByRole("button", { name: "Annehmen", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Angenommen" })).toContainText("Jonas Meier wird per E-Mail informiert.");
    await expect(sheet.locator("[data-status=confirmed]")).toBeVisible();
    await closeSheet(sheet);

    sheet = await openBooking(page, "Ali Rahman");
    await actions(sheet).getByRole("button", { name: "Ablehnen", exact: true }).click();
    const dialog = page.getByRole("alertdialog", { name: "Anfrage ablehnen?" });
    await expect(dialog).toContainText("Ali Rahman wird per E-Mail informiert.");
    await dialog.getByRole("button", { name: "Ablehnen", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Abgelehnt" })).toContainText("Ali Rahman wird per E-Mail informiert.");
    await expect(sheet.locator("[data-status=declined]")).toBeVisible();
    await closeSheet(sheet);
    await expect(page.getByText("Keine offenen Anfragen")).toBeVisible();
    expect((await row(jonas.id)).status).toBe("confirmed");
    expect((await row(ali.id)).status).toBe("declined");
    expect((await outboxOf(jonas.id)).filter((entry) => entry.recipient === "visitor").map((entry) => entry.kind)).toContain("confirmation");
    expect((await outboxOf(ali.id)).filter((entry) => entry.recipient === "visitor").map((entry) => entry.kind)).toContain("declined");
  });

  test("EG7: a request that lapsed while its sheet was open answers „inzwischen abgelaufen“, in the sheet and to screen readers @real", async ({ page, request, baseURL }) => {
    const account = await seed({ approval: "manual" });
    const ali = await book(request, baseURL, account, berlinAt(dayAhead(2), "15:00"), "Ali Rahman");
    await openReal(page, account);
    const sheet = await openBooking(page, "Ali Rahman");
    await expect(sheet).toContainText("Antworte bis");
    // It lapses now, after the place read it.
    await sql(`update public.bookings set expires_at = now() - interval '1 second' where id = ${literal(ali.id)};`);
    await actions(sheet).getByRole("button", { name: "Annehmen", exact: true }).click();
    await expect(sheet.getByText("Diese Anfrage ist inzwischen abgelaufen.")).toBeVisible();
    await expect(page.locator("[data-bookings-live]")).toHaveText("Diese Anfrage ist inzwischen abgelaufen.");
    await expect(toasts(page).filter({ hasText: "Angenommen" })).toHaveCount(0);
    expect((await row(ali.id)).status).not.toBe("confirmed");
  });

  test("Nicht erschienen only once the booking has started @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    const mia = await book(request, baseURL, account, berlinAt(dayAhead(4), "09:00"), "Mia Schulz");
    // Mia's hour began half an hour ago.
    await sql(`update public.bookings set starts_at = now() - interval '30 minutes', ends_at = now() + interval '30 minutes' where id = ${literal(mia.id)};`);
    await book(request, baseURL, account, berlinAt(dayAhead(3), "11:00"), "Lea Brandt");
    await openReal(page, account);
    let sheet = await openBooking(page, "Lea Brandt");
    await expect(actions(sheet).getByRole("button", { name: "Absagen", exact: true })).toBeVisible();
    await expect(actions(sheet).getByRole("button", { name: "Nicht erschienen" })).toHaveCount(0);
    await closeSheet(sheet);
    sheet = await openBooking(page, "Mia Schulz");
    const noShow = actions(sheet).getByRole("button", { name: "Nicht erschienen" });
    await expect(noShow).toBeVisible();
    await noShow.click();
    const dialog = page.getByRole("alertdialog", { name: "Als nicht erschienen markieren?" });
    await expect(dialog).toContainText("Mia Schulz bekommt dazu keine Nachricht.");
    await dialog.getByRole("button", { name: "Nicht erschienen", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Als nicht erschienen markiert" })).toBeVisible();
    await expect(sheet.locator("[data-status=no_show]").first()).toBeVisible();
    expect((await row(mia.id)).status).toBe("no_show");
  });

  test("Buchung eintragen: the overlap and the buffers are hard, the hours warn with „Trotzdem eintragen“; over the day's e-mail cap the toast says so @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    await dayHours(account);
    // Fifteen minutes after each Beratung, copied into the booking when it is made.
    await sql(`update public.booking_services set buffer_after = 15 where profile_id = ${literal(account.id)};`);
    const day = dayAhead(3);
    await book(request, baseURL, account, berlinAt(day, "10:00"), "Lea Brandt");
    await openReal(page, account);
    let sheet = await openAdd(page);
    await fillAdd(sheet, { service: "Beratung", place: "Studio", day, time: "10:30", name: "Eva Klein" });
    await visibleButton(sheet, "Eintragen").click();
    const taken = sheet.getByText("Diese Zeit überschneidet sich mit einer Buchung oder deren Puffer.");
    await expect(taken).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Trotzdem eintragen" })).toHaveCount(0);
    // Inside her buffer: as hard.
    await sheet.getByLabel("Uhrzeit").fill("11:05");
    await expect(taken).toBeHidden();
    await visibleButton(sheet, "Eintragen").click();
    await expect(taken).toBeVisible();
    // In the evening: a warning only.
    await sheet.getByLabel("Uhrzeit").fill("20:00");
    await visibleButton(sheet, "Eintragen").click();
    await expect(sheet.getByText("Außerhalb deiner Zeiten")).toBeVisible();
    await expect(sheet.getByText("Du kannst die Buchung trotzdem eintragen.")).toBeVisible();
    await visibleButton(sheet, "Trotzdem eintragen").click();
    await expect(toasts(page).filter({ hasText: "Buchung eingetragen" })).toContainText("Ohne E-Mail · bitte Eva Klein selbst informieren");
    await expect(sheet).toBeHidden();
    const eva = await ownerBooking(account, "Eva Klein");
    expect(await row(eva.id)).toMatchObject({ status: "confirmed", startsAt: berlinAt(day, "20:00"), flagged: true });
    expect(eva.mailed).toBe(false);

    // With an address: told by e-mail while the day's five are not used up.
    sheet = await openAdd(page);
    await fillAdd(sheet, { service: "Beratung", place: "Studio", day: dayAhead(4), time: "10:00", name: "Paul Neumann", email: "paul.neumann@example.org" });
    await visibleButton(sheet, "Eintragen").click();
    await expect(toasts(page).filter({ hasText: "Paul Neumann" })).toContainText("Paul Neumann wird per E-Mail informiert.");
    expect((await ownerBooking(account, "Paul Neumann")).mailed).toBe(true);

    // Five owner e-mails today already: the cap of a new account (ADR 0110 §10).
    await sql(`insert into public.booking_limits (key, profile_id, scope, at) select ${literal(account.id)}, ${literal(account.id)}, 'owner_email', now() from generate_series(1, 5);`);
    sheet = await openAdd(page);
    await fillAdd(sheet, { service: "Beratung", place: "Studio", day: dayAhead(4), time: "12:00", name: "Rita Sommer", email: "rita.sommer@example.org" });
    await visibleButton(sheet, "Eintragen").click();
    await expect(toasts(page).filter({ hasText: "Rita Sommer" })).toContainText("Keine E-Mail: Das Tageslimit ist erreicht · bitte Rita Sommer selbst informieren");
    const rita = await ownerBooking(account, "Rita Sommer");
    expect(await row(rita.id)).toMatchObject({ status: "confirmed", email: "rita.sommer@example.org" });
    expect(rita.mailed).toBe(false);
  });

  test("§17: the contract taken back meanwhile is refused at the form, in words; what is typed stays on the way to Optionen, and both answers there let it save @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    await book(request, baseURL, account, berlinAt(dayAhead(4), "10:00"), "Lea Brandt");
    const own = async () => field(await sql(`select 'own', count(*) from public.bookings where profile_id = ${literal(account.id)} and source = 'owner';`), "own");
    await openReal(page, account);
    const sheet = await openAdd(page);
    await fillAdd(sheet, { service: "Beratung", place: "Studio", day: dayAhead(3), time: "12:00", name: "Karim Haddad" });
    // Another device or a new version: the page still thinks that all is given.
    await sql(`update public.booking_settings set dpa_version = null, dpa_accepted_at = null, health_answer = null where profile_id = ${literal(account.id)};`);
    const answer = page.waitForResponse((response) => response.url().endsWith("/api/bookings/owner"));
    await visibleButton(sheet, "Eintragen").click();
    const refused = await answer;
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ error: "agreement", reason: "dpa" });
    // Read again, the form names both and keeps what is typed.
    await expect(sheet.getByRole("alert")).toContainText("Akzeptiere zuerst in den Optionen die aktuelle Fassung des Vertrags zur Auftragsverarbeitung (AVV).");
    await expect(gaps(sheet)).toHaveAttribute("data-agreement", "dpa health");
    await expect(sheet.getByLabel("Name", { exact: true })).toHaveValue("Karim Haddad");
    expect(await own()).toBe("0");
    await sheet.getByRole("link", { name: "Zu den Optionen" }).click();
    await ready(page, "options");
    // The booking that is there stays open to her, moved and cancelled as before.
    await page.getByRole("tab", { name: "Übersicht" }).click();
    await ready(page, "overview");
    const lea = await openBooking(page, "Lea Brandt");
    for (const name of ["Verschieben", "Absagen"]) await expect(actions(lea).getByRole("button", { name })).toBeEnabled();
    await closeSheet(lea);

    await visibleButton(page.locator("#main"), "Buchung eintragen").click();
    await expect(gaps(sheet)).toBeVisible();
    await sheet.getByRole("link", { name: "Zu den Optionen" }).click();
    await ready(page, "options");
    await page.locator("[data-gate-reason=dpa]").getByRole("button", { name: "Akzeptieren", exact: true }).click();
    await expect(page.locator("[data-gate-reason=dpa]")).toHaveCount(0);
    await page.locator("[data-gate-reason=health]").getByRole("radio", { name: "Nein" }).click();
    await expect(page.locator("[data-gate-reason=health]")).toHaveCount(0);
    // What was accepted is kept, with the name and address of the legal notice.
    const kept = await sql(`select 'kept', count(*) from public.booking_dpa_acceptances where profile_id = ${literal(account.id)} and version = (select dpa_version from public.booking_settings where profile_id = ${literal(account.id)});`);
    expect(field(kept, "kept")).toBe("1");

    await page.getByRole("tab", { name: "Übersicht" }).click();
    await ready(page, "overview");
    // Everything is there again.
    const again = await openAdd(page);
    await expect(again.getByLabel("Name", { exact: true })).toHaveValue("Karim Haddad");
    await expect(again.getByLabel("Datum")).toHaveValue(dayAhead(3));
    await expect(again.getByLabel("Uhrzeit")).toHaveValue("12:00");
    await visibleButton(again, "Eintragen").click();
    await expect(again).toBeHidden();
    expect(await own()).toBe("1");
  });

  test("§17: a newer version of the contract that came meanwhile is said as that, and the state is read again @real", async ({ page }) => {
    const account = await seed();
    await sql(`update public.booking_settings set dpa_version = null, dpa_accepted_at = null where profile_id = ${literal(account.id)};`);
    await openReal(page, account, "/options");
    // The database's own answer to a version that is no longer the newest (the versions belong to every account of this machine).
    await page.route("**/rest/v1/rpc/booking_dpa_accept", (route) => route.fulfill({ status: 400, json: { code: "P0001", message: "linkyo:invalid", details: "version", hint: null } }), { times: 1 });
    const contract = page.locator("[data-gate-reason=dpa]");
    const again = page.waitForResponse((response) => response.url().endsWith("/rpc/my_bookings_state"));
    await contract.getByRole("button", { name: "Akzeptieren", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Inzwischen hat sich etwas geändert. Der neue Stand ist geladen" })).toBeVisible();
    await again;
    await contract.getByRole("button", { name: "Akzeptieren", exact: true }).click();
    await expect(contract).toHaveCount(0);
  });

  test("§17: the contract accepted before the legal notice is complete is kept with the name and address once it is @real", async ({ page }) => {
    const account = await seed();
    await sql(`
update public.sites set legal = '{"name":"","address":"","email":""}' where profile_id = ${literal(account.id)};
update public.booking_settings set dpa_version = null, dpa_accepted_at = null where profile_id = ${literal(account.id)};`);
    const kept = async () => (await sql(`select concat_ws('/', 'kept', coalesce(name, '-'), coalesce(address, '-')) from public.booking_dpa_acceptances where profile_id = ${literal(account.id)};`)).rows;
    await openReal(page, account, "/options");
    await page.locator("[data-gate-reason=dpa]").getByRole("button", { name: "Akzeptieren", exact: true }).click();
    await expect(page.locator("[data-gate-reason=dpa]")).toHaveCount(0);
    expect(await kept()).toEqual(["kept/-/-"]);
    const notice = page.locator("[data-gate-reason=legal]");
    await notice.getByLabel(/^Vollständiger Name/).fill("Karla Muster");
    await notice.getByLabel(/^Ladungsfähige Anschrift/).fill("Weg 1, 10115 Berlin");
    await notice.getByLabel(/^Kontakt-E-Mail/).fill("karla@example.com");
    await notice.getByRole("button", { name: "Im Impressum speichern" }).click();
    await expect(notice).toHaveCount(0);
    await expect.poll(kept).toEqual(["kept/Karla Muster/Weg 1, 10115 Berlin"]);
    // Changed later, under Einstellungen: what was accepted keeps the name and address it has.
    await legalScreen(page, { name: "Karla Neu", address: "Weg 2, 10115 Berlin" });
    await expect.poll(async () => field(await sql(`select 'name', legal ->> 'name' from public.sites where profile_id = ${literal(account.id)};`), "name")).toBe("Karla Neu");
    expect(await kept()).toEqual(["kept/Karla Muster/Weg 1, 10115 Berlin"]);
  });

  test("§17: a legal notice completed under Einstellungen, not at the bookings, completes the acceptance too @real", async ({ page }) => {
    const account = await seed();
    await sql(`
update public.sites set legal = '{"name":"","address":"","email":""}' where profile_id = ${literal(account.id)};
insert into public.booking_dpa_acceptances (profile_id, version, accepted_at)
  select profile_id, dpa_version, dpa_accepted_at from public.booking_settings where profile_id = ${literal(account.id)};`);
    await signIn(page, account.email, "/de/app/settings/legal");
    await legalScreen(page, { name: "Karla Muster", address: "Weg 1, 10115 Berlin" });
    await expect.poll(async () => (await sql(`select concat_ws('/', 'kept', coalesce(name, '-'), coalesce(address, '-')) from public.booking_dpa_acceptances where profile_id = ${literal(account.id)};`)).rows).toEqual(["kept/Karla Muster/Weg 1, 10115 Berlin"]);
  });

  test("Abwesenheit eintragen blocks the time: the move offers nothing that day @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    const day = dayAhead(3);
    await book(request, baseURL, account, berlinAt(day, "15:00"), "Ali Rahman");
    await openReal(page, account);
    await fromMore(page, "Abwesenheit eintragen");
    const sheet = page.getByRole("dialog", { name: "Abwesenheit eintragen" });
    await expect(sheet.locator("[data-time-off-form]")).toBeVisible();
    await sheet.getByLabel("Von", { exact: true }).fill(day);
    await sheet.getByLabel("Bis", { exact: true }).fill(day);
    await sheet.getByLabel(/^Bezeichnung/).fill("Zahnarzt");
    await visibleButton(sheet, "Eintragen").click();
    await expect(toasts(page).filter({ hasText: "Abwesenheit eingetragen" })).toBeVisible();
    await expect(sheet).toBeHidden();
    const saved = await sql(`select 'label', label from public.booking_time_off where profile_id = ${literal(account.id)};`);
    expect(field(saved, "label")).toBe("Zahnarzt");

    const detail = await openBooking(page, "Ali Rahman");
    await actions(detail).getByRole("button", { name: "Verschieben" }).click();
    const view = detail.locator("[data-move-view]");
    await expect(view.getByText("An diesem Tag ist keine Zeit frei.")).toBeVisible();
    await expect(chosenDay(view)).toHaveAccessibleName(/, geschlossen$/);
    await expect(view.locator('input[name="move-times"]')).toHaveCount(0);
  });

  test("Zeiten: a Bundesland in Germany; outside Germany no Bundesland, the note and its way to Abwesenheit @real", async ({ page }) => {
    const account = await seed();
    await openReal(page, account, "/hours");
    const region = page.getByRole("combobox", { name: "Bundesland" });
    await expect(region).toHaveValue("");
    await region.selectOption({ label: "Bayern" });
    await expect(toasts(page).filter({ hasText: "Bundesland gespeichert" })).toBeVisible();
    await expect(page.locator("[data-holidays]")).toBeVisible();
    let settings = await sql(`select 'region', coalesce(holiday_region, '') from public.booking_settings where profile_id = ${literal(account.id)};`);
    expect(field(settings, "region")).toBe("DE-BY");

    const zone = page.getByRole("combobox", { name: "Stadt oder Zeitzone" });
    await zone.fill("New York");
    await page.getByRole("option", { name: /New York/ }).first().click();
    await expect(toasts(page).filter({ hasText: "Zeitzone gespeichert" })).toBeVisible();
    const elsewhere = page.locator("[data-holidays-elsewhere]");
    await expect(elsewhere).toContainText("Feiertage für Vereinigte Staaten berechnen wir noch nicht · freie Tage unter Abwesenheit eintragen");
    await expect(page.getByRole("combobox", { name: "Bundesland" })).toHaveCount(0);
    await expect(page.locator("[data-holidays]")).toHaveCount(0);
    settings = await sql(`
select 'zone', time_zone from public.booking_settings where profile_id = ${literal(account.id)};
select 'region', coalesce(holiday_region, '') from public.booking_settings where profile_id = ${literal(account.id)};
`);
    expect(field(settings, "zone")).toBe("America/New_York");
    expect(field(settings, "region")).toBe("");
    await elsewhere.getByRole("button", { name: "Abwesenheit eintragen" }).click();
    await expect(page.getByRole("dialog", { name: "Abwesenheit eintragen" })).toBeVisible();
  });

  test("CSV: 28 named columns, one row per booking, and a name starting with = written as text @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    const day = dayAhead(3);
    const lea = await book(request, baseURL, account, berlinAt(day, "10:00"), "Lea Brandt");
    await openReal(page, account);
    const formula = '=HYPERLINK("https://example.com/x","Klick")';
    const sheet = await openAdd(page);
    await fillAdd(sheet, { service: "Beratung", place: "Studio", day, time: "12:00", name: formula });
    await visibleButton(sheet, "Eintragen").click();
    await expect(sheet).toBeHidden();

    const download = page.waitForEvent("download");
    await fromMore(page, "Als CSV exportieren");
    const file = await download;
    expect(file.suggestedFilename()).toBe(`buchungen-${dayAhead(0)}.csv`);
    const text = await readFile(await file.path(), "utf8");
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).split("\r\n");
    expect(csvCells(lines[0] ?? "")).toEqual([...CSV_COLUMNS]);
    expect(lines).toHaveLength(1 + 2);
    for (const line of lines) expect(csvCells(line), line).toHaveLength(CSV_COLUMNS.length);
    expect(text).toContain(`"'=HYPERLINK(""https://example.com/x"",""Klick"")"`);
    const cells = lines.map(csvCells).find((entry) => entry[0] === lea.reference);
    expect(cells?.slice(1, 9)).toEqual(["Bestätigt", "Buchungsseite", `${day} 10:00`, `${day} 11:00`, ZONE, "60", "Beratung", "Studio"]);
    expect(cells?.[13]).toBe("Lea Brandt");
    // From my_booking_export (20270101100000_booking_ready.sql): how she booked, what happened, and her e-mails.
    expect(cells?.slice(22, 24)).toEqual(["Deutsch", ZONE]);
    expect(cells?.[24]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} · Gebucht · von der buchenden Person$/);
    expect(cells?.[25]).toContain(" · Bestätigung · ");
    const own = lines.map(csvCells).find((entry) => entry[13]?.includes("HYPERLINK"));
    expect(own?.[24]).toMatch(/ · Gebucht · von dir$/);
    expect(own?.[25]).toBe("");
    await expect(toasts(page).filter({ hasText: "2 Buchungen exportiert" })).toBeVisible();
  });

  test("ADR 0143: a withdrawal stands in Übersicht until it is marked as done; the booking, the CSV and Meine Daten say what was agreed and when it was withdrawn @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    await sql(`
update public.sites set legal = legal || '{"phone": "089 1234567"}' where profile_id = ${literal(account.id)};
update public.booking_settings set payment_note = 'Bar vor Ort.' where profile_id = ${literal(account.id)};
update public.booking_service_options set price_mode = 'fixed', price_cents = 6000 where profile_id = ${literal(account.id)};`);
    const offer = await sql(`select 'agreed', public.booking_offer(${literal(account.username)}) #>> '{offer,services,0,options,0,agreed}';`);
    const day = dayAhead(3);
    const lea = await book(request, baseURL, account, berlinAt(day, "10:00"), "Lea Brandt", { agreed: field(offer, "agreed"), early: true });
    const jonas = await book(request, baseURL, account, berlinAt(dayAhead(4), "10:00"), "Jonas Roth", { agreed: field(offer, "agreed"), early: true });
    const email = (await row(lea.id)).email;
    /** A declaration as the server hands it over (the form itself is e2e/booking-withdraw-app.spec.ts's). */
    const declare = (contract: string, from: string) =>
      sql(`select public.booking_withdraw(${literal(JSON.stringify({ key: randomUUID(), hash: createHash("sha256").update(contract).digest("hex"), name: "Lea Brandt", contract, handle: account.username, email: from, locale: "de", email_key: createHash("sha256").update(from).digest("hex") }))}::jsonb);`);
    await declare(`Beratung, ${lea.reference}`, email);
    await declare("Der Termin nächste Woche", "lea.anders@example.org");
    expect((await row(lea.id)).status).toBe("cancelled_visitor");
    expect((await row(jonas.id)).status).toBe("confirmed");

    await openReal(page, account);
    const card = page.locator("[data-withdrawals]");
    const sure = card.locator("[data-withdrawal=cancelled]");
    const unsure = card.locator("[data-withdrawal=unmatched]");
    await expect(sure).toContainText(lea.reference);
    await expect(sure).toContainText("Termin abgesagt, Zeit wieder frei.");
    await expect(unsure).toContainText("Der Termin nächste Woche");
    await expect(unsure.getByRole("button", { name: "Buchung öffnen" })).toHaveCount(0);
    await sure.getByRole("button", { name: "Buchung öffnen" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.locator("[data-withdrawn]")).toBeVisible();
    await expect(sheet.locator("[data-withdrawn-at]")).toBeVisible();
    await expect(sheet.locator("[data-withdraw-until]")).toBeVisible();
    await expect(sheet.locator("[data-history]")).toContainText("Widerruf eingegangen");
    await closeSheet(sheet);

    // Done is kept by the database: it is still done after a reload, and the card goes with the last open one.
    await sure.getByRole("button", { name: "Als erledigt markieren" }).click();
    await expect(toasts(page).filter({ hasText: "Widerruf als erledigt markiert" })).toBeVisible();
    await page.reload();
    await ready(page, "overview");
    await expect(card.locator("[data-withdrawal]:not([data-withdrawals-done] *)")).toHaveCount(1);
    await expect(card.locator("[data-withdrawals-done] [data-withdrawal=cancelled]")).toHaveCount(1);
    await unsure.getByRole("button", { name: "Als erledigt markieren" }).click();
    await expect(card).toHaveCount(0);
    const done = await sql(`select 'done', count(*) from public.booking_withdrawals where profile_id = ${literal(account.id)} and done_at is not null;`);
    expect(field(done, "done")).toBe("2");

    const download = page.waitForEvent("download");
    await fromMore(page, "Als CSV exportieren");
    const text = await readFile(await (await download).path(), "utf8");
    const cellsOf = (made: Made) => text.slice(1).split("\r\n").map(csvCells).find((entry) => entry[0] === made.reference) ?? [];
    expect(cellsOf(lea)[26]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(cellsOf(lea)[27]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(cellsOf(jonas).slice(26)).toEqual([cellsOf(lea)[26], ""]);

    await page.goto("/de/app/settings");
    const { bookings } = JSON.parse(await exportedData(page)) as { bookings: { bookingAgreements: Record<string, unknown>[]; bookingWithdrawals: { contract: string }[] } };
    expect(bookings.bookingAgreements).toHaveLength(2);
    expect(bookings.bookingAgreements.find((entry) => entry.reference === lea.reference)).toMatchObject({ priceCents: 6000, withdrawal: "standard" });
    expect(bookings.bookingWithdrawals.map((entry) => entry.contract).sort()).toEqual([`Beratung, ${lea.reference}`, "Der Termin nächste Woche"]);
    await sql(`delete from public.booking_withdrawals where profile_id = ${literal(account.id)}; delete from public.booking_agreements where profile_id = ${literal(account.id)};`);
  });

  test("Meine Daten exportieren carries the account's own bookings with all that is kept of them, and of a calendar no address (§17) @real", async ({ page, request, baseURL }) => {
    const [account, other] = [await seed(), await seed({ title: "Fremde Leistung" })];
    const day = dayAhead(3);
    const lea = await book(request, baseURL, account, berlinAt(day, "10:00"), "Lea Brandt");
    await book(request, baseURL, other, berlinAt(day, "10:00"), "Fremder Besuch");
    const address = `https://calendar.example.org/private-${account.username}/basic.ics`;
    for (const { id } of [account, other]) {
      await sql(`
begin;
insert into public.booking_dpa_acceptances (profile_id, version, accepted_at, name, address)
  select b.profile_id, b.dpa_version, b.dpa_accepted_at, s.legal ->> 'name', s.legal ->> 'address'
  from public.booking_settings b join public.sites s using (profile_id) where b.profile_id = ${literal(id)};
insert into public.booking_time_off (profile_id, days, label) values (${literal(id)}, daterange(current_date + 40, current_date + 41), ${literal(id === account.id ? "Urlaub" : "Fremder Urlaub")});
insert into public.connections (profile_id, provider, vault_secret_id, label, host, url_hash, state, last_read_at, last_ok_at, events)
  values (${literal(id)}, 'ics', vault.create_secret(${literal(address)}, 'calendar:e2e-' || ${literal(id)}), 'Privat', 'calendar.example.org', encode(extensions.digest(${literal(id)}, 'sha256'), 'hex'), 'ok', now(), now(), 1);
insert into public.booking_busy (profile_id, connection_id, span) select profile_id, id, tstzrange(now() + interval '90 days', now() + interval '90 days 1 hour') from public.connections where profile_id = ${literal(id)};
commit;`);
    }
    await signIn(page, account.email, "/de/app/settings");
    const text = await exportedData(page);
    const data = JSON.parse(text) as {
      site: unknown;
      bookings: {
        settings: Record<string, unknown>;
        acceptances: Record<string, unknown>[];
        services: { title: string }[];
        hours: unknown[];
        timeOff: { label: string }[];
        calendars: Record<string, unknown>[];
        busyTimes: unknown[];
        bookings: { reference: string; visitorEmail: string; events: { action: string }[]; mails: Record<string, unknown>[] }[];
      };
    };
    expect(data.site).toBeTruthy();
    const { bookings } = data;
    expect(bookings.settings).toMatchObject({ enabled: true, timeZone: ZONE, healthAnswer: "no" });
    expect(bookings.acceptances).toMatchObject([{ name: "Mara Seebach", address: "Musterstraße 1, 10115 Berlin" }]);
    expect(bookings.services.map((service) => service.title)).toEqual(["Beratung"]);
    expect(bookings.hours).toHaveLength(7);
    expect(bookings.timeOff.map((entry) => entry.label)).toEqual(["Urlaub"]);
    expect(bookings.bookings.map((booking) => booking.reference)).toEqual([lea.reference]);
    expect(bookings.bookings[0]?.events.map((event) => event.action)).toEqual(["created"]);
    expect(Object.keys(bookings.bookings[0]?.mails[0] ?? {})).toEqual(expect.arrayContaining(["kind", "state", "attempts", "lastError", "permanent", "nth", "finishedAt"]));
    expect(bookings.calendars).toMatchObject([{ label: "Privat" }]);
    expect(Object.keys(bookings.calendars[0] ?? {})).toEqual(["label", "createdAt", "lastReadAt", "lastOkAt"]);
    expect(bookings.busyTimes).toHaveLength(1);
    expect(text).not.toMatch(/calendar\.example|private-|vault|Fremde/);
    expect(text).not.toContain(other.id);

    // What cannot be read makes no file, whichever part it is: it says so.
    let broken = "";
    await page.route(/\/rest\/v1\//, (route) =>
      new URL(route.request().url()).pathname === `/rest/v1/${broken}` ? route.fulfill({ status: 500, contentType: "application/json", body: '{"code":"XX000","message":"boom"}' }) : route.continue(),
    );
    let files = 0;
    page.on("download", () => (files += 1));
    for (const part of ["rpc/my_booking_export", "invoices"]) {
      broken = "";
      await page.goto("/de/app/settings");
      broken = part;
      await page.getByRole("button", { name: "Meine Daten exportieren", exact: true }).click();
      await expect(toasts(page).filter({ hasText: "Das hat nicht geklappt. Versuch es gleich noch einmal." }), part).toBeVisible();
      expect(files, part).toBe(0);
    }
  });

  test("search travels in the request body only; Gehe zu Datum starts the list at that day, or ends it there for a past day @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    await book(request, baseURL, account, berlinAt(dayAhead(3), "10:00"), "Sara Haddad");
    const tom = await book(request, baseURL, account, berlinAt(dayAhead(9), "11:00"), "Tom Becker");
    const nora = await book(request, baseURL, account, berlinAt(dayAhead(5), "16:00"), "Nora Weiss");
    await intoThePast(nora, 50);
    const urls: string[] = [];
    const bodies: string[] = [];
    page.on("request", (sent) => {
      urls.push(sent.url());
      if (sent.url().includes("/rest/v1/rpc/my_bookings")) bodies.push(sent.postData() ?? "");
    });
    await openReal(page, account);
    const search = page.getByRole("searchbox", { name: "Buchungen durchsuchen" });
    await search.fill("haddad");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Sara Haddad");
    expect(bodies.some((body) => (JSON.parse(body) as { search?: unknown }).search === "haddad")).toBe(true);
    expect(urls.filter((url) => url.toLowerCase().includes("haddad"))).toEqual([]);
    await search.fill(tom.reference.toLowerCase());
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Tom Becker");
    await search.fill("Niemand");
    await expect(page.getByText("Nichts gefunden für „Niemand“")).toBeVisible();
    await search.fill("");
    await expect(rows(page)).toHaveCount(2);

    await pickDay(page, dayAhead(9));
    await expect(page.locator(`[data-go-to="${dayAhead(9)}"]`)).toHaveText(/^Ab /);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Tom Becker");
    // A past day: the past bookings, up to that day.
    const noraDay = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date(Date.now() - 50 * 3_600_000));
    await pickDay(page, noraDay);
    await expect(page.getByRole("radio", { name: "Vergangen" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator(`[data-go-to="${noraDay}"]`)).toHaveText(/^Bis /);
    await expect(rows(page).first()).toContainText("Nora Weiss");
    await page.getByRole("button", { name: "Datum entfernen" }).click();
    await expect(page.locator("[data-go-to]")).toHaveCount(0);
  });

  test("a booking made elsewhere appears on focus, marked Neu, and is announced @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    await book(request, baseURL, account, berlinAt(dayAhead(3), "10:00"), "Lea Brandt");
    await openReal(page, account);
    await expect(page.locator("[data-bookings-live]")).toHaveText("");
    await book(request, baseURL, account, berlinAt(dayAhead(2), "17:00"), "Nina Berg");
    await expect(rows(page).filter({ hasText: "Nina Berg" })).toHaveCount(0);
    await focusAgain(page);
    const fresh = rows(page).filter({ hasText: "Nina Berg" });
    await expect(fresh).toBeVisible();
    await expect(fresh).toContainText("Neu");
    await expect(page.locator("[data-bookings-live]")).toHaveText("Eine neue Buchung ist eingegangen.");
  });

  test("EG1: the detail shows Gebucht von (a tap copies) and the status history; an e-mail reads Wartet until the sender takes it, then Unterwegs @real", async ({ page, context, request, baseURL }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const account = await seed({ approval: "manual" });
    await sql(`update public.booking_settings set phone_field = 'optional', note_field = true where profile_id = ${literal(account.id)};`);
    const email = `jonas-${String(Date.now())}@example.org`;
    const jonas = await book(request, baseURL, account, berlinAt(dayAhead(2), "10:00"), "Jonas Meier", { email, phone: "+49 170 5550101", note: "Bitte klingeln bei Meier." });
    // The route sends his first e-mail right after its answer (plan B5; the capture transport here takes it).
    await expect.poll(async () => (await outboxOf(jonas.id)).find((entry) => entry.kind === "request_received")?.state).toBe("sent");
    await openReal(page, account);
    let sheet = await openBooking(page, "Jonas Meier");
    const person = sheet.getByRole("region", { name: "Gebucht von" });
    for (const value of ["Jonas Meier", email, "+49 170 5550101", "Bitte klingeln bei Meier."]) await expect(person).toContainText(value);
    await person.getByRole("button", { name: `E-Mail kopieren: ${email}` }).click();
    await expect(toasts(page).filter({ hasText: "E-Mail kopiert" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(email);
    const history = sheet.locator("[data-history] li");
    await expect(history).toHaveCount(1);
    await expect(history.first()).toContainText("Gebucht · Jonas Meier");
    const toJonas = sheet.locator("[data-mails] li").filter({ hasText: "an Jonas Meier" });
    await expect(toJonas).toHaveCount(1);
    await expect(toJonas.first()).toContainText("Anfrage erhalten");
    // Polling asks about a sent e-mail only after a minute (B5 review): a job run meanwhile leaves it "Unterwegs". A slow
    // run past that minute may already read the capture lister's "Zugestellt".
    await expect(toJonas.first().locator("[data-mail-state]")).toHaveText(/^(Unterwegs|Zugestellt)$/);
    await actions(sheet).getByRole("button", { name: "Annehmen", exact: true }).click();
    await expect(history).toHaveCount(2);
    await expect(history.nth(1)).toContainText("Angenommen · von dir");
    // The confirmation now: waiting while the route's sender still has it, on its way once the transport took it.
    await expect(toJonas.filter({ hasText: "Bestätigung" })).toHaveCount(1);
    await expect(toJonas.filter({ hasText: "Bestätigung" }).locator("[data-mail-state]")).toHaveText(/^(Wartet|Unterwegs|Zugestellt)$/);
    await closeSheet(sheet);

    // One the owner entered says so, and that no e-mail goes out without an address.
    const add = await openAdd(page);
    await fillAdd(add, { service: "Beratung", place: "Studio", day: dayAhead(4), time: "11:00", name: "Tom Becker" });
    await visibleButton(add, "Eintragen").click();
    await expect(add).toBeHidden();
    sheet = await openBooking(page, "Tom Becker");
    await expect(sheet).toContainText("Von dir eingetragen");
    await expect(sheet.locator("[data-history] li").first()).toContainText("Gebucht · von dir");
    await expect(sheet).toContainText("Ohne E-Mail-Adresse gehen keine E-Mails raus.");
  });

  test("MAIL-1: each e-mail's state from my_booking_notifications in plain words; an unclear one asks to check and is never offered again @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    const lea = await book(request, baseURL, account, berlinAt(dayAhead(3), "10:00"), "Lea Brandt");
    // The states the sender writes (plan B5), set in SQL so each word is there whatever the capture transport did
    // meanwhile: a claim-less row is one booking_notification_done no longer touches.
    const settled = `claim = null, claimed_until = null, snapshot = '{}'::jsonb, finished_at = now()`;
    const extra = (kind: string, recipient: string, state: string, delivery: string | null, minutes: number) => `
insert into public.booking_notifications (booking_id, profile_id, kind, recipient, sequence, due_at, expires_at, state, delivery, finished_at, created_at)
  select id, profile_id, ${literal(kind)}, ${literal(recipient)}, 0, now(), ${state === "expired" ? "now() - interval '1 minute'" : "starts_at"}, ${literal(state)}, ${delivery === null ? "null" : literal(delivery)}, now(), now() + make_interval(mins => ${String(minutes)})
  from public.bookings where id = ${literal(lea.id)};`;
    await sql(`
update public.booking_notifications set state = 'unknown', last_error = 'unsettled', ${settled} where booking_id = ${literal(lea.id)} and kind = 'confirmation' and recipient = 'visitor';
${extra("updated", "visitor", "sent", "accepted", 1)}
${extra("cancelled", "visitor", "expired", null, 2)}
${extra("declined", "visitor", "failed", null, 3)}
${extra("owner_changed", "owner", "unknown", null, 4)}
`);
    await openReal(page, account);
    const sheet = await openBooking(page, "Lea Brandt");
    const mails = sheet.locator("[data-mails] li");
    const state = (kind: string) => mails.filter({ hasText: kind }).locator("[data-mail-state]");
    await expect(state("Bestätigung")).toHaveText("Unklar");
    await expect(state("Änderung")).toHaveText("Unterwegs");
    await expect(state("Absage")).toHaveText("Nicht gesendet (zu spät)");
    await expect(state("Ablehnung")).toHaveText("Fehlgeschlagen");
    await expect(state("Buchung geändert")).toHaveText("Unklar");
    const unclear = mails.filter({ hasText: "Bestätigung" });
    await expect(unclear.locator("[data-mail-hint]")).toHaveText("Ob diese E-Mail rausging, lässt sich nicht sicher sagen. Sie wird nicht noch einmal gesendet. Frag am besten bei Lea Brandt nach.");
    await expect(unclear.getByRole("button")).toHaveCount(0);
    await expect(mails.filter({ hasText: "Buchung geändert" }).locator("[data-mail-hint]")).toHaveText(/Schau am besten in dein Postfach\.$/);
    // Only the failed one offers to go again (through the owner route); the unclear one stays as it is.
    await expect(sheet.getByRole("button", { name: "Erneut senden" })).toHaveCount(1);
    await mails.filter({ hasText: "Ablehnung" }).getByRole("button", { name: "Erneut senden" }).click();
    await expect(toasts(page).filter({ hasText: "Erneut senden angefordert" })).toBeVisible();
    await expect.poll(async () => (await outboxOf(lea.id)).filter((entry) => entry.kind === "confirmation").map((entry) => entry.state)).toEqual(["unknown"]);
  });

  test("EG18a: Angaben löschen (booking_owner_forget) clears one booking or all of the person's past ones, never one still to come @real", async ({ page, request, baseURL }) => {
    const account = await seed();
    const email = `nora-${String(Date.now())}@example.org`;
    // Two of Nora's in the past, one still to come (at most three upcoming per address: each goes into the past first).
    const first = await book(request, baseURL, account, berlinAt(dayAhead(5), "16:00"), "Nora Weiss", { email });
    await intoThePast(first, 75);
    const second = await book(request, baseURL, account, berlinAt(dayAhead(6), "16:00"), "Nora Weiss", { email });
    await intoThePast(second, 50);
    const coming = await book(request, baseURL, account, berlinAt(dayAhead(7), "16:00"), "Nora Weiss", { email });
    // Each minute's tick turns a confirmed booking past its end into a completed one (ADR 0110 §12): run it now, as it
    // would run within the minute, so the outcome does not hang on whether a minute turns during the test.
    await sql("select public.bookings_tick();");
    await openReal(page, account);
    let sheet = await openBooking(page, "Nora Weiss");
    await expect(actions(sheet).getByRole("button", { name: "Angaben löschen" })).toHaveCount(0);
    await closeSheet(sheet);

    await page.getByRole("radio", { name: "Vergangen" }).click();
    sheet = await openBooking(page, "Nora Weiss");
    await actions(sheet).getByRole("button", { name: "Angaben löschen" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Angaben löschen?" });
    await expect(dialog).toContainText("Name, E-Mail, Telefon, Adresse und Notiz von Nora Weiss werden gelöscht.");
    await dialog.getByRole("switch", { name: /^Auch bei allen anderen Buchungen von Nora Weiss/ }).click();
    await dialog.getByRole("button", { name: "Löschen", exact: true }).click();
    // Both of her past bookings.
    await expect(toasts(page).filter({ hasText: "Angaben aus 2 Buchungen gelöscht" })).toBeVisible();
    await expect(sheet.getByRole("region", { name: "Gebucht von" })).toContainText("Die Angaben zur Person sind gelöscht.");
    await expect(sheet.locator("[data-history] li").last()).toContainText("Angaben gelöscht · von dir");
    await expect(actions(sheet).getByRole("button", { name: "Angaben löschen" })).toHaveCount(0);
    await expect(sheet.locator("[data-mails]")).toHaveCount(0);
    // The personal fields and the proofs of the e-mails go, the booking stays as it stood.
    for (const past of [first, second]) {
      expect(await row(past.id)).toMatchObject({ name: "", email: "", status: "completed" });
      expect(await outboxOf(past.id)).toEqual([]);
    }
    expect(await row(coming.id)).toMatchObject({ name: "Nora Weiss", email });
  });
});

/**
 * Honest reminders (ADR 0110 §12; plan B5 item 6): the dashboard speaks of reminders only while
 * `siteState().bookingReminders` is on, which needs the server's LINKYO_BOOKING_REMINDERS=on and the bookings job's
 * heartbeat within 15 minutes. The run's own environment is the server's: the default run has the switch off; a run with
 * LINKYO_BOOKING_REMINDERS=on proves the setting (`--grep "reminders on"`, alone, since the server keeps its answer a
 * minute and the heartbeat written here would turn reminders on for the tests after it).
 */
const remindersSwitch = process.env.LINKYO_BOOKING_REMINDERS?.trim() === "on";

/** The account's reminder lead times as stored. */
async function reminderMinutes(account: BookingAccount): Promise<string> {
  return field(await sql(`select 'minutes', reminder_minutes::text from public.booking_settings where profile_id = ${literal(account.id)};`), "minutes");
}

test.describe("Buchungen: honest reminders @real", () => {
  test("reminders off: with the switch off (even with a fresh heartbeat) Optionen offers no reminder and the detail lists no reminder e-mail @real", async ({ page, request, baseURL }) => {
    test.skip(remindersSwitch, "This run has LINKYO_BOOKING_REMINDERS=on.");
    const restore = await setHeartbeat("bookings", { ok: 0, run: 0 });
    try {
      const account = await seed();
      const lea = await book(request, baseURL, account, berlinAt(dayAhead(3), "10:00"), "Lea Brandt");
      // The database keeps the default reminder of a confirmed booking (booking_create); the job supersedes it while off.
      expect((await outboxOf(lea.id)).some((entry) => entry.kind === "reminder")).toBe(true);
      await openReal(page, account);
      const sheet = await openBooking(page, "Lea Brandt");
      await expect(sheet.locator("[data-mails]")).toContainText("Bestätigung");
      await expect(sheet).not.toContainText(/Erinnerung/);
      await closeSheet(sheet);
      await page.goto("/de/app/bookings/options");
      await ready(page, "options");
      await expect(page.locator("[data-reminders]")).toHaveCount(0);
      await expect(page.locator("[data-bookings-options]")).not.toContainText(/Erinnerung/);
    } finally {
      await restore();
    }
  });

  test("reminders on: Optionen sets the first and a second reminder, saved as reminder_minutes; a new booking gets them and the detail lists them @real", async ({ page, request, baseURL }) => {
    test.skip(!remindersSwitch, "Needs a run with LINKYO_BOOKING_REMINDERS=on (the server's switch).");
    test.setTimeout(180_000);
    const restore = await setHeartbeat("bookings", { ok: 0, run: 0 });
    try {
      const account = await seed();
      // A new account has no booking yet, so its overview draws no agenda to wait for: start on Optionen.
      await signIn(page, account.email, "/de/app/bookings/options");
      await page.waitForURL("**/de/app/bookings/options");
      await ready(page, "options");
      // The server asks the heartbeat at most once a minute: a page drawn before it was fresh says "off" until then.
      await expect(async () => {
        await page.reload();
        await ready(page, "options");
        await expect(page.locator("[data-reminders]")).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 90_000, intervals: [5000] });
      const group = page.locator("[data-reminders]");
      await expect(group.getByRole("heading", { name: "Erinnerungen" })).toBeVisible();
      const first = group.getByLabel("Erinnerung per E-Mail", { exact: true });
      const second = group.getByLabel("Zweite Erinnerung", { exact: true });
      // The default: one reminder a day before.
      await expect(first).toHaveValue("1440");
      await first.selectOption("120");
      await expect(toasts(page).filter({ hasText: "Gespeichert" }).first()).toBeVisible();
      await expect.poll(() => reminderMinutes(account)).toBe("{120}");
      await second.selectOption("30");
      await expect.poll(() => reminderMinutes(account)).toBe("{120,30}");
      await expect(second.locator("option[value='120']")).toHaveCount(0);
      await first.selectOption("none");
      await expect.poll(() => reminderMinutes(account)).toBe("{}");
      await expect(group.getByLabel("Zweite Erinnerung", { exact: true })).toHaveCount(0);
      await first.selectOption("1440");
      await expect.poll(() => reminderMinutes(account)).toBe("{1440}");

      const lea = await book(request, baseURL, account, berlinAt(dayAhead(3), "10:00"), "Lea Brandt");
      expect((await outboxOf(lea.id)).filter((entry) => entry.kind === "reminder")).toHaveLength(1);
      await page.goto("/de/app/bookings");
      await ready(page, "overview");
      const sheet = await openBooking(page, "Lea Brandt");
      await expect(sheet.locator("[data-mails] li").filter({ hasText: "Erinnerung · an Lea Brandt" })).toHaveCount(1);
    } finally {
      await restore();
    }
  });
});

/** Gehe zu Datum: the month sheet, turned to the day's month, then the day. */
async function pickDay(page: Page, day: string): Promise<void> {
  await page.getByRole("button", { name: "Gehe zu Datum" }).click();
  const sheet = page.getByRole("dialog", { name: "Gehe zu Datum" });
  const target = sheet.locator(`[data-day="${day}"]`);
  const today = dayAhead(0);
  for (let turn = 0; turn < 2 && !(await target.isVisible()); turn++) {
    await sheet.getByRole("link", { name: day < today ? "Vorheriger Monat" : "Nächster Monat" }).or(sheet.getByRole("button", { name: day < today ? "Vorheriger Monat" : "Nächster Monat" })).first().click();
  }
  await target.click();
  await expect(sheet).toBeHidden();
}
