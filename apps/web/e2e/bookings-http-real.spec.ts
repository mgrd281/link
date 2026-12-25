import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { APIRequestContext } from "@playwright/test";

import { field, literal, session } from "./db";
import {
  agreedOf,
  agreementOf,
  bookingByReference,
  bookingRequest,
  bookingSecretKnown,
  bookingsOn,
  hourIn,
  manageCodeFor,
  nextAddress,
  outboxOf,
  ownPage,
  removeBookingAccount,
  seedBookingAccount,
  withdrawalsOf,
  type BookingAccount,
} from "./bookings";
import { expect, realEnabled, test } from "./real";

/**
 * The visitor's booking routes over HTTP against the local stack (ADR 0110 §5, §9, §10; plan phase B3's acceptance).
 * The route tests (src/app/api/bookings/routes.test.ts) prove every answer of §5's map with a stubbed database; these
 * prove the same routes with the real one: a booking, a move and a cancel with the manage token from the create answer,
 * with their outbox rows written claimed and sent in `after()` (plan B5; bookings-mail-real.spec.ts reads the e-mails); `booking_code` with a code from the test's own fixture
 * hash; twenty visitors on one time; one booking for a key sent twice; an unknown zone stored as null and a known one
 * by its primary name (EG15); a move after the option was deleted (410); status and ics as POST only; and the creator
 * address of the flow. A paid booking is made only with the offer and the box its page showed, and is withdrawn from
 * through the form of /termin as a browser without JavaScript sends it: by the personal link, by its number and the
 * address, and in words alone, each time with the same kind of answer.
 *
 * With the flag off (the CI job that builds real accounts without it), every booking address is a 404 except a renamed
 * project's 308, and the creator page asks `public_event_feeds()` only. Each test seeds an account of its own in SQL
 * (e2e/bookings.ts) and deletes it again.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

/** A project the bookings migration renamed from "termin": its old address is in `was`. */
const renamedProject = {
  id: "work",
  type: "project",
  visible: true,
  highlight: false,
  slug: "termin-1",
  was: ["termin"],
  title: "Termin",
  summary: "Ein Projekt, das früher termin hieß.",
  story: { problem: "Warum es das Projekt gab." },
};

/** How often PostgREST has run each function so far (pg_stat_statements; the local stack records every statement). */
async function calls(): Promise<{ extras: number; feeds: number }> {
  const read = await session(`
select 'extras', coalesce(sum(calls), 0) from pg_stat_statements where query like '%"public"."public_page_extras"(%';
select 'feeds', coalesce(sum(calls), 0) from pg_stat_statements where query like '%"public"."public_event_feeds"(%';
`);
  expect(read.code, read.messages).toBe(0);
  return { extras: Number(field(read, "extras")), feeds: Number(field(read, "feeds")) };
}

/** A first send is "handled" while its own request holds it or once it went: queued under the claim, or sent. */
const handled = (state: string) => (state === "queued" || state === "sent" ? "handled" : state);

interface CreateAnswer {
  ok: boolean;
  error?: string;
  booking?: { reference: string; status: string; startsAt: string; endsAt: string };
  manageToken?: string;
  receipt?: string;
  nearest?: { start: string }[];
}

/** The page's text between its tags, so a sentence can be looked for whatever stands around its words. */
const textOf = (html: string) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&quot;", '"')
    .replace(/[\s\u2068\u2069]+/g, " ");

/** Sends the form of `/de/termin?widerruf=<name>` as a browser without JavaScript does: its hidden values, and what is typed. */
async function sendForm(request: APIRequestContext, headers: Record<string, string>, username: string, typed: Record<string, string>): Promise<{ html: string; text: string }> {
  const path = `/de/termin?widerruf=${username}`;
  const page = await (await request.get(path)).text();
  const form = /<form\b[^>]*>(?:(?!<\/form>)[\s\S])*name="handle"[\s\S]*?<\/form>/.exec(page)?.[0] ?? "";
  const hidden = [...form.matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)].map(([tag]) => [/\bname="([^"]*)"/.exec(tag)?.[1] ?? "", (/\bvalue="([^"]*)"/.exec(tag)?.[1] ?? "").replaceAll("&quot;", '"').replaceAll("&amp;", "&")] as const);
  expect(hidden.map(([name]) => name)).toEqual(expect.arrayContaining(["handle", "idempotencyKey"]));
  // The form's own type, not the JSON of the routes.
  const { "content-type": _json, ...own } = headers;
  const answer = await request.post(path, { headers: own, multipart: { ...Object.fromEntries(hidden), ...typed } });
  expect(answer.status()).toBe(200);
  expect(answer.headers()["cache-control"]).toContain("no-store");
  const html = await answer.text();
  return { html, text: textOf(html) };
}

