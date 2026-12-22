import type { APIRequestContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { field, literal, session } from "./db";
import { bookingsOn, removeBookingAccount, seedBookingAccount, type BookingAccount } from "./bookings";
import { createRealAccount, expect, realEnabled, service, test, uniqueName } from "./real";

/**
 * Three numbers against the local stack (plan phases B3 and B7):
 *
 * - The slot API answers 7 days of a 30-minute option with 200 bookings in range at p95 ≤ 300 ms (bookings on).
 * - The same with three connected calendars of 1,500 busy times each on top (ADR 0110 §24): p95 ≤ 300 ms as well.
 * - `/api/account/delete` answers within 1 s for an account with 500 future bookings, every one already mailed to its
 *   visitor: the database trigger queues the 500 cancellations, and the route sends nothing itself (EG19).
 *
 * The bookings are written straight into the table (one statement), as the database would hold them.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/**
 * `count` confirmed bookings of `minutes` each, back to back from 00:00 UTC `days` days from today, each with a visitor
 * address, written in one statement.
 */
const bookings = (profile: string, count: number, minutes: number, option: string | null, days: number) => `
insert into public.bookings (reference, profile_id, option_id, service_title, minutes, price_mode, currency, place_kind,
    place_label, starts_at, ends_at, status, source, visitor_name, visitor_email, visitor_locale, idempotency_key,
    request_hash, confirmed_at)
  select public.booking_reference_new(), ${literal(profile)}, ${option === null ? "null" : literal(option)}, 'Beratung',
    ${String(minutes)}, 'free', 'EUR', 'studio', 'Studio', t, t + make_interval(mins => ${String(minutes)}), 'confirmed',
    'visitor', 'Gast ' || n, 'gast' || n || '@example.org', 'de', gen_random_uuid(),
    encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), now()
  from generate_series(0, ${String(count - 1)}) n,
    lateral (select date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + make_interval(days => ${String(days)})
      + n * make_interval(mins => ${String(minutes)}) as t) x;`;

/** The busy times of each connected calendar below. */
const CALENDAR_SPANS = 1500;
/**
 * Three connected calendars of CALENDAR_SPANS busy times each, just read (so no slot read schedules another), written as the job
 * leaves them. Each holds five minutes of every hour for 62 days, from 00:00 UTC tomorrow: the first calendar's start on
 * the hour, the second's ten and the third's twenty minutes later. So the first half of every hour is busy and the
 * second is not. One busy time in twenty counts as a whole day.
 */
const calendars = (profile: string) => `
insert into public.connections (profile_id, provider, vault_secret_id, label, host, url_hash, state, last_read_at, last_ok_at,
    window_end, read_zone, events)
  select ${literal(profile)}, 'ics', vault.create_secret('https://k' || k || '.example.org/c/last.ics', 'calendar-load:' || gen_random_uuid()),
    'Kalender ' || k, 'k' || k || '.example.org', encode(sha256(convert_to(k || gen_random_uuid()::text, 'UTF8')), 'hex'),
    'ok', now(), now(), now() + interval '70 days', 'Europe/Berlin', ${String(CALENDAR_SPANS)}
  from generate_series(0, 2) k;
insert into public.booking_busy (profile_id, connection_id, span, all_day)
  select c.profile_id, c.id, tstzrange(x.t, x.t + interval '5 minutes', '[)'), n % 20 = 19
  from public.connections c, generate_series(0, ${String(CALENDAR_SPANS - 1)}) n,
    lateral (select date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + interval '1 day'
      + make_interval(mins => n * 60 + right(c.label, 1)::integer * 10) as t) x
  where c.profile_id = ${literal(profile)};`;

/** The value below which `share` of the sorted samples fall (nearest rank). */
function percentile(samples: readonly number[], share: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)] ?? Number.NaN;
}

/** 40 slot reads after a warm-up of two: how many free times the last one held, and the samples in milliseconds. */
async function measure(freeTimes: () => Promise<number>): Promise<{ free: number; samples: number[] }> {
  for (let round = 0; round < 2; round += 1) await freeTimes();
  const samples: number[] = [];
  let free = 0;
  for (let round = 0; round < 40; round += 1) {
    const started = performance.now();
    free = await freeTimes();
    samples.push(performance.now() - started);
  }
  return { free, samples };
}

/** "p50 12.3 ms, p95 45.6 ms, max 78.9 ms (40 calls)". */
const summary = (samples: readonly number[]) =>
  `p50 ${percentile(samples, 0.5).toFixed(1)} ms, p95 ${percentile(samples, 0.95).toFixed(1)} ms, max ${Math.max(...samples).toFixed(1)} ms (${String(samples.length)} calls)`;

/** How many times the account's option is offered in the 7 days from `from`. */
const freeTimesOf = (request: APIRequestContext, account: BookingAccount, from: string) => async (): Promise<number> => {
  const response = await request.get(`/api/bookings/${account.username}/slots?option=${account.option}&from=${from}&days=7`);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { days: { slots: unknown[] }[] };
  return body.days.reduce((sum, day) => sum + day.slots.length, 0);
};

/**
 * Two days ahead in UTC is never today in the creator's zone (Europe/Berlin), so no time of the range passes while a
 * test runs; the seeded bookings start at its 00:00 UTC.
 */
const rangeStart = () => new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);

