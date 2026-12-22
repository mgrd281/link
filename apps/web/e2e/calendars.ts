import type { APIRequestContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "../src/lib/supabase/database.types";

import { bookingRequest, nextAddress, ownPage, type BookingAccount } from "./bookings";
import { field, literal, session } from "./db";
import { expect, service, uniqueName } from "./real";

/**
 * Helpers for the specs of connected calendars with real accounts (ADR 0110 §13; plan phase B7): the calendars' local
 * stand-in (e2e/mocks/calendar.handler.mjs), the account's own functions as the signed-in owner, and the rows a read
 * leaves. The e2e server reads every calendar from the stand-in while BOOKING_CALENDAR_TEST_PORT names its port, so an
 * address keeps the shape of a real one and nothing leaves the machine.
 */

const PORT = process.env.MOCK_CALENDAR_PORT ?? "54396";
const MOCK = `http://127.0.0.1:${PORT}`;
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const MAINTENANCE_SECRET = process.env.MAINTENANCE_SECRET ?? "local-maint";

/** The run has the stand-in, and the server it started reads calendars there. */
export const calendarsMocked =
  process.env.E2E_MOCKS === "1" && process.env.BOOKING_CALENDAR_TEST_PORT === PORT;

const ZONE = "Europe/Berlin";
const MINUTE = 60_000;
const DAY = 86_400_000;

/** The Berlin date `days` days from now (YYYY-MM-DD). */
export const dayAhead = (days: number): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date(Date.now() + days * DAY));

// ── The stand-in ────────────────────────────────────────────────────────────────────────────────────────────────

export interface MockCalendar {
  /** Its name at the stand-in, one per test. */
  name: string;
  /** What a creator would paste. */
  url: string;
  host: string;
}

/** A calendar of this test alone, at an address of its own. Nothing is served there before `serveCalendar`. */
export function mockCalendar(prefix = "cal"): MockCalendar {
  const { username: name } = uniqueName(prefix);
  const host = `${name}.example.org`;
  return { name, host, url: `https://${host}/c/${name}.ics` };
}

async function control(path: string, init: RequestInit): Promise<Response> {
  const response = await fetch(`${MOCK}${path}`, init);
  expect(response.status, `${init.method ?? "GET"} ${path} at the calendars' stand-in`).toBe(200);
  return response;
}

/** An event's lines between BEGIN and END:VEVENT (its UID and DTSTAMP are added). */
export type EventLines = readonly string[];

/** An event from `from` to `to` ("HH:MM") in Berlin's wall clock time on `day`, as Google and Outlook write one. */
export const berlinEvent = (day: string, from: string, to: string, ...more: string[]): EventLines => {
  const wall = (time: string) => `${day.replaceAll("-", "")}T${time.replace(":", "")}00`;
  return [`DTSTART;TZID=${ZONE}:${wall(from)}`, `DTEND;TZID=${ZONE}:${wall(to)}`, ...more];
};

/** An event over the whole of `day`. */
export const allDayEvent = (day: string, ...more: string[]): EventLines => {
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  const date = (value: string) => value.replaceAll("-", "");
  return [`DTSTART;VALUE=DATE:${date(day)}`, `DTEND;VALUE=DATE:${date(next)}`, ...more];
};

