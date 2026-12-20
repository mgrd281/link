import { createHmac, hkdfSync, randomInt, randomUUID } from "node:crypto";

import type { Page } from "@linkyo/blocks";
import { expect } from "@playwright/test";

import { field, literal, session } from "./db";
import { seedPage } from "./real";

/**
 * Helpers for the booking specs against the local stack (ADR 0110, plan phase B3): accounts seeded in SQL, as
 * supabase/tests/bookings.test.sql and e2e/bookings-db-real.spec.ts do, the flag as the build has it, and what the
 * booking form sends. The e2e server and this runner share one environment, so the runner knows the flag and the
 * booking secret the server was started with (the CI job sets both at the job's level).
 */

/** The build and this run have bookings on (`NEXT_PUBLIC_BOOKINGS=1`, inlined into the build). */
export const bookingsOn = process.env.NEXT_PUBLIC_BOOKINGS === "1";

const SECRET = process.env.BOOKING_TOKEN_SECRET ?? "";
/** The run knows the server's booking secret (a form start can only be signed with it). */
export const bookingSecretKnown = Buffer.byteLength(SECRET, "utf8") >= 32;

export interface BookingAccount {
  id: string;
  username: string;
  /** The owner's address (legal notice and account). */
  email: string;
  /** The one service's one option. */
  option: string;
}

export interface SeedOptions {
  /** The username's prefix (a random part follows). */
  prefix?: string;
  /** The option's length. */
  minutes?: number;
  /** "auto" confirms each booking at once; "manual" makes it a request. */
  approval?: "auto" | "manual";
  /** The page's blocks besides one link (a project renamed from "termin", an events block). */
  blocks?: readonly Record<string, unknown>[];
}

/**
 * An account whose page is public and whose bookings are open around the clock on every day (Europe/Berlin, no notice,
 * 60 days ahead), with one service of one free studio option.
 */
export async function seedBookingAccount({ prefix = "bk", minutes = 60, approval = "auto", blocks = [] }: SeedOptions = {}): Promise<BookingAccount> {
  const id = randomUUID();
  const username = `${prefix}-${id.slice(0, 8)}`;
  const email = `${username}@example.com`;
  const user = literal(id);
  // A page the renderer shows (a valid profile), with one link and the given blocks.
  const page = seedPage(username, "de", { displayName: "Studio Seebach" }, [
    { id: "web", type: "link", visible: true, highlight: false, title: "Web", url: "https://example.com/seebach" },
    ...(blocks as Page["blocks"]),
  ]);
  const seeded = await session(`
begin;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at,
    email_confirmed_at)
  values (${user}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', ${literal(email)},
    jsonb_build_object('username', ${literal(username)}, 'locale', 'de'), '{}', now(), now(), now());
insert into public.sites (profile_id, onboarded, theme, page, legal)
  values (${user}, true, '{}', ${literal(JSON.stringify(page))}::jsonb,
    jsonb_build_object('name', 'Mara Seebach', 'address', 'Musterstraße 1, 10115 Berlin', 'email', ${literal(email)}));
insert into public.booking_settings (profile_id, enabled, approval, dpa_version, dpa_accepted_at, health_answer, min_notice_minutes)
  values (${user}, true, ${literal(approval)}, (select v.version from public.booking_dpa_versions v where v.published_at <= now()
    order by v.published_at desc, v.version desc limit 1), now(), 'no', 0);
insert into public.booking_places (profile_id, kind, label, detail) values (${user}, 'studio', 'Studio', 'Hauptstraße 2, 80331 München');
insert into public.booking_services (profile_id, title) values (${user}, 'Beratung');
insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode)
  select v.id, v.profile_id, ${String(minutes)}, p.id, 'free' from public.booking_services v
  join public.booking_places p on p.profile_id = v.profile_id where v.profile_id = ${user};
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute) select ${user}, d, 0, 1440 from generate_series(1, 7) d;
commit;
select 'option', so.id from public.booking_service_options so where so.profile_id = ${user};
select 'offer', public.booking_offer(${literal(username)}) -> 'offer' is not null;
`);
  expect(seeded.code, seeded.messages).toBe(0);
  expect(field(seeded, "offer"), "the seeded offer is open").toBe("t");
  return { id, username, email, option: field(seeded, "option") };
}

/** Deletes the account (the deletion trigger cancels its bookings) and the rows that outlive it. */
export async function removeBookingAccount(account: BookingAccount): Promise<void> {
  const user = literal(account.id);
  const removed = await session(`
delete from auth.users where id = ${user};
delete from public.booking_notifications where profile_id = ${user};
delete from public.booking_limits where profile_id = ${user};
`);
  expect(removed.code, removed.messages).toBe(0);
}