test.describe("bookings on: the visitor routes over HTTP @real", () => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
  test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");

  let account: BookingAccount;
  test.beforeEach(async () => {
    account = await seedBookingAccount();
  });
  test.afterEach(async () => {
    await removeBookingAccount(account);
  });

  test("a booking, a move and a cancel with the manage token from the create answer; the outbox rows are written claimed and sent @real", async ({ request, baseURL }) => {
    const headers = ownPage(baseURL, nextAddress());
    const created = await request.post(`/api/bookings/${account.username}`, { headers, data: bookingRequest(account) });
    expect(created.status()).toBe(201);
    const answer = (await created.json()) as CreateAnswer;
    expect(answer.booking?.status).toBe("confirmed");
    expect(answer.manageToken).toMatch(/^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
    // Never more than the visitor needs: no claim, no outbox ids, no address.
    expect(Object.keys(answer).sort()).toEqual(["booking", "manageToken", "ok", "receipt"]);
    expect(JSON.stringify(answer)).not.toContain("@example.org");
    const booking = await bookingByReference(answer.booking?.reference ?? "");
    expect(booking.status).toBe("confirmed");
    // The first sends, written already claimed by this request and sent in after() (B5): queued under the claim until
    // the transport took them, then sent. The reminder (the settings' default lead) waits for the job, unclaimed.
    const first = await outboxOf(booking.id);
    const firstSends = first.filter((row) => row.kind !== "reminder");
    expect(firstSends.map(({ kind, recipient, state }) => `${recipient}:${kind}:${handled(state)}`).sort()).toEqual(["owner:owner_new:handled", "visitor:confirmation:handled"]);
    expect(firstSends.every((row) => row.claimed || row.state === "sent")).toBe(true);
    expect(first.filter((row) => row.kind === "reminder").map(({ recipient, state, claimed }) => `${recipient}:${state}:${String(claimed)}`)).toEqual(["visitor:queued:false"]);

    const token = answer.manageToken ?? "";
    const view = await request.post("/api/bookings/manage", { headers, data: { token, action: "view" } });
    expect(view.status()).toBe(200);
    expect(((await view.json()) as { booking: { reference: string; changeable: boolean } }).booking).toMatchObject({ reference: answer.booking?.reference, changeable: true });

    const later = hourIn(4, 13);
    const moved = await request.post("/api/bookings/manage", { headers, data: { token, action: "reschedule", startsAt: later, idempotencyKey: randomUUID() } });
    expect(moved.status()).toBe(200);
    expect(((await moved.json()) as { booking: { startsAt: string } }).booking.startsAt).toBe(later);
    expect((await bookingByReference(answer.booking?.reference ?? "")).startsAt).toBe(later.replace(".000Z", "Z"));
    const afterMove = await outboxOf(booking.id);
    const updates = afterMove.filter((row) => row.kind === "updated" || row.kind === "owner_changed");
    expect(updates.map((row) => `${row.recipient}:${row.kind}:${handled(row.state)}`).sort()).toEqual(["owner:owner_changed:handled", "visitor:updated:handled"]);
    expect(updates.every((row) => row.claimed || row.state === "sent")).toBe(true);

    const cancelled = await request.post("/api/bookings/manage", { headers, data: { token, action: "cancel", reason: "Krank", idempotencyKey: randomUUID() } });
    expect(cancelled.status()).toBe(200);
    expect(((await cancelled.json()) as { booking: { status: string } }).booking.status).toBe("cancelled_visitor");
    expect((await bookingByReference(answer.booking?.reference ?? "")).status).toBe("cancelled_visitor");
    const afterCancel = await outboxOf(booking.id);
    const cancellations = afterCancel.filter((row) => row.kind === "cancelled" || row.kind === "owner_cancelled");
    expect(cancellations.map((row) => `${row.recipient}:${row.kind}:${handled(row.state)}`).sort()).toEqual(["owner:owner_cancelled:handled", "visitor:cancelled:handled"]);
    expect(cancellations.every((row) => row.claimed || row.state === "sent")).toBe(true);
    // A cancelled booking cannot be moved again.
    const again = await request.post("/api/bookings/manage", { headers, data: { token, action: "reschedule", startsAt: hourIn(5), idempotencyKey: randomUUID() } });
    expect(again.status()).toBe(409);
  });

  test("the manage route opens with the booking number and the manage code; the e-mail correction takes the manage token only (ADR 0110 §8, §9) @real", async ({ request, baseURL }) => {
    const headers = ownPage(baseURL, nextAddress());
    const created = await request.post(`/api/bookings/${account.username}`, { headers, data: bookingRequest(account) });
    expect(created.status()).toBe(201);
    const answer = (await created.json()) as CreateAnswer;
    const reference = answer.booking?.reference ?? "";
    const { id } = await bookingByReference(reference);

    // The code form: the reference and the 10 characters of the e-mails, typed in any case and with a hyphen.
    const code = manageCodeFor(id);
    const typed = `${code.slice(0, 5).toLowerCase()}-${code.slice(5)}`;
    const opened = await request.post("/api/bookings/manage", { headers, data: { reference, code: typed, action: "view" } });
    expect(opened.status()).toBe(200);
    expect(((await opened.json()) as { booking: { reference: string } }).booking.reference).toBe(reference);
    const wrongCode = code.startsWith("0") ? `1${code.slice(1)}` : `0${code.slice(1)}`;
    const wrong = await request.post("/api/bookings/manage", { headers, data: { reference, code: wrongCode, action: "view" } });
    expect(wrong.status()).toBe(404);

    // The success view's receipt authorises no correction; the manage token does, once, and the old token is dead after it.
    const byReceipt = await request.post(`/api/bookings/${account.username}/email`, { headers, data: { receipt: answer.receipt, email: "neu@example.org" } });
    expect(byReceipt.status()).toBe(400);
    const corrected = await request.post(`/api/bookings/${account.username}/email`, { headers, data: { token: answer.manageToken, email: "neu@example.org" } });
    expect(corrected.status()).toBe(200);
    const fresh = ((await corrected.json()) as { manageToken: string }).manageToken;
    expect(fresh).not.toBe(answer.manageToken);
    expect((await request.post("/api/bookings/manage", { headers, data: { token: answer.manageToken, action: "view" } })).status()).toBe(404);
    expect((await request.post("/api/bookings/manage", { headers, data: { token: fresh, action: "view" } })).status()).toBe(200);
    // The booking now holds the new address.
    const stored = await session(`select 'email', visitor_email from public.bookings where id = ${literal(id)};`);
    expect(field(stored, "email")).toBe("neu@example.org");
  });

  test("a paid booking needs the offer and the box its page showed; without them nothing is booked and the answer says why @real", async ({ request, baseURL }) => {
    const creator = await seedBookingAccount({ price: 6000 });
    try {
      const headers = ownPage(baseURL, nextAddress());
      const agreed = await agreedOf(creator);
      const send = (more: Record<string, unknown>) => request.post(`/api/bookings/${creator.username}`, { headers, data: bookingRequest(creator, more) });
      const noBox = await send({ agreed });
      expect(noBox.status()).toBe(400);
      expect(await noBox.json()).toMatchObject({ ok: false, error: "invalid", field: "early" });
      for (const body of [{ early: true }, { agreed: "0".repeat(64), early: true }]) {
        const stale = await send(body);
        expect(stale.status()).toBe(409);
        expect(await stale.json()).toMatchObject({ ok: false, error: "changed" });
      }
      // No price is told: what counts is what the page showed.
      expect((await send({ agreed, early: true, price: 1 })).status()).toBe(400);
      const none = await session(`select 'count', count(*) from public.bookings where profile_id = ${literal(creator.id)};`);
      expect(field(none, "count")).toBe("0");
      const made = await send({ agreed, early: true });
      expect(made.status()).toBe(201);
      expect(await agreementOf(((await made.json()) as CreateAnswer).booking?.reference ?? "")).toBe("standard|6000|t|f|t");
    } finally {
      await removeBookingAccount(creator);
    }
  });

  test("a paid booking is withdrawn from by the link, by its number and address, and in words alone; the time is free again where it is sure @real", async ({ request, baseURL }) => {
    const creator = await seedBookingAccount({ price: 6000 });
    try {
      const headers = ownPage(baseURL, nextAddress());
      const agreed = await agreedOf(creator);
      const book = async (hour: number) => {
        const email = `besuch-${randomUUID().slice(0, 8)}@example.org`;
        const startsAt = hourIn(3, hour);
        const made = await request.post(`/api/bookings/${creator.username}`, { headers, data: bookingRequest(creator, { startsAt, email, agreed, early: true }) });
        expect(made.status()).toBe(201);
        const answer = (await made.json()) as CreateAnswer;
        return { email, startsAt, reference: answer.booking?.reference ?? "", token: answer.manageToken ?? "" };
      };
      const [byLink, byNumber, byWords] = [await book(9), await book(11), await book(13)];
      const person = { name: "Vera Besucherin", op: "revokeYes" };

      // The personal link: it is known who writes, so the page says what became of the time.
      const linked = await sendForm(request, headers, creator.username, { ...person, contract: "Beratung", email: byLink.email, token: byLink.token });
      expect(linked.html).toContain('data-manage-screen="revoked"');
      expect(linked.text).toContain("Dein Widerruf ist angekommen");
      expect(linked.text).toContain("Dein Termin ist abgesagt.");
      expect((await bookingByReference(byLink.reference)).status).toBe("cancelled_visitor");

      // Its number and the address, typed: as sure for the creator, and the page says no more than to anybody.
      const numbered = await sendForm(request, headers, creator.username, { ...person, contract: `Beratung, ${byNumber.reference.toLowerCase()}`, email: byNumber.email });
      expect((await bookingByReference(byNumber.reference)).status).toBe("cancelled_visitor");

      // Words alone: kept for the creator, the booking stands.
      const worded = await sendForm(request, headers, creator.username, { ...person, contract: "Die Beratung um eins", email: byWords.email });
      expect((await bookingByReference(byWords.reference)).status).toBe("confirmed");
      // The same page for both, but for what was typed and the moment.
      const alike = (text: string, contract: string, email: string) => text.replaceAll(contract, "…").replaceAll(email, "…").replace(/\d{2}:\d{2}(:\d{2})?/g, "…");
      expect(alike(numbered.text, `Beratung, ${byNumber.reference.toLowerCase()}`, byNumber.email)).toBe(alike(worded.text, "Die Beratung um eins", byWords.email));

      expect((await withdrawalsOf(creator)).map((row) => row.split("~").slice(0, 2).join(" "))).toEqual(["t cancelled", "t cancelled", "f unmatched"]);
      expect(await agreementOf(byLink.reference)).toBe("standard|6000|t|t|t");
      expect(await agreementOf(byNumber.reference)).toBe("standard|6000|t|t|t");
      expect(await agreementOf(byWords.reference)).toBe("standard|6000|t|f|t");

      // Both times can be booked again; the one that stands cannot.
      await book(9);
      await book(11);
      const taken = await request.post(`/api/bookings/${creator.username}`, { headers, data: bookingRequest(creator, { startsAt: byWords.startsAt, agreed, early: true }) });
      expect(taken.status()).toBe(409);
      expect(((await taken.json()) as CreateAnswer).error).toBe("taken");
    } finally {
      await removeBookingAccount(creator);
    }
  });

  test("the flow's root runs under its enforced policy without one violation (ADR 0110 §17) @real", async ({ page }) => {
    const violations: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" && /Content Security Policy/i.test(message.text())) violations.push(message.text());
    });
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (event) => {
        (window as unknown as { __csp?: string[] }).__csp = [...((window as unknown as { __csp?: string[] }).__csp ?? []), `${event.effectiveDirective} ${event.blockedURI}`];
      });
    });
    const response = await page.goto(`/${account.username}/termin`);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["content-security-policy"]).toContain("connect-src 'self';");
    // One service with one option: the flow opens on its time step (plan B4 item 1).
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Wann passt es dir?");
    await expect(page.locator("main[data-booking-flow=offer]")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const reported = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);
    expect([...reported, ...violations]).toEqual([]);
  });

  test("booking_code: a time held for a hurried form is confirmed with a code from the test's own fixture hash @real", async ({ request, baseURL }) => {
    const headers = ownPage(baseURL, nextAddress());
    // No form start: the form looks hurried, so the time is held for a code (pending_code), never refused (EG12).
    const { formStart: _omitted, ...hurried } = bookingRequest(account);
    const created = await request.post(`/api/bookings/${account.username}`, { headers, data: hurried });
    expect(created.status()).toBe(201);
    const answer = (await created.json()) as CreateAnswer;
    expect(answer.booking?.status).toBe("pending_code");
    const { id } = await bookingByReference(answer.booking?.reference ?? "");
    // The e-mailed code is B5's: here the hold gets a code whose hash the test made itself.
    const fixed = await session(`update public.bookings set hold_code_hash = public.booking_code_hash(${literal(id)}, '482913') where id = ${literal(id)};`);
    expect(fixed.code, fixed.messages).toBe(0);
    const token = answer.manageToken ?? "";

    const wrong = await request.post(`/api/bookings/${account.username}/code`, { headers, data: { token, action: "confirm", code: "000000" } });
    expect(wrong.status()).toBe(200);
    expect((await wrong.json()) as { accepted: boolean }).toMatchObject({ accepted: false });
    const right = await request.post(`/api/bookings/${account.username}/code`, { headers, data: { token, action: "confirm", code: "482913" } });
    expect(right.status()).toBe(200);
    expect((await right.json()) as { accepted: boolean }).toMatchObject({ accepted: true });
    expect((await bookingByReference(answer.booking?.reference ?? "")).status).toBe("confirmed");
  });

  test("twenty visitors on one time, each from an address of their own: one 201 and nineteen 409 taken with the nearest times (EW6) @real", async ({ request, baseURL }) => {
    const startsAt = hourIn(6, 10);
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => request.post(`/api/bookings/${account.username}`, { headers: ownPage(baseURL, nextAddress()), data: bookingRequest(account, { startsAt }) })),
    );
    const results = await Promise.all(answers.map(async (response) => ({ status: response.status(), body: (await response.json()) as CreateAnswer })));
    const statuses = results.map((result) => result.status).sort();
    expect(statuses).toEqual([201, ...Array<number>(19).fill(409)]);
    for (const refused of results.filter((result) => result.status === 409)) {
      expect(refused.body.error).toBe("taken");
      expect(refused.body.nearest?.length).toBe(3);
      expect(refused.body.nearest?.map((slot) => slot.start)).not.toContain(startsAt);
    }
    const live = await session(`select 'n', count(*) from public.bookings where profile_id = ${literal(account.id)} and status in ('pending_code', 'requested', 'confirmed');`);
    expect(field(live, "n")).toBe("1");
  });

  test("the same idempotency key twice, at the same moment, gives one booking (EW6) @real", async ({ request, baseURL }) => {
    const body = bookingRequest(account, { startsAt: hourIn(7, 11) });
    const headers = ownPage(baseURL, nextAddress());
    const [one, two] = await Promise.all([request.post(`/api/bookings/${account.username}`, { headers, data: body }), request.post(`/api/bookings/${account.username}`, { headers, data: body })]);
    expect([one.status(), two.status()].sort()).toEqual([200, 201]);
    const [first, second] = (await Promise.all([one.json(), two.json()])) as CreateAnswer[];
    expect(first?.booking?.reference).toBe(second?.booking?.reference);
    const count = await session(`select 'n', count(*) from public.bookings where profile_id = ${literal(account.id)};`);
    expect(field(count, "n")).toBe("1");
    // The key with another request is refused (EG5).
    const reused = await request.post(`/api/bookings/${account.username}`, { headers, data: { ...body, name: "Jemand Anderes" } });
    expect(reused.status()).toBe(422);
    expect(((await reused.json()) as CreateAnswer).error).toBe("key_reuse");
  });

  test("an unknown visitor zone is stored as null and the mail's snapshot keeps the creator's zone; a known one is stored by its IANA primary name (EG15) @real", async ({ request, baseURL }) => {
    const created = await request.post(`/api/bookings/${account.username}`, { headers: ownPage(baseURL, nextAddress()), data: bookingRequest(account, { timeZone: "Mars/Olympus_Mons" }) });
    expect(created.status()).toBe(201);
    const { reference } = ((await created.json()) as CreateAnswer).booking ?? { reference: "" };
    const booking = await bookingByReference(reference);
    expect(booking.zone).toBe("");
    // Postgres knows legacy links and "Factory" too, and compares names case-sensitively: the route stores the name it
    // checked (review finding 9).
    const stored: string[] = [];
    for (const [hour, timeZone] of [[11, "Europe/Kiev"], [13, "europe/lisbon"], [15, "Factory"]] as const) {
      const made = await request.post(`/api/bookings/${account.username}`, {
        headers: ownPage(baseURL, nextAddress()),
        data: bookingRequest(account, { timeZone, startsAt: hourIn(3, hour) }),
      });
      expect(made.status(), timeZone).toBe(201);
      stored.push((await bookingByReference(((await made.json()) as CreateAnswer).booking?.reference ?? "")).zone);
    }
    expect(stored).toEqual(["Europe/Kyiv", "Europe/Lisbon", ""]);
    // The confirmation leaves in after() (B5) and its snapshot is emptied once sent; the reminder, written with the
    // same snapshot and still queued for the job, keeps it.
    const snapshot = await session(`
select 'visitor', coalesce(snapshot -> 'visitor' ->> 'timeZone', 'null') from public.booking_notifications
  where booking_id = ${literal(booking.id)} and recipient = 'visitor' and kind = 'reminder';
select 'owner', snapshot -> 'owner' ->> 'timeZone' from public.booking_notifications
  where booking_id = ${literal(booking.id)} and recipient = 'visitor' and kind = 'reminder';
`);
    expect(field(snapshot, "visitor")).toBe("null");
    expect(field(snapshot, "owner")).toBe("Europe/Berlin");
  });

  test("a move of a booking whose option the creator deleted answers 410 option, and the booking still shows (review 6) @real", async ({ request, baseURL }) => {
    const headers = ownPage(baseURL, nextAddress());
    const created = await request.post(`/api/bookings/${account.username}`, { headers, data: bookingRequest(account) });
    expect(created.status()).toBe(201);
    const answer = (await created.json()) as CreateAnswer;
    const token = answer.manageToken ?? "";
    const deleted = await session(`
delete from public.booking_service_options where id = ${literal(account.option)};
select 'option', coalesce(option_id::text, 'null') from public.bookings where reference = ${literal(answer.booking?.reference ?? "")};
`);
    expect(deleted.code, deleted.messages).toBe(0);
    expect(field(deleted, "option")).toBe("null");
    const moved = await request.post("/api/bookings/manage", { headers, data: { token, action: "reschedule", startsAt: hourIn(4, 13), idempotencyKey: randomUUID() } });
    expect(moved.status()).toBe(410);
    expect(await moved.json()).toEqual({ ok: false, error: "option" });
    expect((await bookingByReference(answer.booking?.reference ?? "")).startsAt).toBe(hourIn(3).replace(".000Z", "Z"));
    const view = await request.post("/api/bookings/manage", { headers, data: { token, action: "view" } });
    expect(view.status()).toBe(200);
    expect(((await view.json()) as { booking: { optionId: string | null; serviceTitle: string } }).booking).toMatchObject({ optionId: null, serviceTitle: "Beratung" });
  });

  test("status: a POST with the key answers {status, mail} for this creator only, never a receipt; a GET answers 405 (EW19) @real", async ({ request, baseURL }) => {
    const headers = ownPage(baseURL, nextAddress());
    const body = bookingRequest(account);
    expect((await request.post(`/api/bookings/${account.username}`, { headers, data: body })).status()).toBe(201);
    const status = await request.post(`/api/bookings/${account.username}/status`, { headers, data: { key: body.idempotencyKey } });
    expect(status.status()).toBe(200);
    const answer = (await status.json()) as Record<string, unknown>;
    expect(Object.keys(answer).sort()).toEqual(["mail", "ok", "status"]);
    expect(answer.status).toBe("confirmed");
    // Another creator's address with the same key knows nothing of it.
    const other = await seedBookingAccount({ prefix: "bk-other" });
    try {
      expect((await request.post(`/api/bookings/${other.username}/status`, { headers, data: { key: body.idempotencyKey } })).status()).toBe(404);
    } finally {
      await removeBookingAccount(other);
    }
    const get = await request.get(`/api/bookings/${account.username}/status?key=${String(body.idempotencyKey)}`);
    expect(get.status()).toBe(405);
    expect(get.headers().allow).toBe("POST");
  });

  test("ics: a POST with the manage token answers the invite as a file; a GET answers 405 @real", async ({ request, baseURL }) => {
    test.skip((process.env.BOOKING_EMAIL_FROM ?? "") === "", "Needs BOOKING_EMAIL_FROM (the invite's organizer).");
    const headers = ownPage(baseURL, nextAddress());
    const created = await request.post(`/api/bookings/${account.username}`, { headers, data: bookingRequest(account) });
    const answer = (await created.json()) as CreateAnswer;
    const file = await request.post("/api/bookings/ics", { headers, data: { token: answer.manageToken } });
    expect(file.status()).toBe(200);
    expect(file.headers()["content-type"]).toBe("text/calendar; charset=utf-8");
    expect(file.headers()["content-disposition"]).toBe(`attachment; filename="${answer.booking?.reference ?? ""}.ics"`);
    const text = (await file.text()).replace(/\r\n /g, "");
    expect(text).toContain("BEGIN:VCALENDAR");
    expect(text).toContain("METHOD:REQUEST");
    expect(text).toContain(`Buchungsnummer: ${answer.booking?.reference ?? ""}`);
    const get = await request.get(`/api/bookings/ics?token=${answer.manageToken ?? ""}`);
    expect(get.status()).toBe(405);
  });

  test("/<name>/termin is the flow with an offer, and a renamed project's 308 only without one (EW8) @real", async ({ request }) => {
    const renamed = await seedBookingAccount({ prefix: "bk-moved", blocks: [renamedProject] });
    try {
      const flow = await request.get(`/${renamed.username}/termin`, { maxRedirects: 0 });
      expect(flow.status()).toBe(200);
      expect(await flow.text()).toContain('<html lang="de"');
      const english = await request.get(`/${renamed.username}/termin?lang=en`, { maxRedirects: 0 });
      expect(english.status()).toBe(200);
      expect(await english.text()).toContain('<html lang="en"');
      // "termine" never opens the flow: it is the renamed project's address only.
      const plural = await request.get(`/${renamed.username}/termine`, { maxRedirects: 0 });
      expect(plural.status()).toBe(404);
      const off = await session(`update public.booking_settings set enabled = false where profile_id = ${literal(renamed.id)};`);
      expect(off.code, off.messages).toBe(0);
      const moved = await request.get(`/${renamed.username}/termin`, { maxRedirects: 0 });
      expect(moved.status()).toBe(308);
      expect(new URL(moved.headers().location ?? "", "http://x").pathname).toBe(`/${renamed.username}/termin-1`);
    } finally {
      await removeBookingAccount(renamed);
    }
  });

  test("the creator page reads public_page_extras() in place of public_event_feeds(): two reads per render (ADR 0110 §4) @real", async ({ request }) => {
    const before = await calls();
    expect((await request.get(`/${account.username}`)).status()).toBe(200);
    const after = await calls();
    expect(after.extras - before.extras).toBeGreaterThan(0);
    expect(after.feeds - before.feeds).toBe(0);
  });
});

