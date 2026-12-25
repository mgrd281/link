import { createHash, randomUUID } from "node:crypto";

import { field, literal, session, sleeping } from "./db";
import { expect, realEnabled, test } from "./real";

/**
 * The booking database where two connections meet (ADR 0110 §5, plan phase B2, critique point EG7). No page and no
 * browser: each session is a `psql` process on the local stack (e2e/db.ts), and each test seeds an account of its own
 * in SQL, as the pgTAP file does, and deletes it again. supabase/tests/bookings.test.sql covers everything that one
 * connection can show.
 *
 * 1. The tick first: it declines a lapsed request and keeps the row locked; the owner's "Annehmen" waits for the lock
 *    (less than the 3 s lock_timeout) and answers {decided: false, expired: true}. The visitor gets one e-mail: the
 *    decline.
 * 2. The decision first: "Annehmen" holds the row past its expiry; the tick skips the row (`skip locked`) without
 *    waiting. The booking is confirmed, and the visitor gets one e-mail: the confirmation.
 * 3. A held settings row: a booking waits 3 s (lock_timeout), fails with 55P03 and writes nothing; the same request
 *    books once the lock is gone.
 * 4. An account's deletion while a booking write holds the settings row (review finding 4): every writer takes the
 *    profile's key share before the settings row, so the deletion waits for the writer instead of locking the profile
 *    first and the settings row second (40P01, one of the two rolled back). The deletion goes through afterwards.
 * 5. "Meine Angaben löschen" and "Link erneut senden" at once: the link's e-mail waits for the deletion and then finds
 *    no booking of the address, so nothing with the visitor's address or its check value is left (ADR 0110 §17).
 * 6. The contract is accepted while the legal notice is being saved: whichever comes first, the acceptance ends with the
 *    notice's name and address (ADR 0110 §3). A save never waits for an acceptance that somebody else holds, as a
 *    deletion of the account does, which waits for the page: no deadlock.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

interface Account {
  id: string;
  username: string;
  /** The one option: 60 minutes, studio, free, approval by hand. */
  option: string;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** An account whose page is public and whose bookings are open around the clock, every request decided by hand. */
async function seedAccount(): Promise<Account> {
  const id = randomUUID();
  const username = `eg7-${id.slice(0, 8)}`;
  const user = literal(id);
  const seeded = await session(`
begin;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at,
    email_confirmed_at, confirmation_token, recovery_token, email_change, email_change_token_new)
  values (${user}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', ${literal(`${username}@example.com`)},
    jsonb_build_object('username', ${literal(username)}, 'locale', 'de'), '{}', now(), now(), now(), '', '', '', '');
insert into public.sites (profile_id, onboarded, theme, page, legal)
  values (${user}, true, '{}', jsonb_build_object(
      'profile', jsonb_build_object('displayName', 'EG7 Studio', 'visibility', jsonb_build_object('paused', false)),
      'blocks', jsonb_build_array(jsonb_build_object('id', 'web', 'type', 'link', 'title', 'Web', 'url', 'https://example.com/eg7'))),
    jsonb_build_object('name', 'EG7 Muster', 'address', 'Musterstraße 1, 10115 Berlin', 'email', ${literal(`${username}@example.com`)}));
insert into public.booking_settings (profile_id, enabled, approval, dpa_version, dpa_accepted_at, health_answer, min_notice_minutes)
  values (${user}, true, 'manual', (select v.version from public.booking_dpa_versions v where v.published_at <= now()
    order by v.published_at desc, v.version desc limit 1), now(), 'no', 0);
insert into public.booking_places (profile_id, kind, label, detail) values (${user}, 'studio', 'Studio', 'Hauptstraße 2, 80331 München');
insert into public.booking_services (profile_id, title) values (${user}, 'Termin');
insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode)
  select v.id, v.profile_id, 60, p.id, 'free' from public.booking_services v join public.booking_places p on p.profile_id = v.profile_id
  where v.profile_id = ${user};
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute) select ${user}, d, 0, 1440 from generate_series(1, 7) d;
commit;
select 'option', so.id from public.booking_service_options so where so.profile_id = ${user};
select 'offer', public.booking_offer(${literal(username)}) -> 'offer' is not null;
`);
  expect(seeded.code, seeded.messages).toBe(0);
  expect(field(seeded, "offer"), "the seeded offer is open").toBe("t");
  return { id, username, option: field(seeded, "option") };
}

