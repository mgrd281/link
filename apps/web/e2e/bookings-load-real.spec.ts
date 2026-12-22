import { createClient } from "@supabase/supabase-js";

import { field, literal, session } from "./db";
import { bookingsOn, removeBookingAccount, seedBookingAccount } from "./bookings";
import { createRealAccount, expect, realEnabled, service, test, uniqueName } from "./real";

/**
 * Two numbers of plan phase B3 against the local stack:
 *
 * - The slot API answers 7 days of a 30-minute option with 200 bookings in range at p95 ≤ 300 ms (bookings on).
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

/** The value below which `share` of the sorted samples fall (nearest rank). */
function percentile(samples: readonly number[], share: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)] ?? Number.NaN;
}

test("the slot API answers 7 days with 200 bookings in range at p95 ≤ 300 ms @real", async ({ request }) => {
  test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
  const account = await seedBookingAccount({ prefix: "bk-p95", minutes: 30 });
  try {
    // Two days ahead in UTC is never today in the creator's zone (Europe/Berlin), so no time of the range passes
    // while the test runs; the bookings start at its 00:00 UTC and fill 100 hours of the 7 days.
    const from = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const path = `/api/bookings/${account.username}/slots?option=${account.option}&from=${from}&days=7`;
    const freeTimes = async () => {
      const response = await request.get(path);
      expect(response.status()).toBe(200);
      const body = (await response.json()) as { days: { slots: unknown[] }[] };
      return body.days.reduce((sum, day) => sum + day.slots.length, 0);
    };
    // Every half hour of the 7 days is free before the bookings (a day of 23 or 25 hours included).
    const open = await freeTimes();
    const seeded = await session(`${bookings(account.id, 200, 30, account.option, 2)}
select 'n', count(*) from public.bookings where profile_id = ${literal(account.id)};`);
    expect(seeded.code, seeded.messages).toBe(0);
    expect(field(seeded, "n")).toBe("200");
    // Warm-up beyond the first call above.
    for (let round = 0; round < 2; round += 1) await freeTimes();
    const samples: number[] = [];
    let free = 0;
    for (let round = 0; round < 40; round += 1) {
      const started = performance.now();
      free = await freeTimes();
      samples.push(performance.now() - started);
    }
    const p95 = percentile(samples, 0.95);
    console.warn(
      `[bookings] slots for 7 days with 200 bookings: p50 ${percentile(samples, 0.5).toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${Math.max(...samples).toFixed(1)} ms (${String(samples.length)} calls; ${String(open)} free times before, ${String(free)} after)`,
    );
    // Each booking takes exactly one half hour of the range.
    expect(free).toBe(open - 200);
    expect(p95).toBeLessThanOrEqual(300);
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