/** Serves these events as the calendar from now on. An event that names no UID gets one. */
export async function serveCalendar({ name }: MockCalendar, ...events: EventLines[]): Promise<void> {
  const body = [
    "BEGIN:VCALENDAR",
    "PRODID:-//Example//Calendar//EN",
    "VERSION:2.0",
    ...events.flatMap((lines, index) => [
      "BEGIN:VEVENT",
      ...(lines.some((line) => line.startsWith("UID:")) ? [] : [`UID:${name}-${String(index)}@example.org`]),
      "DTSTAMP:20260101T000000Z",
      ...lines,
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  await control(`/c/${name}.ics`, { method: "PUT", body });
}

/** What the calendar answers from now on: a status, or nothing until it may go on (`hold`). */
export async function calendarMode(
  { name }: MockCalendar,
  mode: { status?: number; hold?: boolean },
): Promise<void> {
  await control(`/mode/${name}`, { method: "POST", body: JSON.stringify(mode) });
}

/** The reads the calendar has seen, and those it answered with a 304. */
export async function calendarReads({ name }: MockCalendar): Promise<{ count: number; notModified: number }> {
  return (await (await control(`/count/${name}`, {})).json()) as { count: number; notModified: number };
}

// ── The owner ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Runs a script that must succeed. */
export async function sql(script: string) {
  const run = await session(script);
  expect(run.code, run.messages).toBe(0);
  return run;
}

/**
 * An account seeded in SQL (e2e/bookings.ts) can sign in after this: Auth reads its token columns as text, so the ones
 * the seed leaves null become empty.
 */
export const letSignIn = (account: BookingAccount) =>
  sql(`
update auth.users set confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
  email_change_token_new = coalesce(email_change_token_new, ''), email_change_token_current = coalesce(email_change_token_current, ''),
  email_change = coalesce(email_change, ''), phone_change = coalesce(phone_change, ''), phone_change_token = coalesce(phone_change_token, ''),
  reauthentication_token = coalesce(reauthentication_token, '') where id = ${literal(account.id)};
`);

/** The database as the signed-in owner, with the publishable key, as the dashboard's client has it. */
export async function ownerClient(account: BookingAccount) {
  await letSignIn(account);
  const { data: link, error } = await service().auth.admin.generateLink({
    type: "magiclink",
    email: account.email,
  });
  if (error) throw new Error(`generateLink: ${error.message}`);
  const client = createClient<Database>(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const verified = await client.auth.verifyOtp({
    type: "magiclink",
    token_hash: link.properties.hashed_token,
  });
  if (verified.error || !verified.data.session) throw new Error(verified.error?.message ?? "no session");
  return client;
}
export type OwnerClient = Awaited<ReturnType<typeof ownerClient>>;

/** An owner function's answer; the test ends when it refused. */
export async function answered<T>(
  call: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<NonNullable<T>> {
  const { data, error } = await call;
  if (error || data === null || data === undefined) throw new Error(error?.message ?? "no answer");
  return data;
}

/** Adds the calendar through the owner's function (`webcal://`, as calendar apps hand it out); answers its id. */
export async function addCalendar(owner: OwnerClient, calendar: MockCalendar, label = ""): Promise<string> {
  const added = await answered(
    owner.rpc("booking_calendar_add", { url: calendar.url.replace("https:", "webcal:"), label }),
  );
  return (added as { id: string }).id;
}

/** Saves settings as the dashboard does: with the revision it last read. */
export async function saveSettings(
  owner: OwnerClient,
  account: BookingAccount,
  patch: Record<string, string | boolean>,
): Promise<void> {
  const { data, error } = await service()
    .from("booking_settings")
    .select("revision")
    .eq("profile_id", account.id)
    .single();
  if (error) throw new Error(error.message);
  await answered(owner.rpc("booking_settings_save", { patch, expected_revision: data.revision }));
}

// ── What a read leaves ──────────────────────────────────────────────────────────────────────────────────────────

/** The connection's row as the database keeps it, or null once it is removed. */
export async function connection(id: string) {
  const { data, error } = await service()
    .from("connections")
    .select("state, last_error, last_read_at, last_ok_at, events, etag, vault_secret_id")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`connections: ${error.message}`);
  return data;
}

/** The connection's busy times, oldest first: the row's id (a new one for each full read), the span and whether it is a whole day. */
export async function busyRows(id: string) {
  const { data, error } = await service()
    .from("booking_busy")
    .select("id, span, all_day")
    .eq("connection_id", id)
    .order("id");
  if (error) throw new Error(`booking_busy: ${error.message}`);
  return data;
}

/** Sets a calendar's last attempt, and with `okMinutes` its last good read, so many minutes back. */
export async function ageCalendar(id: string, readMinutes: number, okMinutes = readMinutes): Promise<void> {
  const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();
  const { error } = await service()
    .from("connections")
    .update({ last_read_at: ago(readMinutes), last_ok_at: ago(okMinutes) })
    .eq("id", id);
  if (error) throw new Error(`connections: ${error.message}`);
}

const attempts = async (id: string) => Date.parse((await connection(id))?.last_read_at ?? "") || 0;

/**
 * One run of the job over this calendar (POST /api/maintenance/booking-calendars): it answers before it reads anything,
 * so this waits until the calendar's attempt has begun and its claim is over. Another worker's run may have read it
 * first; it would have done the same.
 */
export async function runCalendarJob(request: APIRequestContext, id: string): Promise<void> {
  const before = await attempts(id);
  const response = await request.post("/api/maintenance/booking-calendars", {
    headers: { authorization: `Bearer ${MAINTENANCE_SECRET}` },
  });
  expect(response.status()).toBe(202);
  expect(await response.json()).toEqual({ ok: true, accepted: true });
  await expect
    .poll(
      async () => {
        const { data } = await service()
          .from("connections")
          .select("last_read_at, claim")
          .eq("id", id)
          .single();
        return data !== null && data.claim === null && (Date.parse(data.last_read_at ?? "") || 0) > before;
      },
      { message: "the job read the calendar", timeout: 20_000 },
    )
    .toBe(true);
}

export interface SlotDay {
  day: string;
  state: "open" | "full" | "closed";
  /** The times offered, in the creator's wall clock ("08:45"). */
  times: string[];
}

/** The account's offered times for `days` days from `from`, as the flow asks for them. */
export async function offeredTimes(
  request: APIRequestContext,
  account: BookingAccount,
  from: string,
  days = 1,
): Promise<SlotDay[]> {
  const response = await request.get(
    `/api/bookings/${account.username}/slots?option=${account.option}&from=${from}&days=${String(days)}`,
    { headers: { "x-forwarded-for": nextAddress() } },
  );
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    days: { day: string; state: SlotDay["state"]; slots: { label: string }[] }[];
  };
  return body.days.map(({ day, state, slots }) => ({ day, state, times: slots.map((slot) => slot.label) }));
}

/** A visitor's booking on `day` at `time` ("HH:MM") in Berlin, through the booking route. */
export async function book(
  request: APIRequestContext,
  baseURL: string | undefined,
  account: BookingAccount,
  day: string,
  time: string,
  overrides: Record<string, unknown> = {},
) {
  const at = await sql(
    `select 'at', to_char((${literal(`${day} ${time}`)}::timestamp at time zone ${literal(ZONE)}) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS".000Z"');`,
  );
  const data = bookingRequest(account, { startsAt: field(at, "at"), ...overrides });
  const response = await request.post(`/api/bookings/${account.username}`, {
    headers: ownPage(baseURL, nextAddress()),
    data,
  });
  return { response, data };
}