/** Deletes the account (the deletion trigger cancels its bookings) and the rows that outlive it. */
async function removeAccount(account: Account) {
  const user = literal(account.id);
  const removed = await session(`
delete from auth.users where id = ${user};
delete from public.booking_notifications where profile_id = ${user};
delete from public.booking_limits where profile_id = ${user};
`);
  expect(removed.code, removed.messages).toBe(0);
}

/** A visitor's request as the create route makes it (both HMACs, an IP key, the key and its hash), 3 days ahead. */
function request(account: Account, key: string): string {
  const email = `besuch-${key.slice(0, 8)}@example.org`;
  return `public.booking_create(jsonb_build_object('handle', ${literal(account.username)}, 'option_id', ${literal(account.option)},
  'starts_at', date_trunc('hour', clock_timestamp()) + interval '3 days', 'name', 'Vera Besucherin', 'email', ${literal(email)},
  'email_hmac', ${literal(sha256(`account:${email}`))}, 'global_hmac', ${literal(sha256(`global:${email}`))},
  'ip_key', ${literal(`eg7-${key}`)}, 'locale', 'de', 'time_zone', 'Europe/Berlin', 'idempotency_key', ${literal(key)},
  'request_hash', ${literal(sha256(key))}))`;
}

/** A new request of the account: its id (status 'requested', expiring in 24 hours). */
async function requested(account: Account): Promise<string> {
  const made = await session(`select 'made', ${request(account, randomUUID())}::text;`);
  expect(made.code, made.messages).toBe(0);
  const answer = JSON.parse(field(made, "made")) as { id: string; status: string };
  expect(answer.status).toBe("requested");
  return answer.id;
}

/**
 * The statement that makes the rest of a transaction the owner routes' server client: the owner's writes run as the
 * service role, which passes the signed-in owner's account (ADR 0110 §4; review finding 1 took them from
 * `authenticated`).
 */
const asRoute = "set local role service_role;";

/** The booking's status, its history and the visitor's decision e-mails (confirmation or decline) in the outbox. */
async function outcome(id: string) {
  const booking = literal(id);
  const read = await session(`
select 'status', status from public.bookings where id = ${booking};
select 'events', string_agg(actor || ':' || action, ',' order by at, id) from public.booking_events where booking_id = ${booking};
-- "written": queued, or already sent by an outbox job another spec woke (B5's job takes any account's due rows).
select 'mails', string_agg(kind || ':' || case when state in ('queued', 'sent') then 'written' else state end, ',' order by created_at, kind) from public.booking_notifications
  where booking_id = ${booking} and recipient = 'visitor' and kind in ('confirmation', 'declined');
`);
  expect(read.code, read.messages).toBe(0);
  return { status: field(read, "status"), events: field(read, "events"), mails: field(read, "mails") };
}

const seconds = (value: string) => Number(value);

test("@real the tick declines a lapsed request first; Annehmen waits for the row and answers expired (EG7)", async () => {
  const account = await seedAccount();
  try {
    const id = await requested(account);
    const marker = `eg7-tick-${randomUUID()}`;
    // The tick's session: the request lapses inside its own transaction (no other session ever sees it lapsed and
    // unlocked), the tick declines it, and the lock stays held for 2 s.
    const tick = session(`
begin;
update public.bookings set expires_at = clock_timestamp() - interval '1 second' where id = ${literal(id)};
select 'tick', public.bookings_tick() is not null;
select 'status', status from public.bookings where id = ${literal(id)};
select 'slept', pg_sleep(2), ${literal(marker)};
commit;
`);
    await sleeping(marker);
    const decide = await session(`
begin;
${asRoute}
select 'before', extract(epoch from clock_timestamp());
select 'decide', public.booking_owner_decide(${literal(account.id)}, ${literal(id)}, true, 'Bis bald!');
select 'after', extract(epoch from clock_timestamp());
commit;
`);
    const ticked = await tick;
    expect(ticked.code, ticked.messages).toBe(0);
    expect(field(ticked, "status")).toBe("declined");
    expect(decide.code, decide.messages).toBe(0);
    expect(JSON.parse(field(decide, "decide"))).toMatchObject({
      decided: false,
      expired: true,
      status: "declined",
      notifications: [],
    });
    // It waited for the tick's lock, and less than the 3 s after which it would have given up.
    const waited = seconds(field(decide, "after")) - seconds(field(decide, "before"));
    expect(waited).toBeGreaterThan(0.5);
    expect(waited).toBeLessThan(3);
    expect(await outcome(id)).toEqual({
      status: "declined",
      events: "visitor:created,system:declined",
      mails: "declined:written",
    });
  } finally {
    await removeAccount(account);
  }
});

