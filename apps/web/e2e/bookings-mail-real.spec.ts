import { randomUUID } from "node:crypto";

import type { APIRequestContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { EXCEPTION_LAW, withdrawalForm, withdrawalNotice } from "../src/features/legal/visitor-withdrawal";
import { parseCalendar, type IcsComponent } from "../src/lib/ics";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { field, literal, session } from "./db";
import {
  bookingByReference,
  bookingRequest,
  bookingSecretKnown,
  bookingsOn,
  formStartFor,
  hourIn,
  nextAddress,
  outboxOf,
  ownPage,
  removeBookingAccount,
  seedBookingAccount,
  type BookingAccount,
} from "./bookings";
import { expect, readCapturedMail, realEnabled, service, test, type CapturedMail } from "./real";

/**
 * The booking e-mails end to end (ADR 0110 §11–§13, §17; plan phase B5's acceptance): the routes' inline sends in
 * `after()` and the job (`/api/maintenance/bookings`), read back from the capture mailbox (EMAIL_TRANSPORT=capture) with
 * their attached invites parsed as a calendar would. Nothing reaches TEM: settling through TEM's list (MAIL-1, MAIL-1b)
 * is proven by the outbox units with a fake TEM and by pgTAP.
 *
 * Each test seeds an account of its own in SQL (e2e/bookings.ts) and deletes it again; every visitor address is fresh.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");
test.skip(process.env.EMAIL_TRANSPORT !== "capture", "Needs EMAIL_TRANSPORT=capture (the server's and this run's).");

const SENDER = process.env.BOOKING_EMAIL_FROM ?? "";
const MAINTENANCE = process.env.MAINTENANCE_SECRET ?? "local-maint";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/** Waits until the capture mailbox holds what `pick` finds (polls; `within` milliseconds). */
async function mailOf(pick: (mails: CapturedMail[]) => CapturedMail[], within = 10_000): Promise<CapturedMail[]> {
  const until = Date.now() + within;
  for (;;) {
    const found = pick(await readCapturedMail());
    if (found.length > 0 || Date.now() > until) return found;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
const to = (address: string, tag: string) => (mails: CapturedMail[]) => mails.filter((mail) => mail.to.toLowerCase() === address.toLowerCase() && mail.tag === tag);

function invite(mail: CapturedMail | undefined): { method: string; event: IcsComponent; type: string } {
  const file = mail?.attachments[0];
  expect(file, "the e-mail carries an invite").toBeDefined();
  const calendar = parseCalendar(new TextDecoder().decode(file?.content));
  const event = calendar.components.find((component) => component.name === "VEVENT");
  if (!event) throw new Error("no VEVENT");
  const method = calendar.properties.find((property) => property.name === "METHOD")?.value ?? "";
  return { method, event, type: file?.type ?? "" };
}
const prop = (event: IcsComponent, name: string) => event.properties.filter((property) => property.name === name);
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((match) => (match[1] ?? "").replaceAll("&amp;", "&"));
/** Every link an e-mail may hold: Linkyo's own pages and the three calendar hosts (ADR §10, §13). */
function allowedLink(href: string, origin: string): boolean {
  const url = new URL(href);
  return url.origin === origin || ["calendar.google.com", "outlook.live.com", "outlook.office.com"].includes(url.host);
}

/** Where a visitor's e-mail leads for the privacy policy: its part about bookings, on this site, in the e-mail's language. */
const privacyLinks = (mail: CapturedMail | undefined) => hrefs(mail?.html ?? "").filter((href) => href.includes("datenschutz"));

/** A session token of a seeded account, as the dashboard would send it (a magic link verified on the server). */
async function ownerToken(email: string): Promise<string> {
  // An account seeded in SQL leaves GoTrue's token columns null, which its user lookup cannot read.
  await sql(`update auth.users set confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
    email_change_token_new = coalesce(email_change_token_new, ''), email_change = coalesce(email_change, ''),
    email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
    phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, '')
    where email = ${literal(email)};`);
  const { data, error } = await service().auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  const anon = createClient(SUPABASE_URL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } });
  const verified = await anon.auth.verifyOtp({ type: "magiclink", token_hash: data.properties.hashed_token });
  if (verified.error || !verified.data.session) throw verified.error ?? new Error("no session");
  return verified.data.session.access_token;
}

async function sql(script: string): Promise<void> {
  const run = await session(script);
  expect(run.code, run.messages).toBe(0);
}

const WORDS = { de, en, ar } as const;
/** A creator as the legal notice names them, once a price is in play (ADR 0143). */
const PHONE = "089 1234567";
/** The form "Vertrag widerrufen" in German; the law names its button (§ 356a (3) BGB). */
const REVOKE = { name: "Dein Name", contract: "Welcher Termin?", email: "E-Mail-Adresse", submit: "Widerruf bestätigen", done: "Dein Widerruf ist angekommen" };
/** Where an e-mail leads to "Vertrag widerrufen". */
const revokeLinks = (mail: CapturedMail | undefined) => hrefs(mail?.html ?? "").filter((href) => href.includes("widerruf"));
/** An e-mail's words in one line: neither its line breaks nor the marks around a name count. */
const flat = (text: string | undefined) => (text ?? "").replace(/[\u2066-\u2069\u200c\u200f]/g, "").replace(/\s+/g, " ");

interface Created {
  booking: { reference: string; status: string };
  manageToken: string;
}

test.describe("booking e-mails @real", () => {
  let account: BookingAccount;
  test.beforeEach(async () => {
    account = await seedBookingAccount({ prefix: "mail", title: "Erstgespräch" });
  });
  test.afterEach(async () => {
    await removeBookingAccount(account);
  });

  const book = async (request: APIRequestContext, baseURL: string | undefined, data: Record<string, unknown>) => {
    const answer = await request.post(`/api/bookings/${account.username}`, { headers: ownPage(baseURL, nextAddress()), data });
    expect(answer.status()).toBe(201);
    return (await answer.json()) as Created;
  };

  for (const locale of ["de", "en", "ar"] as const) {
    test(`the confirmation in ${locale} carries a parsable invite; the creator's copy has the dashboard link and no manage link; "gesendet" only after the transport took it @real`, async ({ request, baseURL }) => {
      const origin = new URL(baseURL ?? "http://localhost:3100").origin;
      const data = bookingRequest(account, { locale });
      const visitor = String(data.email);
      const created = await book(request, baseURL, data);
      const reference = created.booking.reference;
      const booking = await bookingByReference(reference);

      // EW19: the status POST's mail reads "accepted" once the capture transport took the confirmation.
      let mail = "";
      for (let tries = 0; tries < 50 && mail !== "accepted"; tries++) {
        const status = await request.post(`/api/bookings/${account.username}/status`, { headers: ownPage(baseURL, nextAddress()), data: { key: data.idempotencyKey } });
        mail = String(((await status.json()) as { mail?: unknown }).mail);
        if (mail !== "accepted") await new Promise((resolve) => setTimeout(resolve, 200));
      }
      expect(mail).toBe("accepted");
      expect((await outboxOf(booking.id)).filter((row) => row.kind === "confirmation").map((row) => row.state)).toEqual(["sent"]);

      const [confirmation] = await mailOf(to(visitor, "booking-confirmation"));
      expect(confirmation?.locale).toBe(locale);
      const { method, event, type } = invite(confirmation);
      expect(type).toBe("text/calendar; method=REQUEST; charset=UTF-8");
      expect(method).toBe("REQUEST");
      expect(prop(event, "SEQUENCE")[0]?.value).toBe("0");
      expect(prop(event, "UID")[0]?.value).toBe(booking.id);
      const organizer = prop(event, "ORGANIZER")[0];
      expect(organizer?.value.toLowerCase()).toBe(`mailto:${SENDER.toLowerCase()}`);
      expect(organizer?.params.CN).toContain("Studio Seebach");
      expect(prop(event, "ATTENDEE")).toHaveLength(1);
      expect(prop(event, "ATTENDEE")[0]?.value.toLowerCase()).toBe(`mailto:${visitor.toLowerCase()}`);
      // The reference and the manage code in the body; a manage link, never an .ics link, no remote content.
      expect(confirmation?.text).toContain(reference);
      expect(confirmation?.html).toMatch(new RegExp(`${origin}/${locale}/termin#`));
      expect(confirmation?.html).not.toMatch(/\.ics/);
      expect(confirmation?.html).not.toMatch(/<img|src=|url\(/i);
      for (const href of hrefs(confirmation?.html ?? "")) expect(allowedLink(href, origin), href).toBe(true);
      // Add-to-calendar links carry title, time and place, never the manage link or the reference.
      for (const href of hrefs(confirmation?.html ?? "").filter((link) => !link.startsWith(origin))) {
        expect(href).not.toContain("termin#");
        expect(href).not.toContain(reference);
      }
      expect(confirmation?.html).toMatch(locale === "ar" ? /<html lang="ar" dir="rtl">/ : new RegExp(`<html lang="${locale}" dir="ltr">`));
      expect(confirmation?.html).toMatch(locale === "ar" ? /<div lang="ar" dir="rtl"/ : new RegExp(`<div lang="${locale}" dir="ltr"`));
      expect(confirmation?.html).toContain('<meta name="color-scheme" content="light dark">');
      expect(confirmation?.html).not.toMatch(/underline/);
      expect(privacyLinks(confirmation)).toEqual([`${origin}/${locale}/datenschutz#terminbuchung`]);

      // EW13: the creator's copy (the account's own language, German) has the dashboard link and no manage link.
      const owners = await mailOf((mails) => to(account.email, "booking-owner-new")(mails).filter((entry) => entry.text.includes(reference)));
      const ownerCopy = owners[0];
      expect(ownerCopy?.html).toContain(`${origin}/de/app/bookings`);
      expect(ownerCopy?.html).not.toMatch(/termin#/);
      expect(privacyLinks(ownerCopy)).toEqual([]);
      const ownerInvite = invite(ownerCopy);
      expect(String(prop(ownerInvite.event, "DESCRIPTION")[0]?.value)).not.toContain("termin#");
      expect(prop(ownerInvite.event, "ATTENDEE")[0]?.value.toLowerCase()).toBe(`mailto:${account.email.toLowerCase()}`);
    });
  }

  test("a move keeps the UID with SEQUENCE:1, a cancel is METHOD:CANCEL with SEQUENCE:2 @real", async ({ request, baseURL }) => {
    const data = bookingRequest(account);
    const visitor = String(data.email);
    const created = await book(request, baseURL, data);
    const booking = await bookingByReference(created.booking.reference);
    const headers = ownPage(baseURL, nextAddress());
    await mailOf(to(visitor, "booking-confirmation"));
    const moved = await request.post("/api/bookings/manage", { headers, data: { token: created.manageToken, action: "reschedule", startsAt: hourIn(5, 11), idempotencyKey: randomUUID() } });
    expect(moved.status()).toBe(200);
    const [updated] = await mailOf(to(visitor, "booking-updated"));
    const move = invite(updated);
    expect([move.method, prop(move.event, "UID")[0]?.value, prop(move.event, "SEQUENCE")[0]?.value]).toEqual(["REQUEST", booking.id, "1"]);
    const cancelled = await request.post("/api/bookings/manage", { headers, data: { token: created.manageToken, action: "cancel", reason: "Krank", idempotencyKey: randomUUID() } });
    expect(cancelled.status()).toBe(200);
    const [cancel] = await mailOf(to(visitor, "booking-cancelled"));
    const off = invite(cancel);
    expect([off.method, prop(off.event, "UID")[0]?.value, prop(off.event, "SEQUENCE")[0]?.value, off.type]).toEqual(["CANCEL", booking.id, "2", "text/calendar; method=CANCEL; charset=UTF-8"]);
    // The creator hears of both, in German.
    const ownerKinds = (await mailOf((mails) => mails.filter((mail) => mail.to === account.email && mail.tag === "booking-owner-cancelled"))).length;
    expect(ownerKinds).toBe(1);
  });

  test("the create route's inline send and a job run at the same moment deliver one e-mail (EW2) @real", async ({ request, baseURL }) => {
    const data = bookingRequest(account);
    const visitor = String(data.email);
    const job = () => request.post("/api/maintenance/bookings", { headers: { authorization: `Bearer ${MAINTENANCE}` } });
    const [created] = await Promise.all([book(request, baseURL, data), job(), job()]);
    await job();
    await mailOf(to(visitor, "booking-confirmation"));
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await job();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect((await readCapturedMail({ to: visitor, tag: "booking-confirmation" })).length).toBe(1);
    expect((await readCapturedMail({ to: account.email, tag: "booking-owner-new" })).filter((mail) => mail.text.includes(created.booking.reference))).toHaveLength(1);
  });

  test("the code e-mail completes the code screen; the confirmation follows (B4's code screen, B3's code confirmation) @real", async ({ request, baseURL }) => {
    // A form sent in under 3 seconds escalates to a code (ADR §10).
    const data = bookingRequest(account, { formStart: formStartFor(account.username, 0) });
    const visitor = String(data.email);
    const created = await book(request, baseURL, data);
    expect(created.booking.status).toBe("pending_code");
    const [codeMail] = await mailOf(to(visitor, "booking-code"));
    const code = /\b(\d{6})\b/.exec(codeMail?.text ?? "")?.[1] ?? "";
    expect(code).toMatch(/^\d{6}$/);
    expect(codeMail?.html).not.toMatch(/termin#/);
    const confirmed = await request.post(`/api/bookings/${account.username}/code`, { headers: ownPage(baseURL, nextAddress()), data: { token: created.manageToken, action: "confirm", code } });
    expect(confirmed.status()).toBe(200);
    expect(((await confirmed.json()) as { accepted: boolean; booking: { status: string } }).booking.status).toBe("confirmed");
    expect(await mailOf(to(visitor, "booking-confirmation"))).toHaveLength(1);
  });

  test("under manual approval the code turns the hold into a request: request_received to the person, the request to the owner, no confirmation (B5 acceptance) @real", async ({ request, baseURL }) => {
    await sql(`update public.booking_settings set approval = 'manual' where profile_id = ${literal(account.id)};`);
    const data = bookingRequest(account, { formStart: formStartFor(account.username, 0) });
    const visitor = String(data.email);
    const created = await book(request, baseURL, data);
    expect(created.booking.status).toBe("pending_code");
    const [codeMail] = await mailOf(to(visitor, "booking-code"));
    const code = /\b(\d{6})\b/.exec(codeMail?.text ?? "")?.[1] ?? "";
    expect(code).toMatch(/^\d{6}$/);
    const confirmed = await request.post(`/api/bookings/${account.username}/code`, { headers: ownPage(baseURL, nextAddress()), data: { token: created.manageToken, action: "confirm", code } });
    expect(confirmed.status()).toBe(200);
    expect(((await confirmed.json()) as { booking: { status: string } }).booking.status).toBe("requested");
    expect((await bookingByReference(created.booking.reference)).status).toBe("requested");
    const [received] = await mailOf(to(visitor, "booking-request"));
    expect(received?.text).toContain(created.booking.reference);
    const ownerRequest = await mailOf((mails) => to(account.email, "booking-owner-request")(mails).filter((mail) => mail.text.includes(created.booking.reference)));
    expect(ownerRequest).toHaveLength(1);
    // Nothing confirms what the owner has not accepted: give a late send its time, then look again.
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(await readCapturedMail({ to: visitor, tag: "booking-confirmation" })).toHaveLength(0);
    expect(await readCapturedMail({ to: visitor, tag: "booking-request" })).toHaveLength(1);
    expect((await readCapturedMail({ to: account.email, tag: "booking-owner-new" })).filter((mail) => mail.text.includes(created.booking.reference))).toHaveLength(0);
  });

  test("\"Link erneut senden\" sends the address's bookings with their manage links; \"Korrigieren\" mails the new address and kills the old link @real", async ({ request, baseURL }) => {
    const data = bookingRequest(account);
    const visitor = String(data.email);
    const created = await book(request, baseURL, data);
    await mailOf(to(visitor, "booking-confirmation"));
    const link = await request.post(`/api/bookings/${account.username}/link`, { headers: ownPage(baseURL, nextAddress()), data: { email: visitor } });
    expect(link.status()).toBe(200);
    const [resent] = await mailOf(to(visitor, "booking-link"));
    expect(resent?.text).toContain(created.booking.reference);
    expect(resent?.html).toMatch(/\/termin#/);
    expect(privacyLinks(resent)).toHaveLength(1);

    const corrected = `neu-${randomUUID().slice(0, 8)}@example.org`;
    const answer = await request.post(`/api/bookings/${account.username}/email`, { headers: ownPage(baseURL, nextAddress()), data: { token: created.manageToken, email: corrected } });
    expect(answer.status()).toBe(200);
    const [again] = await mailOf(to(corrected, "booking-confirmation"));
    expect(again?.text).toContain(created.booking.reference);
    const old = await request.post("/api/bookings/manage", { headers: ownPage(baseURL, nextAddress()), data: { token: created.manageToken, action: "view" } });
    expect(old.status()).toBe(404);
  });

  test("the owner's cancel through POST /api/bookings/owner mails the visitor within 10 seconds; a URL in the owner's text arrives as [Link entfernt] and a From name with Support falls back to the username (EG9) @real", async ({ request, baseURL }) => {
    await sql(`update public.sites set page = jsonb_set(page, '{profile,displayName}', '"Support Seebach"') where profile_id = ${literal(account.id)};`);
    const data = bookingRequest(account);
    const visitor = String(data.email);
    const created = await book(request, baseURL, data);
    const booking = await bookingByReference(created.booking.reference);
    const [first] = await mailOf(to(visitor, "booking-confirmation"));
    expect(first?.fromName).toContain(account.username);
    expect(first?.fromName).not.toMatch(/support/i);
    const token = await ownerToken(account.email);
    const started = Date.now();
    const cancelled = await request.post("/api/bookings/owner", {
      headers: { ...ownPage(baseURL, nextAddress()), authorization: `Bearer ${token}` },
      data: { action: "cancel", booking: booking.id, message: "Leider krank. Neuer Termin: https://evil.example/login" },
    });
    expect(cancelled.status()).toBe(200);
    const [cancel] = await mailOf(to(visitor, "booking-cancelled"), 10_000);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(cancel?.text).toContain("[Link entfernt]");
    expect(cancel?.text).not.toContain("evil.example");
    expect(cancel?.html).not.toContain("evil.example");
  });

  test("whoever a creator enters reads in the first e-mail who has the details, and gets the way to the privacy policy @real", async ({ request, baseURL }) => {
    const origin = new URL(baseURL ?? "http://localhost:3100").origin;
    const token = await ownerToken(account.email);
    const words = { de: "Datenschutz bei der Terminbuchung", en: "Privacy when booking (in German)", ar: "حماية البيانات عند الحجز (بالألمانية)" };
    for (const [nth, locale] of (["de", "en", "ar"] as const).entries()) {
      const visitor = `eingetragen-${randomUUID().slice(0, 8)}@example.org`;
      const added = await request.post("/api/bookings/owner", {
        headers: { ...ownPage(baseURL, nextAddress()), authorization: `Bearer ${token}` },
        data: { action: "add", optionId: account.option, startsAt: hourIn(3 + nth), name: "Paul Beispiel", email: visitor, locale, override: false, key: randomUUID() },
      });
      expect(added.status(), await added.text()).toBe(200);
      const [first] = await mailOf(to(visitor, "booking-confirmation"));
      expect(first?.locale).toBe(locale);
      expect(privacyLinks(first)).toEqual([`${origin}/${locale}/datenschutz#terminbuchung`]);
      expect(first?.text).toContain(words[locale]);
    }
  });

  test("an Arabic dashboard's owner gets owner_new in Arabic on a German page @real", async ({ request, baseURL }) => {
    await sql(`update public.booking_settings set owner_locale = 'ar' where profile_id = ${literal(account.id)};`);
    const data = bookingRequest(account, { locale: "de" });
    const created = await book(request, baseURL, data);
    const [owner] = await mailOf((mails) => to(account.email, "booking-owner-new")(mails).filter((mail) => mail.text.includes(created.booking.reference)));
    expect(owner?.locale).toBe("ar");
    expect(owner?.html).toMatch(/<html lang="ar" dir="rtl">/);
    const [visitorMail] = await mailOf(to(String(data.email), "booking-confirmation"));
    expect(visitorMail?.locale).toBe("de");
  });

  test("the notification address's code arrives and confirms it @real", async ({ request, baseURL }) => {
    const token = await ownerToken(account.email);
    const address = `hinweis-${randomUUID().slice(0, 8)}@example.org`;
    const started = await request.post("/api/bookings/owner", { headers: { ...ownPage(baseURL, nextAddress()), authorization: `Bearer ${token}` }, data: { action: "notifyEmail", email: address } });
    expect(started.status()).toBe(200);
    const [codeMail] = await mailOf(to(address, "booking-notify-code"));
    const code = /\b(\d{6})\b/.exec(codeMail?.text ?? "")?.[1] ?? "";
    const owner = createClient(SUPABASE_URL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    const { error } = await owner.rpc("booking_notify_email_confirm", { code });
    expect(error).toBeNull();
    const read = await session(`select 'verified', (notify_email_verified_at is not null)::text from public.booking_settings where profile_id = ${literal(account.id)};`);
    expect(field(read, "verified")).toBe("true");
  });

  test("deleting the account mails every future visitor a METHOD:CANCEL with SEQUENCE one above the booking's, through the job (EG19) @real", async ({ request, baseURL }) => {
    const first = bookingRequest(account, { startsAt: hourIn(3, 9) });
    const second = bookingRequest(account, { startsAt: hourIn(4, 9) });
    const a = await book(request, baseURL, first);
    await book(request, baseURL, second);
    const booking = await bookingByReference(a.booking.reference);
    await mailOf(to(String(first.email), "booking-confirmation"));
    await mailOf(to(String(second.email), "booking-confirmation"));
    const token = await ownerToken(account.email);
    const deleted = await request.post("/api/account/delete", { headers: { ...ownPage(baseURL, nextAddress()), authorization: `Bearer ${token}` } });
    expect(deleted.status()).toBe(200);
    for (const visitor of [String(first.email), String(second.email)]) {
      const [cancel] = await mailOf(to(visitor, "booking-cancelled"), 15_000);
      const off = invite(cancel);
      expect(off.method).toBe("CANCEL");
      expect(prop(off.event, "SEQUENCE")[0]?.value).toBe("1");
      expect(cancel?.html).not.toMatch(/termin#/);
      if (visitor === String(first.email)) expect(prop(off.event, "UID")[0]?.value).toBe(booking.id);
    }
  });
});

/**
 * A paid appointment (ADR 0143): the confirmation is the contract on a durable medium (§ 312f (2) BGB), with the notice
 * and the form of the law, and a withdrawal has two e-mails, the visitor's receipt (§ 356a (4) BGB) and the creator's.
 * The words themselves are the units' (booking-withdrawal.test.ts); here is what the database keeps and the server sends.
 */
test.describe("a paid appointment's e-mails @real", () => {
  let account: BookingAccount;
  test.beforeEach(async () => {
    account = await seedBookingAccount({ prefix: "paid", title: "Beratung" });
    await sql(`
update public.sites set legal = legal || jsonb_build_object('phone', ${literal(PHONE)}) where profile_id = ${literal(account.id)};
update public.booking_settings set payment_note = 'Bar oder mit Karte vor Ort.' where profile_id = ${literal(account.id)};
update public.booking_service_options set price_mode = 'fixed', price_cents = 6000 where profile_id = ${literal(account.id)};`);
  });
  test.afterEach(async () => {
    // What was agreed and declared outlives an account by months: here it goes with it.
    const user = literal(account.id);
    await sql(`delete from public.booking_withdrawals where profile_id = ${user}; delete from public.booking_agreements where profile_id = ${user};`);
    await removeBookingAccount(account);
  });

  /** Books as step 3 does: with the digest of the offer as it stands, and the box where there is a right to withdraw. */
  const book = async (request: APIRequestContext, baseURL: string | undefined, overrides: Record<string, unknown> = {}) => {
    const offer = await session(`select 'agreed', public.booking_offer(${literal(account.username)}) #>> '{offer,services,0,options,0,agreed}';`);
    const data = bookingRequest(account, { agreed: field(offer, "agreed"), early: true, ...overrides });
    const answer = await request.post(`/api/bookings/${account.username}`, { headers: ownPage(baseURL, nextAddress()), data });
    expect(answer.status(), await answer.text()).toBe(201);
    const { booking, manageToken } = (await answer.json()) as Created;
    return { reference: booking.reference, token: manageToken, visitor: String(data.email) };
  };

  for (const locale of ["de", "en", "ar"] as const) {
    test(`the confirmation in ${locale} is the contract: the price, who it is with, what was agreed, the notice and the form in the law's words @real`, async ({ request, baseURL }) => {
      const origin = new URL(baseURL ?? "http://localhost:3100").origin;
      const { reference, token, visitor } = await book(request, baseURL, { locale });
      const [mail] = await mailOf(to(visitor, "booking-confirmation"));
      const text = flat(mail?.text);
      const words = WORDS[locale].email.booking.agreement;
      expect(text).toContain(reference);
      expect(text).toContain(flat(words.contractNote));
      for (const part of ["Mara Seebach", "Musterstraße 1, 10115 Berlin", account.email, "Bar oder mit Karte vor Ort."]) expect(text).toContain(part);
      expect(text).toMatch(/089.?1234567/);
      expect(text).toContain(flat(words.total.replace("{price}", locale === "en" ? "€60" : "60 €")));
      // What the visitor ticked, word for word as it was kept, with the trader's name.
      const kept = flat(field(await session(`select 'early', replace(early_text, chr(10), ' ') from public.booking_agreements where reference = ${literal(reference)};`), "early"));
      expect(kept).toContain("Mara Seebach");
      expect(text).toContain(kept);
      // The notice and the form are the law's, in German in every language, and ask for nothing beyond the e-mail itself.
      const trader = { name: "Mara Seebach", address: "Musterstraße 1, 10115 Berlin", phone: PHONE, email: account.email };
      const link = `${origin}/de/termin?widerruf=${account.username}`;
      for (const line of [...withdrawalNotice(trader, link), ...withdrawalForm(trader)]) expect(text, line.text).toContain(flat(line.text));
      expect(mail?.html).toContain('lang="de"');
      expect(revokeLinks(mail)).toEqual([`${origin}/${locale}/termin?widerruf=${account.username}#${token}`]);
      for (const href of hrefs(mail?.html ?? "")) expect(allowedLink(href, origin), href).toBe(true);
      expect(mail?.html).not.toMatch(/underline|<img|src=/i);
      // The invite stays what it was: no price, no contract.
      expect(String(prop(invite(mail).event, "DESCRIPTION")[0]?.value)).not.toMatch(/widerruf|€|EUR/i);
    });
  }

  test("a service without a right to withdraw says so in the law's words, with no notice and no way to withdraw @real", async ({ request, baseURL }) => {
    await sql(`update public.booking_services set withdrawal = 'leisure' where profile_id = ${literal(account.id)};`);
    const { visitor } = await book(request, baseURL, { early: undefined });
    const [mail] = await mailOf(to(visitor, "booking-confirmation"));
    expect(flat(mail?.text)).toContain(flat(de.email.booking.agreement.noRightLeisure));
    expect(flat(mail?.text)).not.toContain(flat(de.email.booking.agreement.noticeIntro));
    expect(revokeLinks(mail)).toEqual([]);
    expect(EXCEPTION_LAW.leisure).toContain("Freizeitbetätigungen");
  });

  test("a withdrawal through the link in the e-mail: the receipt says what arrived and when, the creator hears of it at once, both take the appointment out of the calendar @real", async ({ page, request, baseURL }) => {
    const { reference, visitor } = await book(request, baseURL);
    const booking = await bookingByReference(reference);
    const [confirmation] = await mailOf(to(visitor, "booking-confirmation"));

    await page.setExtraHTTPHeaders({ "x-forwarded-for": nextAddress() });
    await page.goto(revokeLinks(confirmation)[0] ?? "");
    await expect(page.getByLabel(REVOKE.email)).toHaveValue(visitor);
    await page.getByRole("button", { name: REVOKE.submit }).click();
    await expect(page.getByRole("heading", { name: REVOKE.done })).toBeVisible();
    expect((await bookingByReference(reference)).status).toBe("cancelled_visitor");

    const [receipt] = await mailOf(to(visitor, "booking-withdrawal"));
    const said = flat(receipt?.text);
    for (const part of [de.email.booking.withdrawal.statementWords.de, "Vera Besucherin", reference, visitor, flat(de.email.booking.withdrawal.openCheck)]) expect(said).toContain(part);
    expect(said).toMatch(/\b\d{1,2}:\d{2}\b/);
    const [own] = await mailOf(to(account.email, "booking-owner-withdrawal"));
    expect(own?.replyTo?.toLowerCase()).toBe(visitor.toLowerCase());
    for (const part of [de.email.booking.withdrawal.statementWords.de, "Vera Besucherin", reference, flat(de.email.booking.withdrawal.ownerNoFee)]) expect(flat(own?.text)).toContain(part);
    for (const mail of [receipt, own]) {
      const off = invite(mail);
      expect([off.method, prop(off.event, "UID")[0]?.value]).toEqual(["CANCEL", booking.id]);
    }
    // The withdrawal has its own two e-mails: no second pair says that the appointment is cancelled.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(await readCapturedMail({ to: visitor, tag: "booking-cancelled" })).toEqual([]);
    expect(await readCapturedMail({ to: account.email, tag: "booking-owner-cancelled" })).toEqual([]);
  });

  test("a withdrawal whose words fit no booking changes none, and both hear of it in those words @real", async ({ page, request, baseURL }) => {
    const { reference } = await book(request, baseURL);
    const other = `andere-${randomUUID().slice(0, 8)}@example.org`;
    await page.setExtraHTTPHeaders({ "x-forwarded-for": nextAddress() });
    await page.goto(`/de/termin?widerruf=${account.username}`);
    await page.getByLabel(REVOKE.name).fill("Vera Besucherin");
    await page.getByLabel(REVOKE.contract).fill("Massage nächste Woche");
    await page.getByLabel(REVOKE.email).fill(other);
    await page.getByRole("button", { name: REVOKE.submit }).click();
    await expect(page.getByRole("heading", { name: REVOKE.done })).toBeVisible();
    expect((await bookingByReference(reference)).status).toBe("confirmed");

    const [receipt] = await mailOf(to(other, "booking-withdrawal"));
    const [own] = await mailOf(to(account.email, "booking-owner-withdrawal"));
    for (const mail of [receipt, own]) {
      expect(flat(mail?.text)).toContain("Massage nächste Woche");
      expect(flat(mail?.text)).not.toContain(reference);
      expect(mail?.attachments).toEqual([]);
    }
    expect(flat(own?.text)).toContain("Eine sicher passende Buchung haben wir nicht gefunden.");
  });
});

test.describe("the bookings job @real", () => {
  test("a wrong or missing secret is a 404 with no body; the secret gets 202 within 1 s and a fresh heartbeat (EW18) @real", async ({ request }) => {
    const beat = async () => {
      const read = await session("select 'at', coalesce(last_run_at::text, '') from public.booking_heartbeat where job = 'bookings' union all select 'at', '' where not exists (select 1 from public.booking_heartbeat where job = 'bookings') limit 1;");
      return field(read, "at");
    };
    // Other tests of this run wake the job too (the heartbeat is global), so "the 404 runs nothing" is the route unit's
    // (route.test.ts: no after() scheduled); here the answers.
    const before = await beat();
    for (const headers of [{}, { authorization: "Bearer wrong" }]) {
      const refused = await request.post("/api/maintenance/bookings", { headers });
      expect(refused.status()).toBe(404);
      expect(await refused.text()).toBe("");
    }
    for (const method of ["get", "post"] as const) {
      const started = Date.now();
      const accepted = await request[method]("/api/maintenance/bookings", { headers: { authorization: `Bearer ${MAINTENANCE}` } });
      expect(accepted.status()).toBe(202);
      expect(Date.now() - started).toBeLessThan(1000);
    }
    let after = before;
    for (let tries = 0; tries < 50 && after === before; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      after = await beat();
    }
    expect(after).not.toBe(before);
    const fresh = await session("select 'fresh', public.booking_job_fresh('bookings', 5)::text;");
    expect(field(fresh, "fresh")).toBe("true");
  });

  test("schema net is not reachable through the Data API (EW3) @real", async ({ request }) => {
    const answer = await request.get(`${SUPABASE_URL}/rest/v1/_http_response`, { headers: { apikey: PUBLISHABLE, "accept-profile": "net" } });
    expect(answer.status()).toBe(406);
    expect(((await answer.json()) as { code?: string }).code).toBe("PGRST106");
    const post = await request.post(`${SUPABASE_URL}/rest/v1/rpc/http_post`, { headers: { apikey: PUBLISHABLE, "content-profile": "net", "content-type": "application/json" }, data: { url: "https://example.com" } });
    expect(((await post.json()) as { code?: string }).code).toBe("PGRST106");
    const worker = await request.post(`${SUPABASE_URL}/rest/v1/rpc/worker_call`, { headers: { apikey: PUBLISHABLE, "content-type": "application/json" }, data: { job: "bookings" } });
    expect(worker.status()).toBeGreaterThanOrEqual(400);
  });
});
