import { parseCalendar, type IcsComponent } from "../src/lib/ics";

import {
  bookingByReference,
  bookingSecretKnown,
  bookingsOn,
  nextAddress,
  removeBookingAccount,
  seedBookingAccount,
  type BookingAccount,
  type SeedOptions,
} from "./bookings";
import {
  addCalendar,
  ageCalendar,
  allDayEvent,
  answered,
  berlinEvent,
  book,
  busyRows,
  calendarMode,
  calendarReads,
  calendarsMocked,
  connection,
  dayAhead,
  mockCalendar,
  offeredTimes,
  ownerClient,
  runCalendarJob,
  saveSettings,
  serveCalendar,
  sql,
} from "./calendars";
import { field, literal } from "./db";
import { expect, readCapturedMail, realEnabled, test } from "./real";

/**
 * Calendars without credentials end to end (ADR 0110 §13; plan phase B7): the creator's bookings as a feed, and busy
 * times read from their own calendars by the job and after a visitor's slot read. The calendars are the local stand-in's
 * (e2e/mocks/calendar.handler.mjs, E2E_MOCKS=1), read through the server's test port (BOOKING_CALENDAR_TEST_PORT); the
 * mails are the capture transport's.
 *
 * Each test seeds an account of its own (open around the clock in Berlin, no notice, one option of 60 minutes) and
 * calendars of its own, and deletes them. The tests run one after another: a run of the job reads every calendar that is
 * due, so a second worker's run would read this one's calendar between two steps.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");
test.skip(!calendarsMocked, "Needs E2E_MOCKS=1 and BOOKING_CALENDAR_TEST_PORT on the stand-in's port.");
test.describe.configure({ mode: "default" });

const MAINTENANCE = process.env.MAINTENANCE_SECRET ?? "local-maint";

const accounts: BookingAccount[] = [];
test.afterEach(async () => {
  for (const account of accounts.splice(0)) await removeBookingAccount(account);
});

async function seed(options: SeedOptions = {}): Promise<BookingAccount> {
  const account = await seedBookingAccount({ prefix: "cal", ...options });
  accounts.push(account);
  return account;
}

test.describe("calendars without credentials @real", () => {
  test("a busy event blocks a time; buffers and travel apply @real", async ({ request, baseURL }) => {
    const account = await seed();
    const user = literal(account.id);
    const [day, next, whole] = [dayAhead(5), dayAhead(6), dayAhead(8)];
    // The account's own booking, copied into its calendar by a feed subscription and moved there by hand.
    const own = await book(request, baseURL, account, day, "20:00");
    expect(own.response.status(), await own.response.text()).toBe(201);
    const { reference } = ((await own.response.json()) as { booking: { reference: string } }).booking;
    const { id: ownId } = await bookingByReference(reference);
    // 60 minutes with 15 minutes after them, at the visitor's place 30 minutes away.
    await sql(`
update public.booking_settings set slot_step_minutes = 15 where profile_id = ${user};
update public.booking_services set buffer_after = 15 where profile_id = ${user};
update public.booking_places set kind = 'visit', detail = 'Berlin', travel_before = 30, approval = 'auto' where profile_id = ${user};
`);
    const before = await offeredTimes(request, account, day);
    expect(before[0]?.times).toEqual(
      expect.arrayContaining(["08:45", "09:00", "09:45", "10:00", "11:00", "11:30"]),
    );

    const calendar = mockCalendar();
    await serveCalendar(
      calendar,
      // Every instance of a series counts.
      berlinEvent(day, "10:00", "11:00", "RRULE:FREQ=DAILY;COUNT=2", "SUMMARY:Zahnarzt"),
      berlinEvent(day, "14:00", "15:00", "TRANSP:TRANSPARENT"),
      berlinEvent(day, "16:00", "17:00", `UID:${ownId.toUpperCase()}`),
      allDayEvent(whole),
    );
    const owner = await ownerClient(account);
    const id = await addCalendar(owner, calendar);
    await runCalendarJob(request, id);
    expect(await connection(id)).toMatchObject({ state: "ok", last_error: null, events: 3 });

    const days = await offeredTimes(request, account, day, 4);
    for (const busy of [days[0], days[1]]) {
      // Until 09:45 with the buffer to 10:00, or from 11:30 after half an hour's way: touching the event is free.
      expect(busy?.times).toEqual(expect.arrayContaining(["08:45", "11:30"]));
      for (const taken of ["09:00", "09:45", "10:00", "10:45", "11:00", "11:15"])
        expect(busy?.times).not.toContain(taken);
    }
    expect([days[0]?.day, days[1]?.day]).toEqual([day, next]);
    // Free events and the account's own booking block nothing.
    expect(days[0]?.times).toEqual(expect.arrayContaining(["14:00", "16:00"]));
    // A whole day away closes that day, until the owner counts such events no longer.
    expect(days[3]).toMatchObject({ day: whole, state: "full", times: [] });
    await saveSettings(owner, account, { busy_all_day: false });
    expect((await offeredTimes(request, account, whole))[0]?.times).toContain("10:00");

    // A visitor who asks for a busy time is refused, as for a taken one.
    const late = await book(request, baseURL, account, next, "10:00", {
      address: "Musterstraße 1, 10115 Berlin",
    });
    expect(late.response.status()).toBe(409);
    expect(await late.response.json()).toMatchObject({ ok: false, error: "busy" });
  });

  test("a slot request never fetches; an old copy is refreshed after the answer @real", async ({
    request,
  }) => {
    const account = await seed();
    const day = dayAhead(5);
    const calendar = mockCalendar();
    await serveCalendar(calendar, berlinEvent(day, "10:00", "11:00"));
    const id = await addCalendar(await ownerClient(account), calendar);
    await runCalendarJob(request, id);
    expect((await calendarReads(calendar)).count).toBe(1);

    // A fresh copy: nothing is asked, during the answer or after it.
    expect((await offeredTimes(request, account, day))[0]?.times).not.toContain("10:00");
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect((await calendarReads(calendar)).count).toBe(1);

    // An old copy, a calendar that has changed since, and a server that does not answer: the visitor gets the times of
    // the old copy while the calendar still waits.
    await serveCalendar(calendar, berlinEvent(day, "14:00", "15:00"));
    await ageCalendar(id, 20);
    const old = await connection(id);
    await calendarMode(calendar, { hold: true });
    const served = (await offeredTimes(request, account, day))[0];
    expect(served?.times).not.toContain("10:00");
    expect(served?.times).toContain("14:00");
    await expect.poll(async () => (await calendarReads(calendar)).count, { timeout: 10_000 }).toBe(2);
    expect((await connection(id))?.last_ok_at).toBe(old?.last_ok_at);
    // Another visitor meanwhile waits no longer and starts no second read.
    expect((await offeredTimes(request, account, day))[0]?.times).toEqual(served?.times);

    await calendarMode(calendar, { hold: false });
    await expect
      .poll(async () => Date.parse((await connection(id))?.last_ok_at ?? ""), { timeout: 10_000 })
      .toBeGreaterThan(Date.parse(old?.last_ok_at ?? ""));
    const fresh = (await offeredTimes(request, account, day))[0];
    expect(fresh?.times).toContain("10:00");
    expect(fresh?.times).not.toContain("14:00");
    expect((await calendarReads(calendar)).count).toBe(2);
  });

  test("conditional read: an unchanged calendar answers 304, keeps its busy times and counts as read @real", async ({
    request,
  }) => {
    const account = await seed();
    const day = dayAhead(5);
    const calendar = mockCalendar();
    await serveCalendar(calendar, berlinEvent(day, "10:00", "11:00"), berlinEvent(day, "15:00", "15:30"));
    const id = await addCalendar(await ownerClient(account), calendar);
    await runCalendarJob(request, id);
    const first = await busyRows(id);
    expect(first).toHaveLength(2);
    expect(await calendarReads(calendar)).toEqual({ count: 1, notModified: 0 });

    await ageCalendar(id, 20);
    const old = await connection(id);
    expect(old?.etag).toMatch(/^"[0-9a-f]+"$/);
    await runCalendarJob(request, id);
    expect(await calendarReads(calendar)).toEqual({ count: 2, notModified: 1 });
    const now = await connection(id);
    expect(now).toMatchObject({ state: "ok", events: 2, etag: old?.etag });
    expect(Date.parse(now?.last_ok_at ?? "")).toBeGreaterThan(Date.parse(old?.last_ok_at ?? ""));
    // The same rows, not new ones that look the same.
    expect(await busyRows(id)).toEqual(first);

    // Changed since: read in full, and the old times are gone.
    await serveCalendar(calendar, berlinEvent(day, "18:00", "19:00"));
    await ageCalendar(id, 20);
    await runCalendarJob(request, id);
    expect(await calendarReads(calendar)).toEqual({ count: 3, notModified: 1 });
    expect(await busyRows(id)).toHaveLength(1);
    const times = (await offeredTimes(request, account, day))[0]?.times;
    expect(times).toContain("10:00");
    expect(times).not.toContain("18:00");
  });

  test("the feed subscribes, rotation kills the old address @real", async ({ request, baseURL }) => {
    const account = await seed();
    const visit = { name: "Lena Marie Vogt", phone: "+49 170 5550177", note: "Bitte zweimal klingeln" };
    const { response, data } = await book(request, baseURL, account, dayAhead(4), "10:00", visit);
    expect(response.status(), await response.text()).toBe(201);
    const { booking, manageToken } = (await response.json()) as {
      booking: { reference: string };
      manageToken: string;
    };
    const { id: bookingId, startsAt } = await bookingByReference(booking.reference);

    const owner = await ownerClient(account);
    const feed = (token: string, headers: Record<string, string> = {}, suffix = "") =>
      request.get(`/api/booking-feed/${token}${suffix}`, {
        headers: { "x-forwarded-for": nextAddress(), ...headers },
        maxRedirects: 0,
      });
    const only = (body: string): { calendar: IcsComponent; event: IcsComponent } => {
      const calendar = parseCalendar(body);
      const events = calendar.components.filter((component) => component.name === "VEVENT");
      expect(events).toHaveLength(1);
      return { calendar, event: events[0]! };
    };
    const value = (component: IcsComponent, name: string) =>
      component.properties.find((property) => property.name === name)?.value;
    const compact = (iso: string) => `${iso.slice(0, 19).replace(/[-:]/g, "")}Z`;

    const token = await answered(owner.rpc("booking_feed_rotate"));
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const first = await feed(token);
    expect(first.status()).toBe(200);
    expect(first.headers()).toMatchObject({
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, max-age=300",
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
    });
    expect(first.headers()["set-cookie"]).toBeUndefined();
    const anonymous = only(await first.text());
    expect(value(anonymous.calendar, "METHOD")).toBe("PUBLISH");
    expect(value(anonymous.calendar, "X-WR-CALNAME")).toBe("Linkyo-Buchungen");
    expect(value(anonymous.event, "UID")).toBe(bookingId);
    expect(value(anonymous.event, "DTSTART")).toBe(compact(startsAt));
    expect(value(anonymous.event, "SUMMARY")).toBe("Buchung");

    // Names only once the owner asks for them, and then the service and the first name; a calendar that holds the old
    // copy gets the new one, and nothing while its copy still holds.
    const etag = first.headers().etag ?? "";
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    expect((await feed(token, { "if-none-match": etag })).status()).toBe(304);
    await saveSettings(owner, account, { feed_includes_names: true });
    const named = await feed(token, { "if-none-match": etag }, ".ics");
    expect(named.status()).toBe(200);
    const body = await named.text();
    expect(value(only(body).event, "SUMMARY")).toBe("Beratung · Lena");

    // Neither copy says how to reach the visitor, where they meet or how the booking is changed.
    for (const text of [await first.text(), body]) {
      const unfolded = text.replace(/\r\n[ \t]/g, "");
      for (const never of [
        String(data.email),
        account.email,
        visit.phone,
        visit.note,
        "Marie",
        "Vogt",
        "Hauptstraße",
        booking.reference,
        manageToken,
        "/termin",
        "mailto:",
        "ATTENDEE",
        "ORGANIZER",
        "LOCATION",
        "DESCRIPTION",
      ])
        expect(unfolded).not.toContain(never);
    }

    // A new address ends the old one at once; "Abo beenden" ends both, and every ended one answers like an unknown one.
    const second = await answered(owner.rpc("booking_feed_rotate"));
    expect(second).not.toBe(token);
    const absent = async (address: string) => {
      const answer = await feed(address, { "if-none-match": etag });
      expect(answer.status()).toBe(404);
      expect(await answer.text()).toBe("");
    };
    await absent(token);
    expect((await feed(second)).status()).toBe(200);
    const stopped = await owner.rpc("booking_feed_stop");
    expect(stopped.error).toBeNull();
    await absent(second);
    await absent("a".repeat(64));
  });

  test("a stale calendar alerts once a day and follows busy_stale @real", async ({ request, baseURL }) => {
    test.setTimeout(120_000);
    const account = await seed();
    const day = dayAhead(5);
    const calendar = mockCalendar();
    await serveCalendar(calendar, berlinEvent(day, "10:00", "11:00"));
    const owner = await ownerClient(account);
    const id = await addCalendar(owner, calendar, "Privat");
    await runCalendarJob(request, id);
    const alerts = async () => {
      const rows = await sql(`
select 'row', state, booking_id is null, dedupe_key from public.booking_notifications
  where profile_id = ${literal(account.id)} and kind = 'calendar_stale' order by created_at;`);
      return rows.rows.map((row) => row.split("|").slice(1));
    };

    // Seven hours without a good read, and two failed runs on one day: one alert.
    await calendarMode(calendar, { status: 500 });
    for (let run = 0; run < 2; run += 1) {
      await ageCalendar(id, 20, 7 * 60);
      await runCalendarJob(request, id);
      expect(await connection(id)).toMatchObject({ state: "stale", last_error: "http_error" });
    }
    const queued = await alerts();
    expect(queued).toHaveLength(1);
    expect(queued[0]?.slice(0, 2)).toEqual(["queued", "t"]);
    expect(queued[0]?.[2]).toMatch(new RegExp(`^calendar_stale:${id}:\\d{4}-\\d{2}-\\d{2}$`));

    // The bookings job sends it, once.
    const mailJob = () =>
      request.post("/api/maintenance/bookings", { headers: { authorization: `Bearer ${MAINTENANCE}` } });
    const mails = () => readCapturedMail({ to: account.email, tag: "booking-calendar-stale" });
    expect((await mailJob()).status()).toBe(202);
    await expect.poll(async () => (await mails()).length, { timeout: 20_000 }).toBe(1);
    await expect.poll(async () => (await alerts())[0]?.[0]).toBe("sent");
    const [mail] = await mails();
    expect(mail?.subject).toBe("Wir können deinen Kalender nicht lesen");
    // The mail isolates the name and keeps the host from turning into a link; without those marks it reads as written.
    const words = (mail?.text ?? "").replace(/[\u200c\u2068\u2069]/g, "");
    expect(words).toContain(`deinen Kalender „Privat“ (${calendar.host}) nicht lesen`);
    expect(words).toContain("Deine Seite bietet weiter Zeiten an.");
    const origin = new URL(baseURL ?? "").origin;
    const links = [...(mail?.html ?? "").matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? "");
    expect(links).toContain(`${origin}/de/app/bookings/options#kalender`);
    expect(links.filter((link) => !link.startsWith(`${origin}/`))).toEqual([]);
    for (const text of [mail?.html ?? "", mail?.text ?? ""])
      expect(text).not.toContain(`/c/${calendar.name}`);

    // Meanwhile the page offers what the last copy leaves; or nothing, when the owner wants that.
    const [open] = await offeredTimes(request, account, day);
    expect(open?.state).toBe("open");
    expect(open?.times).not.toContain("10:00");
    expect(open?.times).toContain("12:00");
    await saveSettings(owner, account, { busy_stale: "closed" });
    const closed = await offeredTimes(request, account, day, 7);
    expect(closed.map(({ state, times }) => [state, times.length])).toEqual(closed.map(() => ["full", 0]));
    const refused = await book(request, baseURL, account, day, "12:00");
    expect([refused.response.status(), await refused.response.json()]).toEqual([
      409,
      expect.objectContaining({ error: "busy" }),
    ]);

    // Read again: the times are back, and nothing more is written.
    await calendarMode(calendar, { status: 200 });
    await ageCalendar(id, 20, 7 * 60);
    await runCalendarJob(request, id);
    expect(await connection(id)).toMatchObject({ state: "ok", last_error: null });
    const [back] = await offeredTimes(request, account, day);
    expect(back?.times).toContain("12:00");
    expect(back?.times).not.toContain("10:00");
    expect(await alerts()).toHaveLength(1);
    expect((await mailJob()).status()).toBe(202);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await mails()).toHaveLength(1);
  });

  test("removing a calendar deletes its address and spans @real", async ({ request }) => {
    const account = await seed();
    const stranger = await seed();
    const day = dayAhead(5);
    const calendar = mockCalendar();
    await serveCalendar(calendar, berlinEvent(day, "10:00", "11:00"));
    const owner = await ownerClient(account);
    const id = await addCalendar(owner, calendar, "Privat");
    await runCalendarJob(request, id);
    expect(await busyRows(id)).toHaveLength(1);
    const secret = (await connection(id))?.vault_secret_id ?? "";
    const address = async () =>
      field(
        await sql(
          `select 'address', decrypted_secret from vault.decrypted_secrets where id = ${literal(secret)};`,
        ),
        "address",
      );
    // The address is in the Vault, as https; what the owner reads back holds the name and the server only.
    expect(await address()).toBe(calendar.url);
    const listed = await answered(owner.rpc("my_booking_calendars"));
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id, label: "Privat", host: calendar.host, state: "ok", events: 1 });
    expect(JSON.stringify(listed)).not.toContain(`/c/${calendar.name}`);

    // Nobody else can remove it, or read it now.
    const other = await ownerClient(stranger);
    expect((await other.rpc("booking_calendar_remove", { connection: id })).error?.message).toBe(
      "linkyo:notFound",
    );
    expect(await address()).toBe(calendar.url);

    expect((await owner.rpc("booking_calendar_remove", { connection: id })).error).toBeNull();
    expect(await connection(id)).toBeNull();
    expect(await busyRows(id)).toEqual([]);
    expect(await address()).toBe("");
    expect(await answered(owner.rpc("my_booking_calendars"))).toEqual([]);
    expect((await offeredTimes(request, account, day))[0]?.times).toContain("10:00");
  });
});