test("@real Annehmen holds a request past its expiry; the tick skips the row without waiting, and the booking is confirmed (EG7)", async () => {
  const account = await seedAccount();
  try {
    const id = await requested(account);
    const lapse = await session(
      `update public.bookings set expires_at = clock_timestamp() + interval '3 seconds' where id = ${literal(id)};`,
    );
    expect(lapse.code, lapse.messages).toBe(0);
    const marker = `eg7-decide-${randomUUID()}`;
    // The owner accepts well before the expiry and keeps the transaction (and the row's lock) open for 6 s.
    const decide = session(`
begin;
${asRoute}
select 'decide', public.booking_owner_decide(${literal(account.id)}, ${literal(id)}, true, 'Bis bald!');
select 'slept', pg_sleep(6), ${literal(marker)};
commit;
`);
    await sleeping(marker);
    // Every other session still reads the committed row: requested, and now past its expiry.
    const lapsed = `select 'lapsed', count(*) from public.bookings
  where id = ${literal(id)} and status = 'requested' and expires_at < clock_timestamp();`;
    await expect
      .poll(async () => field(await session(lapsed), "lapsed"), { timeout: 6_000, intervals: [100] })
      .toBe("1");
    const tick = await session(`
select 'before', extract(epoch from clock_timestamp());
select 'tick', public.bookings_tick() is not null;
select 'after', extract(epoch from clock_timestamp());
`);
    const decided = await decide;
    expect(tick.code, tick.messages).toBe(0);
    // No wait: the row was skipped, and the tick was over long before the owner's transaction.
    expect(seconds(field(tick, "after")) - seconds(field(tick, "before"))).toBeLessThan(0.5);
    expect(tick.ended).toBeLessThan(decided.ended);
    expect(decided.code, decided.messages).toBe(0);
    expect(JSON.parse(field(decided, "decide"))).toMatchObject({
      decided: true,
      status: "confirmed",
      notifications: [{ kind: "confirmation", recipient: "visitor" }],
    });
    // A tick after the commit finds nothing to do with it either.
    const again = await session(`select 'tick', public.bookings_tick() is not null;`);
    expect(again.code, again.messages).toBe(0);
    expect(await outcome(id)).toEqual({
      status: "confirmed",
      events: "visitor:created,owner:accepted",
      mails: "confirmation:written",
    });
  } finally {
    await removeAccount(account);
  }
});

test("@real a held settings row: a booking gives up after 3 s with 55P03 and writes nothing; once free, it books", async () => {
  const account = await seedAccount();
  try {
    const marker = `eg7-lock-${randomUUID()}`;
    const holder = session(`
begin;
select 'held', profile_id from public.booking_settings where profile_id = ${literal(account.id)} for update;
select 'slept', pg_sleep(5), ${literal(marker)};
commit;
`);
    await sleeping(marker);
    const key = randomUUID();
    const blocked = await session(`select 'made', ${request(account, key)}::text;`);
    expect(blocked.code, "psql stops on the error").toBe(3);
    expect(blocked.messages).toContain("55P03");
    expect(blocked.messages).toContain("canceling statement due to lock timeout");
    const took = blocked.ended - blocked.started;
    expect(took).toBeGreaterThanOrEqual(2_900);
    expect(took).toBeLessThan(4_500);
    const made = await session(
      `select 'made', count(*) from public.bookings where profile_id = ${literal(account.id)};`,
    );
    expect(field(made, "made"), "nothing was written").toBe("0");
    const held = await holder;
    expect(held.code, held.messages).toBe(0);
    expect(held.ended, "the lock was still held when the booking gave up").toBeGreaterThan(blocked.ended);
    const retried = await session(`select 'made', ${request(account, key)} ->> 'status';`);
    expect(retried.code, retried.messages).toBe(0);
    expect(field(retried, "made")).toBe("requested");
  } finally {
    await removeAccount(account);
  }
});

