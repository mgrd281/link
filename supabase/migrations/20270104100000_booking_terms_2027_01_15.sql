-- Appointment booking: the version 2027-01-15 of the contract for data processing and of the AGB part "Terminbuchung"
-- (ADR 0110 §9, ADR 0142), the one that covers paid bookings and withdrawals. One row, nothing else.
--
-- Run it after the web release whose site shows both texts (/avv/2027-01-15 and /agb/terminbuchung/2027-01-15): from this
-- row on creators are asked to accept the version. Whoever accepted 2026-12-25 goes on for 30 days from its date
-- (booking_dpa_until). Until the date comes the row changes nothing. Run twice it changes nothing the second time.
--
-- Tests: supabase/tests/bookings_withdrawal.test.sql. Never apply it to the hosted project without the founder's go-ahead.
--
-- Rollback, only while nobody accepted it (the foreign keys refuse it otherwise):
--   delete from public.booking_dpa_versions where version = '2027-01-15';

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.booking_agreements') is null then
    raise exception 'booking_terms_2027_01_15 needs 20270103100000_booking_withdrawal.sql first (booking_agreements)';
  end if;
end;
$$;

insert into public.booking_dpa_versions (version, published_at) values ('2027-01-15', '2027-01-15 00:00:00+00')
  on conflict (version) do nothing;