test("the slot API answers 7 days with 200 bookings in range at p95 ≤ 300 ms @real", async ({ request }) => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
  const account = await seedBookingAccount({ prefix: "bk-p95", minutes: 30 });
  try {
    const freeTimes = freeTimesOf(request, account, rangeStart());
    // Every half hour of the 7 days is free before the bookings (a day of 23 or 25 hours included).
    const open = await freeTimes();
    // The bookings fill 100 hours of the 7 days.
    const seeded = await session(`${bookings(account.id, 200, 30, account.option, 2)}
select 'n', count(*) from public.bookings where profile_id = ${literal(account.id)};`);
    expect(seeded.code, seeded.messages).toBe(0);
    expect(field(seeded, "n")).toBe("200");
    const { free, samples } = await measure(freeTimes);
    console.warn(`[bookings] slots for 7 days with 200 bookings: ${summary(samples)}; ${String(open)} free times before, ${String(free)} after`);
    // Each booking takes exactly one half hour of the range.
    expect(free).toBe(open - 200);
    expect(percentile(samples, 0.95)).toBeLessThanOrEqual(300);
  } finally {
    await removeBookingAccount(account);
  }
});

test("the slot API answers 7 days with 200 bookings in range and three connected calendars at p95 ≤ 300 ms @real", async ({ request }) => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
  const account = await seedBookingAccount({ prefix: "bk-p95cal", minutes: 30 });
  try {
    const freeTimes = freeTimesOf(request, account, rangeStart());
    const open = await freeTimes();
    const booked = await session(bookings(account.id, 200, 30, account.option, 2));
    expect(booked.code, booked.messages).toBe(0);
    const without = await measure(freeTimes);
    expect(without.free).toBe(open - 200);
    const connected = await session(`${calendars(account.id)}
select 'connections', count(*) from public.connections where profile_id = ${literal(account.id)};
select 'spans', count(*) from public.booking_busy where profile_id = ${literal(account.id)};
select 'inRange', count(*) from public.booking_busy where profile_id = ${literal(account.id)}
  and span && tstzrange(date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + interval '2 days',
    date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + interval '9 days', '[)');`);
    expect(connected.code, connected.messages).toBe(0);
    expect(field(connected, "connections")).toBe("3");
    expect(field(connected, "spans")).toBe("4500");
    expect(field(connected, "inRange")).toBe("504");
    const { free, samples } = await measure(freeTimes);
    console.warn(
      `[bookings] slots for 7 days with 200 bookings: ${summary(without.samples)}; with three calendars of ${String(CALENDAR_SPANS)} busy times each: ${summary(samples)}; ${String(without.free)} free times before the calendars, ${String(free)} after`,
    );
    // The bookings took whole hours; of every other hour the second half stays free.
    expect(free).toBe(without.free / 2);
    expect(percentile(samples, 0.95)).toBeLessThanOrEqual(300);
  } finally {
    await removeBookingAccount(account);
  }
});

test("/api/account/delete answers within 1 s for an account with 500 future bookings; the trigger queues their cancellations (EG19) @real", async ({ request }) => {
  test.skip(PUBLISHABLE_KEY === "", "Needs NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (the local stack's).");
  const { username, email } = uniqueName("bk-del");
  const owner = await createRealAccount({ email, username, locale: "de", onboarded: true });
  const user = literal(owner.id);
  try {
    // 500 future bookings, each mailed to its visitor (a sent confirmation), so each needs a cancellation.
    const seeded = await session(`${bookings(owner.id, 500, 60, null, 1)}
insert into public.booking_notifications (booking_id, profile_id, kind, recipient, due_at, expires_at, state, sent_at, finished_at)
  select b.id, b.profile_id, 'confirmation', 'visitor', now(), now() + interval '1 day', 'sent', now(), now()
  from public.bookings b where b.profile_id = ${user};
select 'n', count(*) from public.bookings where profile_id = ${user} and starts_at > now();`);
    expect(seeded.code, seeded.messages).toBe(0);
    expect(field(seeded, "n")).toBe("500");

    // A session as the browser has it: a magic link's token, verified with the publishable key.
    const { data: link, error: linkError } = await service().auth.admin.generateLink({ type: "magiclink", email });
    if (linkError) throw new Error(linkError.message);
    const visitor = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: verified, error: verifyError } = await visitor.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
    if (verifyError || !verified.session) throw new Error(verifyError?.message ?? "no session");

    const started = performance.now();
    const response = await request.post("/api/account/delete", { headers: { authorization: `Bearer ${verified.session.access_token}` } });
    const elapsed = performance.now() - started;
    console.warn(`[bookings] /api/account/delete with 500 future bookings: ${elapsed.toFixed(0)} ms`);
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(elapsed).toBeLessThan(1000);

    const after = await session(`
select 'bookings', count(*) from public.bookings where profile_id = ${user};
select 'queued', count(*) from public.booking_notifications where profile_id = ${user} and kind = 'cancelled' and recipient = 'visitor' and state in ('queued', 'sent');
select 'sequence', count(*) from public.booking_notifications where profile_id = ${user} and kind = 'cancelled' and sequence = 1
  and ((snapshot -> 'booking' ->> 'sequence')::int = 1 or (state = 'sent' and snapshot = '{}'::jsonb));`);
    expect(after.code, after.messages).toBe(0);
    expect(field(after, "bookings")).toBe("0");
    // The route wakes the outbox job in after() (plan B5): some may already be sent, with their snapshots emptied.
    expect(field(after, "queued")).toBe("500");
    // RFC 5546: each CANCEL carries a higher SEQUENCE than the invite the visitor has.
    expect(field(after, "sequence")).toBe("500");
  } finally {
    const cleaned = await session(`
delete from auth.users where id = ${user};
delete from public.booking_notifications where profile_id = ${user};`);
    expect(cleaned.code, cleaned.messages).toBe(0);
  }
});