test("@real an account's deletion waits for a booking write that holds the settings row: no deadlock (review 4)", async () => {
  const account = await seedAccount();
  const user = literal(account.id);
  try {
    const marker = `eg7-delete-${randomUUID()}`;
    // A slow write of the owner route: it takes the settings row as every booking write does (with the profile's key
    // share first), keeps it for 2 s, and only then inserts its booking, whose foreign key needs that key share.
    const writer = session(`
begin;
select 'locked', (public.booking_settings_lock(${user})).profile_id is not null;
select 'slept', pg_sleep(2), ${literal(marker)};
${asRoute}
select 'added', public.booking_owner_add(${user}, jsonb_build_object('option_id', ${literal(account.option)},
  'starts_at', date_trunc('hour', clock_timestamp()) + interval '2 days', 'name', 'Telefon Kundin',
  'idempotency_key', ${literal(randomUUID())}, 'locale', 'de')) ->> 'saved';
commit;
`);
    await sleeping(marker);
    // Meanwhile the account is deleted as the delete route does it: the auth user, whose cascade reaches the profile,
    // whose trigger cancels the bookings under the settings row, and whose cascade deletes that row.
    const deletion = await session(`delete from auth.users where id = ${user};`);
    const wrote = await writer;
    expect(wrote.messages, "no deadlock in the write").not.toContain("40P01");
    expect(deletion.messages, "no deadlock in the deletion").not.toContain("40P01");
    expect(wrote.code, wrote.messages).toBe(0);
    expect(field(wrote, "locked")).toBe("t");
    expect(field(wrote, "added")).toBe("true");
    expect(deletion.code, deletion.messages).toBe(0);
    expect(deletion.ended, "the deletion waited for the write's transaction").toBeGreaterThan(wrote.ended);
    const left = await session(`
select 'left', (select count(*) from public.profiles where id = ${user})
  + (select count(*) from public.booking_settings where profile_id = ${user})
  + (select count(*) from public.bookings where profile_id = ${user});
`);
    expect(field(left, "left"), "the account and everything under it is gone").toBe("0");
  } finally {
    await removeAccount(account);
  }
});

test("@real the deletion of a visitor's details comes first: \"Link erneut senden\" waits for it and writes no e-mail", async () => {
  const account = await seedAccount();
  try {
    const key = randomUUID();
    const made = await session(`select 'made', ${request(account, key)}::text;`);
    expect(made.code, made.messages).toBe(0);
    const id = (JSON.parse(field(made, "made")) as { id: string }).id;
    const declined = await session(`
begin;
${asRoute}
select 'decide', public.booking_owner_decide(${literal(account.id)}, ${literal(id)}, false, null) ->> 'status';
commit;
`);
    expect(declined.code, declined.messages).toBe(0);
    expect(field(declined, "decide")).toBe("declined");
    const marker = `forget-${randomUUID()}`;
    const forget = session(`
begin;
select 'forgotten', public.booking_visitor_forget(b.id, b.token_version) ->> 'forgotten' from public.bookings b where b.id = ${literal(id)};
select 'slept', pg_sleep(2), ${literal(marker)};
commit;
`);
    await sleeping(marker);
    const hmac = sha256(`account:besuch-${key.slice(0, 8)}@example.org`);
    const resend = await session(`select 'sent', public.booking_link_resend(${literal(account.username)}, ${literal(hmac)}, null) ->> 'sent';`);
    const forgot = await forget;
    expect(forgot.code, forgot.messages).toBe(0);
    expect(field(forgot, "forgotten")).toBe("true");
    expect(resend.code, resend.messages).toBe(0);
    expect(resend.ended, "it waited for the deletion").toBeGreaterThan(forgot.ended - 500);
    expect(field(resend, "sent")).toBe("false");
    const left = await session(`select 'left', count(*) from public.booking_notifications
  where profile_id = ${literal(account.id)} and kind = 'link_resend';`);
    expect(field(left, "left"), "no e-mail with her address").toBe("0");
  } finally {
    await removeAccount(account);
  }
});

