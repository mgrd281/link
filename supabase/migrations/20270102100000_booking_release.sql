-- Appointment booking: the version of the contract whose text is on the site, and the address of its page (ADR 0110 §9,
-- ADR 0142). Rows only: no table, no function, no right and no error code changes. Accepting an old or an unknown version
-- answers as before: 'linkyo:invalid', detail 'version'.
--
-- 1. 'avv' is nobody's page address: linkyo.app/avv is the page of the contract. Mirrors RESERVED_USERNAMES in
--    @linkyo/blocks (apps/web/src/features/account/reserved.test.ts compares the two). An account that holds the name stops
--    the file before anything has changed: give it another name first.
-- 2. The question of the setup about health now also asks about professional secrecy and other specially protected data. A
--    "no" to the narrower question is asked again; a "yes" stays. Still one column with 'no' and 'yes'. Until it is
--    answered, nobody can book with the account; what is booked stays.
-- 3. The version 2026-12-25 of the contract and the AGB part "Terminbuchung", accepted together.
-- 4. 2026-12-20 never had a text. It goes where nobody accepted it. Elsewhere it stays, as an earlier version: it counts
--    30 days from 2026-12-25 on (booking_dpa_until), and the acceptances that name it stay readable.
--
-- It may run while the site is in use: no table is closed to anybody, only rows are locked. The settings of the accounts
-- asked again are held until the file is through (well under a second); who saves them, or books with such an account, waits
-- that long. They come before the versions, as in booking_dpa_accept, so the two never wait for each other. If a row is not
-- free within 5 seconds, or somebody accepts 2026-12-20 in this very moment (then a foreign key refuses to delete it), the
-- file stops and nothing has changed: run it again. A sign-up that read the list of names before can still take 'avv' in
-- that instant: the check of go-live step 28 sees it.
--
-- Run twice it changes nothing the second time: the question is asked again only as long as the version is not there.
--
-- The web release before it knows 2026-12-20 alone, the one after it 2026-12-25 alone; whichever comes first, the
-- dashboard offers no version whose text it does not have, and while NEXT_PUBLIC_BOOKINGS is off nobody sees either.
--
-- Tests: supabase/tests/booking_release.test.sql; the version in bookings.test.sql, bookings_ready.test.sql,
-- bookings_calendars.test.sql and bookings_team.test.sql. Hosted: docs/SUPABASE_SETUP.md entry 39, go-live step 28. Never
-- apply it to the hosted project without the founder's go-ahead.
--
-- Rollback, as one transaction, and only while nobody accepted 2026-12-25 (the foreign keys refuse it otherwise): delete the
-- row 2026-12-25 from public.booking_dpa_versions, put ('2026-12-20', '2026-12-20 00:00:00+00') back (on conflict do
-- nothing) and take 'avv' out of public.reserved_usernames. The answers reset here do not come back: they are asked again.

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.booking_dpa_acceptances') is null then
    raise exception 'booking_release needs 20270101100000_booking_ready.sql first (booking_dpa_acceptances)';
  end if;
  if exists (select 1 from public.profiles where username = 'avv') then
    raise exception 'booking_release: an account holds the name avv';
  end if;
end;
$$;

-- 1. The page of the contract, linkyo.app/avv.
insert into public.reserved_usernames (username) values ('avv') on conflict do nothing;

-- 2. The wider question. Before the new version is there: that is how a second run knows it has nothing to ask.
update public.booking_settings set health_answer = null, health_answered_at = null
where health_answer = 'no'
  and not exists (select 1 from public.booking_dpa_versions v where v.version = '2026-12-25');

-- 3. The version whose text is on the site: the contract (/avv) and the part "Terminbuchung" of the AGB, accepted together.
insert into public.booking_dpa_versions (version, published_at) values ('2026-12-25', '2026-12-25 00:00:00+00')
  on conflict (version) do nothing;
comment on table public.booking_dpa_versions is
  'One row per published version. A version covers the contract for data processing (/avv) and the AGB part "Terminbuchung".';

-- 4. The version that never had a text.
delete from public.booking_dpa_versions v
where v.version = '2026-12-20'
  and not exists (select 1 from public.booking_dpa_acceptances a where a.version = v.version)
  and not exists (select 1 from public.booking_settings s where s.dpa_version = v.version);