test.describe("bookings off: nothing of them is reachable @real", () => {
  test.skip(bookingsOn, "Runs on a build without NEXT_PUBLIC_BOOKINGS.");

  test("every booking address answers 404, except a renamed project's old address (308) @real", async ({ request, baseURL }) => {
    const account = await seedBookingAccount({ prefix: "bk-off" });
    const renamed = await seedBookingAccount({ prefix: "bk-offmv", blocks: [renamedProject] });
    try {
      const name = account.username;
      // The visitor's manage page and the examples' flows too (plan B4 items 2 and 3), with real accounts as without.
      const visitor = ["de", "en", "ar"].flatMap((locale) => [`/${locale}/termin`, `/${locale}/p/sarah-neumann/termin`]);
      for (const path of [`/${name}/termin`, `/${name}/termine`, `/${name}/termin?lang=en`, `/b/${name}`, `/b/${name}~en`, `/${renamed.username}/termine`, ...visitor]) {
        const response = await request.get(path, { maxRedirects: 0 });
        // The renamed project's old address is "termin": "termine" names nothing of it.
        expect(response.status(), path).toBe(404);
      }
      const moved = await request.get(`/${renamed.username}/termin`, { maxRedirects: 0 });
      expect(moved.status()).toBe(308);
      expect(new URL(moved.headers().location ?? "", "http://x").pathname).toBe(`/${renamed.username}/termin-1`);
      const headers = ownPage(baseURL, nextAddress());
      const posts: [string, unknown][] = [
        [`/api/bookings/${name}`, { optionId: account.option, startsAt: hourIn(3), name: "Vera", email: "vera@example.org", idempotencyKey: randomUUID() }],
        [`/api/bookings/${name}/status`, { key: randomUUID() }],
        [`/api/bookings/${name}/code`, { token: "x", action: "confirm", code: "123456" }],
        [`/api/bookings/${name}/link`, { email: "vera@example.org" }],
        [`/api/bookings/${name}/email`, { token: "x", email: "vera@example.org" }],
        ["/api/bookings/manage", { token: "x", action: "view" }],
        ["/api/bookings/ics", { token: "x" }],
      ];
      for (const [path, data] of posts) {
        const response = await request.post(path, { headers, data });
        expect(response.status(), path).toBe(404);
        expect(await response.text(), path).toBe("");
      }
      for (const path of [`/api/bookings/${name}/slots?option=${account.option}&from=${hourIn(3).slice(0, 10)}`, `/api/bookings/${name}`, "/api/bookings/ics"]) {
        expect((await request.get(path)).status(), path).toBe(404);
      }
      // The two jobs too, for a caller with the server's own maintenance secret (CI's real-e2e sets local-maint):
      // without the flag the routes answer 404 with no body, so they never run the outbox (B5 review F4) or read a
      // calendar.
      const secret = process.env.MAINTENANCE_SECRET ?? "";
      expect(secret, "this run's MAINTENANCE_SECRET (the server's), so the 404 is the flag's").not.toBe("");
      for (const path of ["/api/maintenance/bookings", "/api/maintenance/booking-calendars"]) {
        for (const method of ["POST", "GET"] as const) {
          const response = await request.fetch(path, { method, headers: { authorization: `Bearer ${secret}` }, maxRedirects: 0 });
          expect(response.status(), `${method} ${path}`).toBe(404);
          expect(await response.text(), `${method} ${path}`).toBe("");
        }
      }
      // The calendar feed (plan B7): a token that is stored, so with the flag it would open this account's bookings.
      const token = randomBytes(32).toString("hex");
      const stored = await session(`
update public.booking_settings set feed_token_hash = ${literal(createHash("sha256").update(token).digest("hex"))}, feed_rotated_at = now()
  where profile_id = ${literal(account.id)};`);
      expect(stored.code, stored.messages).toBe(0);
      for (const path of [`/api/booking-feed/${token}`, `/api/booking-feed/${token}.ics`, `/api/booking-feed/${"a".repeat(64)}`]) {
        for (const method of ["GET", "POST"] as const) {
          const response = await request.fetch(path, { method, maxRedirects: 0 });
          expect(response.status(), `${method} ${path}`).toBe(404);
          expect(await response.text(), `${method} ${path}`).toBe("");
        }
      }
    } finally {
      await removeBookingAccount(account);
      await removeBookingAccount(renamed);
    }
  });

  test("the creator page asks public_event_feeds() only, never public_page_extras() @real", async ({ request }) => {
    const account = await seedBookingAccount({ prefix: "bk-feeds" });
    try {
      const before = await calls();
      expect((await request.get(`/${account.username}`)).status()).toBe(200);
      const after = await calls();
      expect(after.feeds - before.feeds).toBeGreaterThan(0);
      expect(after.extras - before.extras).toBe(0);
    } finally {
      await removeBookingAccount(account);
    }
  });
});