/** Signed in as the account, for the rest of the transaction. */
const asOwner = (account: Account) => `set local role authenticated;
select 'claims', set_config('request.jwt.claims', jsonb_build_object('sub', ${literal(account.id)}, 'role', 'authenticated')::text, true) <> '';`;
const accept = `select 'accepted', public.booking_dpa_accept((select v.version from public.booking_dpa_versions v
  where v.published_at <= now() order by v.published_at desc, v.version desc limit 1)) is not null;`;
/** What the dashboard's save sends: the page as it is, with this notice. */
const saveNotice = (account: Account, name: string, address: string) => `update public.sites set page = page,
  legal = legal || jsonb_build_object('name', ${literal(name)}, 'address', ${literal(address)}) where profile_id = ${literal(account.id)};`;
const acceptanceOf = async (account: Account) => {
  const kept = await session(`select 'kept', string_agg(concat_ws('/', coalesce(name, '-'), coalesce(address, '-')), ',')
  from public.booking_dpa_acceptances where profile_id = ${literal(account.id)};`);
  expect(kept.code, kept.messages).toBe(0);
  return field(kept, "kept");
};

for (const first of ["the notice", "the acceptance"] as const) {
  test(`@real the contract accepted while the legal notice is being saved, ${first} first: it is kept with name and address`, async () => {
    const account = await seedAccount();
    try {
      const emptied = await session(saveNotice(account, "", ""));
      expect(emptied.code, emptied.messages).toBe(0);
      const marker = `notice-${randomUUID()}`;
      const steps = [saveNotice(account, "Karla Muster", "Weg 1, 10115 Berlin"), accept];
      if (first === "the acceptance") steps.reverse();
      const holder = session(`
begin;
${asOwner(account)}
${steps[0] ?? ""}
select 'slept', pg_sleep(2), ${literal(marker)};
commit;
`);
      await sleeping(marker);
      const second = await session(`
begin;
${asOwner(account)}
${steps[1] ?? ""}
commit;
`);
      const held = await holder;
      expect(held.code, held.messages).toBe(0);
      expect(second.code, second.messages).toBe(0);
      expect(second.ended, "it waited for the first").toBeGreaterThan(held.ended - 500);
      expect(await acceptanceOf(account)).toBe("Karla Muster/Weg 1, 10115 Berlin");
    } finally {
      await removeAccount(account);
    }
  });
}

test("@real a save of the legal notice does not wait for an acceptance that a deletion holds: no deadlock", async () => {
  const account = await seedAccount();
  const user = literal(account.id);
  try {
    const accepted = await session(`
${saveNotice(account, "", "")}
begin;
${asOwner(account)}
${accept}
commit;
`);
    expect(accepted.code, accepted.messages).toBe(0);
    const marker = `notice-delete-${randomUUID()}`;
    // A deletion of the account in the worst order: the acceptance first, then the page, which the save holds by then.
    const deletion = session(`
begin;
delete from public.booking_dpa_acceptances where profile_id = ${user};
select 'slept', pg_sleep(1), ${literal(marker)};
delete from auth.users where id = ${user};
commit;
`);
    await sleeping(marker);
    const save = await session(`
begin;
${asOwner(account)}
${saveNotice(account, "Karla Muster", "Weg 1, 10115 Berlin")}
select 'slept', pg_sleep(1.5);
commit;
`);
    const deleted = await deletion;
    expect(save.code, save.messages).toBe(0);
    expect(deleted.code, deleted.messages).toBe(0);
    expect(deleted.ended, "the deletion waited for the save").toBeGreaterThan(save.ended - 500);
    const left = await session(`select 'left', (select count(*) from public.profiles where id = ${user})
  + (select count(*) from public.booking_dpa_acceptances where profile_id = ${user});`);
    expect(field(left, "left"), "the account and its acceptance are gone").toBe("0");
  } finally {
    await removeAccount(account);
  }
});