/** A purpose's subkey of the booking secret, as features/bookings/server/tokens.ts derives it (HKDF-SHA256). */
const subkey = (purpose: string) => Buffer.from(hkdfSync("sha256", SECRET, Buffer.alloc(0), `linkyo/bookings/${purpose}`, 32));

/**
 * The form start a booking form carries (`formStart` in server/tokens.ts, which a server-only module cannot share with
 * the runner): issued `ageMs` ago, signed for this creator. At least 3 seconds old, it says a person filled the form.
 */
export function formStartFor(username: string, ageMs = 5_000): string {
  const issued = Date.now() - ageMs;
  const mac = createHmac("sha256", subkey("form")).update(`form:${username.toLowerCase()}:${String(issued)}`).digest("base64url");
  return `${issued.toString(36)}.${mac}`;
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * The 10-character manage code of booking `id` at `version` (`manageCode` in server/tokens.ts, which a server-only
 * module cannot share with the runner): 50 bits of the `code` subkey's HMAC over `id:version`, in Crockford base32.
 * The e-mails print it (phase B5); here the runner makes it, as the server does, to use the code form of the manage route.
 */
export function manageCodeFor(id: string, version = 1): string {
  const digest = createHmac("sha256", subkey("code")).update(`${id.toLowerCase()}:${String(version)}`).digest();
  let bits = 0n;
  for (const byte of digest.subarray(0, 7)) bits = (bits << 8n) | BigInt(byte);
  bits >>= 6n;
  let code = "";
  for (let shift = 45; shift >= 0; shift -= 5) code += CROCKFORD.charAt(Number((bits >> BigInt(shift)) & 31n));
  return code;
}

/** The headers of a POST from the flow's own page (the booking routes refuse every other origin), from `ip`. */
export function ownPage(baseURL: string | undefined, ip?: string): Record<string, string> {
  const origin = new URL(baseURL ?? "http://localhost:3100").origin;
  return { origin, "sec-fetch-site": "same-origin", "content-type": "application/json", ...(ip === undefined ? {} : { "x-forwarded-for": ip }) };
}

/** A whole hour `days` days from now (UTC), as the create route takes it. */
export function hourIn(days: number, hour = 9): string {
  const day = new Date(Date.now() + days * 86_400_000);
  day.setUTCHours(hour, 0, 0, 0);
  return day.toISOString();
}

/** A booking request of the account's option: a person, a fresh key, the form start of a person. */
export function bookingRequest(account: BookingAccount, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const key = randomUUID();
  return {
    optionId: account.option,
    startsAt: hourIn(3),
    name: "Vera Besucherin",
    email: `besuch-${key.slice(0, 8)}@example.org`,
    locale: "de",
    timeZone: "Europe/Berlin",
    idempotencyKey: key,
    formStart: formStartFor(account.username),
    ...overrides,
  };
}

// Two random middle octets per runner process: the server's burst brakes and the database's per-address limits
// remember an address for minutes to a day, so neither a parallel worker nor an earlier run may reuse one.
const second = randomInt(0, 256);
const third = randomInt(0, 256);
let addresses = 0;

/** A client address of its own per call (10.x.y.z), so no two requests share a per-address limit. */
export function nextAddress(): string {
  addresses += 1;
  return `10.${String(second)}.${String((third + Math.floor(addresses / 250)) % 256)}.${String((addresses % 250) + 1)}`;
}

export interface OutboxRow {
  kind: string;
  recipient: string;
  state: string;
  /** Claimed by the request that wrote it, and the lease still runs. */
  claimed: boolean;
}

/** The booking's outbox rows, oldest first. */
export async function outboxOf(bookingId: string): Promise<OutboxRow[]> {
  const read = await session(`
select 'row', kind, recipient, state, (claim is not null and claimed_until > now())::text from public.booking_notifications
  where booking_id = ${literal(bookingId)} order by created_at, kind, recipient;
`);
  expect(read.code, read.messages).toBe(0);
  return read.rows
    .filter((line) => line.startsWith("row|"))
    .map((line) => {
      const [, kind = "", recipient = "", state = "", claimed = ""] = line.split("|");
      return { kind, recipient, state, claimed: claimed === "true" };
    });
}

/** The booking with this reference: its id, status, start and the visitor's zone ("" for null). */
export async function bookingByReference(reference: string): Promise<{ id: string; status: string; startsAt: string; zone: string }> {
  const read = await session(`
select 'id', id from public.bookings where reference = ${literal(reference)};
select 'status', status from public.bookings where reference = ${literal(reference)};
select 'starts', to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.bookings where reference = ${literal(reference)};
select 'zone', coalesce(visitor_time_zone, '') from public.bookings where reference = ${literal(reference)};
`);
  expect(read.code, read.messages).toBe(0);
  return { id: field(read, "id"), status: field(read, "status"), startsAt: field(read, "starts"), zone: field(read, "zone") };
}
