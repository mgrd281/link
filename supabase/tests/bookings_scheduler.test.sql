-- Appointment booking, slice 5: the scheduler and the sender side of the outbox (20261221110000_booking_scheduler.sql,
-- ADR 0110 §12; plan phase B5 items 1, 3, 7 (MAIL-1) and 9 (MAIL-1b)). Outbox rows are inserted directly (as the
-- booking functions write them, claimed or not) so each case stands alone; bookings.test.sql covers the writers.
-- The clock is replaced inside this transaction, as bookings.test.sql does. Run: pnpm db:test (rolled back).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create or replace function public.booking_clock() returns timestamptz
language sql volatile set search_path = '' as $$
  select coalesce(nullif(current_setting('test.clock', true), '')::timestamptz, pg_catalog.clock_timestamp());
$$;
create function pg_temp.clock(at text) returns void
language sql as $$ select set_config('test.clock', coalesce(at, ''), true); $$;

/** A queued row of a booking-less owner kind (no foreign key needed), claimed or not, due and expiring as given. */
create function pg_temp.row_of(label text, claimed uuid default null, due text default '2027-03-01 10:00+00',
  expires text default '2027-03-02 10:00+00') returns uuid
language sql as $$
  insert into public.booking_notifications (booking_id, profile_id, kind, recipient, sequence, nth, due_at, expires_at,
      claim, claimed_until, snapshot)
    values (null, 'b5000000-0000-4000-8000-000000000001', 'owner_new', 'owner', 0,
      (select count(*) from public.booking_notifications n where n.profile_id = 'b5000000-0000-4000-8000-000000000001')::smallint,
      due::timestamptz, expires::timestamptz, claimed,
      case when claimed is not null then public.booking_clock() + interval '2 minutes' end,
      jsonb_build_object('label', label))
  returning id;
$$;
create temporary table rows (label text primary key, id uuid);
create function pg_temp.keep(label text, row_id uuid) returns void
language sql as $$ insert into pg_temp.rows values (label, row_id); $$;
create function pg_temp.r(label text) returns uuid
language sql stable as $$ select id from pg_temp.rows where rows.label = r.label; $$;
create function pg_temp.state(label text) returns text
language sql stable as $$
  select n.state || ':' || n.attempts || ':' || coalesce(n.last_error, '-')
  from public.booking_notifications n where n.id = pg_temp.r(label);
$$;
create function pg_temp.claim_of(label text) returns uuid
language sql stable as $$ select n.claim from public.booking_notifications n where n.id = pg_temp.r(label); $$;
create function pg_temp.error_of(statement text) returns text
language plpgsql as $$
declare
  state text;
  message text;
begin
  execute statement;
  return 'ok';
exception when others then
  get stacked diagnostics state = returned_sqlstate, message = message_text;
  return state || ' ' || message;
end;
$$;

-- Only the jobs' rows of this file are claimable.
update public.booking_notifications set state = 'superseded' where state = 'queued';

-- ── Item 1: worker_call, the origin rule and who may call it (EW3) ──────────────────────────
select ok(public.worker_origin_ok('https://linkyo.app', null), 'an https origin passes');
select ok(public.worker_origin_ok('https://link-web-one.vercel.app', 'production'), 'any https host passes');
select ok(not public.worker_origin_ok('https://linkyo.app/api', null), 'a path does not');
select ok(not public.worker_origin_ok('https://user@linkyo.app', null), 'user info does not');
select ok(not public.worker_origin_ok('https://linkyo.app:8443', null), 'a port on https does not');
select ok(not public.worker_origin_ok('http://linkyo.app', 'local'), 'plain http to a real host never passes');
select ok(not public.worker_origin_ok('http://localhost:3100', null), 'http://localhost is refused without worker_env');
select ok(not public.worker_origin_ok('http://localhost:3100', 'production'), 'and with any other worker_env');
select ok(public.worker_origin_ok('http://localhost:3100', 'local'), 'http://localhost passes with worker_env = local');
select ok(public.worker_origin_ok('http://host.docker.internal:3100', 'local'), 'host.docker.internal too');
select ok(public.worker_origin_ok('http://127.0.0.1', 'local'), '127.0.0.1 too');
select ok(not public.worker_origin_ok('http://10.0.0.5:3100', 'local'), 'no other address, even locally');
select ok(not public.worker_origin_ok(null, 'local'), 'no origin never passes');

select is(pg_temp.error_of($$select public.worker_call('storage-purge')$$),
  '22P02 invalid input value for enum worker_job: "storage-purge"', 'worker_call takes only the enum''s jobs (item 5 adds none)');
select is((select array_agg(e.enumlabel::text order by e.enumsortorder) from pg_enum e where e.enumtypid = 'public.worker_job'::regtype),
  array['bookings', 'booking-calendars'], 'the enum holds the two jobs');

-- The local Vault script (apps/web/scripts/local-booking-vault.mjs) may have left these names on a shared stack (its
-- --clear only empties them), and vault.secrets keeps names unique: this transaction starts without them.
delete from vault.secrets where name in ('worker_origin', 'worker_secret', 'worker_env');
select is(public.worker_call('bookings'), null, 'without Vault entries worker_call posts nothing');
select vault.create_secret('http://localhost:3100', 'worker_origin');
select vault.create_secret('local-maint', 'worker_secret');
select is(pg_temp.error_of($$select public.worker_call('bookings')$$), 'P0001 linkyo:origin',
  'http://localhost without worker_env = local is refused');
select vault.create_secret('local', 'worker_env');
select ok(public.worker_call('bookings') is not null, 'with worker_env = local it is queued in pg_net');
select is((select q.url from net.http_request_queue q order by q.id desc limit 1), 'http://localhost:3100/api/maintenance/bookings',
  'to the job''s fixed path');
select is((select q.timeout_milliseconds from net.http_request_queue q order by q.id desc limit 1), 5000, 'with a 5 s timeout');
select is((select q.headers ->> 'Authorization' from net.http_request_queue q order by q.id desc limit 1), 'Bearer local-maint',
  'and the secret as a bearer token');
select vault.update_secret((select s.id from vault.decrypted_secrets s where s.name = 'worker_origin'), 'https://Linkyo.Example/');
select ok(public.worker_call('bookings') is not null, 'an https origin needs no worker_env (taken in lower case, without a trailing slash)');
select is((select q.url from net.http_request_queue q order by q.id desc limit 1), 'https://linkyo.example/api/maintenance/bookings', 'as lower case');

select ok(not has_function_privilege('anon', 'public.worker_call(public.worker_job)', 'execute'), 'anon cannot run worker_call');
select ok(not has_function_privilege('authenticated', 'public.worker_call(public.worker_job)', 'execute'), 'nor authenticated');
select ok(not has_function_privilege('service_role', 'public.worker_call(public.worker_job)', 'execute'), 'nor the service role');
select is((select pg_get_userbyid(p.proowner) from pg_proc p where p.oid = 'public.worker_call(public.worker_job)'::regprocedure),
  'postgres', 'its owner, who runs the cron jobs, can');

-- pg_net (EW3). Supabase grants schema net to anon and authenticated as supabase_admin, which this migration cannot
-- revoke (see its header); what holds instead: no function a client can execute calls net.*, and schema net is not
-- exposed by the Data API (config.toml; PGRST106, proven over HTTP in bookings-mail-real.spec.ts).
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.prosrc ~* '\mnet\.'
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
        or has_function_privilege('service_role', p.oid, 'execute'))),
  null, 'no public function a client or the server role may run calls net.*');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.prosrc ~* '\mnet\.http_'), array['worker_call'], 'worker_call is the only caller');

-- The cron jobs (EW7): the notify job every 5 minutes, and the cron history's purge.
select is((select c.schedule || ' ' || c.command from cron.job c where c.jobname = 'linkyo-booking-notify'),
  '*/5 * * * * select public.worker_call(''bookings'')', 'linkyo-booking-notify wakes the bookings route every 5 minutes');
select is((select c.schedule from cron.job c where c.jobname = 'linkyo-cron-history'), '13 4 * * *',
  'linkyo-cron-history runs daily');
select is((select c.username from cron.job c where c.jobname = 'linkyo-booking-notify'), 'postgres', 'as worker_call''s owner');

-- ── Item 3: the claim, the lease and done (EW2, EG13c) ──────────────────────────────────────
select pg_temp.clock('2027-03-01 10:00+00');
select pg_temp.keep('first', pg_temp.row_of('first', '00000000-0000-4000-8000-0000000000f1'));
select pg_temp.keep('free', pg_temp.row_of('free'));
select is((select array_agg(c.id) from public.booking_notifications_claim(5, 60, true) c), array[pg_temp.r('free')],
  'a row inserted claimed (a visitor function''s first send) is skipped by the job while its lease runs');
select is((select count(*)::int from public.booking_notifications_claim_ids(array[pg_temp.r('first')], 60)), 0,
  'and by a claim by id');
select ok((select n.attempted_at is not null from public.booking_notifications n where n.id = pg_temp.r('first')),
  'its claim at insert is recorded as an attempt (MAIL-1b''s pre-send marker)');
select ok((select n.attempted_at is not null from public.booking_notifications n where n.id = pg_temp.r('free')),
  'and so is the job''s claim');

select is(public.booking_notification_done(pg_temp.r('first'), gen_random_uuid(), 'sent', 'tem-1'), null,
  'a done with a stale claim changes nothing');
select is(pg_temp.state('first'), 'queued:0:-', 'the row stays queued');
select is(public.booking_notification_done(pg_temp.r('first'), '00000000-0000-4000-8000-0000000000f1', 'sent', 'tem-1'), 'sent',
  'a done with the row''s claim marks it sent');
select is((select n.state || ' ' || n.delivery || ' ' || n.provider_id || ' ' || n.snapshot::text || ' ' || (n.claim is null)::text
    from public.booking_notifications n where n.id = pg_temp.r('first')), 'sent accepted tem-1 {} true',
  'accepted, with the provider''s id, the snapshot emptied, the claim gone');
select is(public.booking_notification_done(pg_temp.r('first'), '00000000-0000-4000-8000-0000000000f1', 'sent', 'tem-2'), null,
  'a second done changes nothing (each row sent once)');

-- Transient failures back off 1, 5, 15, 60 and 60 minutes and fail at the 6th try; a permanent one fails at once.
select pg_temp.keep('flaky', pg_temp.row_of('flaky', null, '2027-03-01 10:00+00', '2027-03-10 10:00+00'));
create function pg_temp.fail_once(label text) returns text
language sql as $$
  select public.booking_notification_done(c.id, c.claim, 'failed', null, 'status_503', false)
  from public.booking_notifications_claim_ids(array[pg_temp.r(label)], 60) c;
$$;
create function pg_temp.due_in(label text) returns integer
language sql stable as $$
  select (extract(epoch from n.due_at - public.booking_clock()) / 60)::int from public.booking_notifications n where n.id = pg_temp.r(label);
$$;
select is(pg_temp.fail_once('flaky'), 'queued', '1st transient failure: queued again');
select is(pg_temp.due_in('flaky'), 1, 'after 1 minute');
select is((select count(*)::int from public.booking_notifications_claim(100, 60, true) c where c.id = pg_temp.r('flaky')), 0,
  'the job does not take it before it is due');
select pg_temp.clock('2027-03-01 10:01+00');
select is(pg_temp.fail_once('flaky'), 'queued', '2nd');
select is(pg_temp.due_in('flaky'), 5, 'after 5 minutes');
select pg_temp.clock('2027-03-01 10:06+00');
select pg_temp.fail_once('flaky');
select is(pg_temp.due_in('flaky'), 15, '3rd: after 15 minutes');
select pg_temp.clock('2027-03-01 10:21+00');
select pg_temp.fail_once('flaky');
select is(pg_temp.due_in('flaky'), 60, '4th: after 60 minutes');
select pg_temp.clock('2027-03-01 11:21+00');
select pg_temp.fail_once('flaky');
select is(pg_temp.due_in('flaky'), 60, '5th: after 60 minutes');
select pg_temp.clock('2027-03-01 12:21+00');
select is(pg_temp.fail_once('flaky'), 'failed', 'the 6th try fails the row');
select is(pg_temp.state('flaky'), 'failed:6:status_503', 'with its 6 tries and the error code');

select pg_temp.clock('2027-03-01 10:00+00');
select pg_temp.keep('refused', pg_temp.row_of('refused'));
select is((select public.booking_notification_done(c.id, c.claim, 'failed', null, 'status_422', true)
    from public.booking_notifications_claim_ids(array[pg_temp.r('refused')], 60) c), 'failed', 'a permanent 4xx fails at once (EG13c)');
select is((select n.permanent::text || ':' || n.attempts from public.booking_notifications n where n.id = pg_temp.r('refused')),
  'true:1', 'marked permanent after one try');

select pg_temp.keep('late', pg_temp.row_of('late', null, '2027-03-01 10:00+00', '2027-03-01 10:03+00'));
select pg_temp.fail_once('late');
select is(pg_temp.state('late'), 'queued:1:status_503', 'a backoff that ends before the expiry waits');
select pg_temp.clock('2027-03-01 10:01+00');
select is(pg_temp.fail_once('late'), 'expired', 'one that would wait past expires_at expires instead');

select is(pg_temp.error_of($$select public.booking_notification_done(gen_random_uuid(), gen_random_uuid(), 'resend', null)$$),
  'P0001 linkyo:invalid', 'an unknown outcome is refused');
select is(pg_temp.error_of(format($$select public.booking_notification_done(%L, %L, 'sent', null)$$,
    pg_temp.r('late'), gen_random_uuid())), 'ok', 'sent without an id is refused only for a live claim (a stale one is a no-op)');

-- ── Item 7, MAIL-1: an unanswered send is settled through the provider's list, never resent blind ──
select pg_temp.clock('2027-03-01 10:00+00');
select pg_temp.keep('timeout', pg_temp.row_of('timeout'));
create temporary table timeout_claim as select * from public.booking_notifications_claim_ids(array[pg_temp.r('timeout')], 60);
select is((select public.booking_notification_done(c.id, c.claim, 'uncertain', null, 'timeout') from pg_temp.timeout_claim c),
  'queued', 'a timeout leaves the row queued');
select ok((select n.unsettled_at = '2027-03-01 10:00+00'::timestamptz and n.attempted_at is null
    and n.due_at = public.booking_clock() + interval '1 minute'
    from public.booking_notifications n where n.id = pg_temp.r('timeout')), 'unsettled since its attempt, due a minute later');
select pg_temp.clock('2027-03-01 10:01+00');
create temporary table claim1 as select * from public.booking_notifications_claim(100, 60, true) c where c.id = pg_temp.r('timeout');
create temporary table look1 as select * from public.booking_notifications_load(array(select c.id from pg_temp.claim1 c));
select is((select count(*)::int from pg_temp.look1 l where l.unsettled_at is not null), 1,
  'the job claims it and the sender sees it must settle it first');
select is((select public.booking_notification_done(l.id, l.claim, 'found', 'tem-found') from pg_temp.look1 l), 'sent',
  'one match in the list: sent, with that id');
select is((select n.provider_id || ' ' || (n.sent_at = n.unsettled_at or n.unsettled_at is null)::text
    from public.booking_notifications n where n.id = pg_temp.r('timeout')), 'tem-found true', 'and never sent again');

-- Not found twice (a minute apart) proves nothing went: then, and only then, the row is due again.
select pg_temp.clock('2027-03-01 10:00+00');
select pg_temp.keep('lost', pg_temp.row_of('lost'));
select public.booking_notification_done(c.id, c.claim, 'uncertain', null, 'network')
  from public.booking_notifications_claim_ids(array[pg_temp.r('lost')], 60) c;
select pg_temp.clock('2027-03-01 10:01+00');
select is((select public.booking_notification_done(c.id, c.claim, 'not_found')
    from public.booking_notifications_claim_ids(array[pg_temp.r('lost')], 60) c), 'queued', 'first empty list: wait');
select is((select n.settle_looks::text || ' ' || (n.unsettled_at is not null)::text || ' ' || pg_temp.due_in('lost')
    from public.booking_notifications n where n.id = pg_temp.r('lost')), '1 true 1', 'still unsettled, one look done, due in a minute');
select is((select count(*)::int from public.booking_notifications_claim_ids(array[pg_temp.r('lost')], 60)), 1,
  '(a claim by id takes it early; the sender then sees one look done)');
update public.booking_notifications set claim = null, claimed_until = null where id = pg_temp.r('lost');
select pg_temp.clock('2027-03-01 10:02+00');
select is((select public.booking_notification_done(c.id, c.claim, 'not_found')
    from public.booking_notifications_claim_ids(array[pg_temp.r('lost')], 60) c), 'queued', 'second empty list');
select is((select (n.unsettled_at is null)::text || ' ' || n.settle_looks || ' ' || pg_temp.due_in('lost')
    from public.booking_notifications n where n.id = pg_temp.r('lost')), 'true 0 1', 'settled as not sent: due again after the backoff of its one try');

-- A failing list or two matches: 'unknown', for a manual check; never sent again.
select pg_temp.keep('murky', pg_temp.row_of('murky'));
select public.booking_notification_done(c.id, c.claim, 'uncertain', null, 'timeout')
  from public.booking_notifications_claim_ids(array[pg_temp.r('murky')], 60) c;
select pg_temp.clock('2027-03-01 10:04+00');
select is((select public.booking_notification_done(c.id, c.claim, 'unknown', null, 'list_failed')
    from public.booking_notifications_claim_ids(array[pg_temp.r('murky')], 60) c), 'unknown', 'a failing list: unknown');
select is(pg_temp.state('murky'), 'unknown:1:list_failed', 'with the reason as a code');
select is((select count(*)::int from public.booking_notifications_claim(100, 60, true) c where c.id = pg_temp.r('murky')), 0,
  'the job never takes an unknown row');
select is((select n.snapshot::text from public.booking_notifications n where n.id = pg_temp.r('murky')), '{}', 'its snapshot is emptied');

-- A timeout right before the expiry: nobody can say it did not go, so 'unknown', never 'expired'.
select pg_temp.keep('edge', pg_temp.row_of('edge', null, '2027-03-01 10:04+00', '2027-03-01 10:04:30+00'));
select is((select public.booking_notification_done(c.id, c.claim, 'uncertain', null, 'timeout')
    from public.booking_notifications_claim_ids(array[pg_temp.r('edge')], 60) c), 'unknown', 'an unsettled row past its expiry is unknown');

-- ── Item 9, MAIL-1b: a sender that stopped between the provider and its done ────────────────
select pg_temp.clock('2027-03-01 11:00+00');
select pg_temp.keep('crash', pg_temp.row_of('crash', '00000000-0000-4000-8000-0000000000c1'));
select is((select count(*)::int from public.booking_notifications_claim(100, 60, true) c where c.id = pg_temp.r('crash')), 0,
  'the claimed row is left alone while its lease runs');
select pg_temp.clock('2027-03-01 11:03+00');
create temporary table crash_claim as
  select * from public.booking_notifications_claim(100, 60, true) c where c.id = pg_temp.r('crash');
select is((select count(*)::int from pg_temp.crash_claim), 1, 'after the lease the job claims it again');
select ok((select n.unsettled_at = '2027-03-01 11:00+00'::timestamptz and n.attempted_at = '2027-03-01 11:03+00'::timestamptz
    from public.booking_notifications n where n.id = pg_temp.r('crash')),
  'but the earlier attempt is unsettled: the sender reconciles before it may send');
select is((select public.booking_notification_done(c.id, c.claim, 'found', 'tem-crash') from pg_temp.crash_claim c), 'sent',
  'found in the list: sent without a second send');
select is((select n.sent_at from public.booking_notifications n where n.id = pg_temp.r('crash')),
  '2027-03-01 11:00+00'::timestamptz, 'sent at the attempt that went');

select pg_temp.keep('crash2', pg_temp.row_of('crash2', '00000000-0000-4000-8000-0000000000c2'));
select pg_temp.clock('2027-03-01 11:06+00');
select public.booking_notification_done(c.id, c.claim, 'not_found')
  from public.booking_notifications_claim_ids(array[pg_temp.r('crash2')], 60) c;
select pg_temp.clock('2027-03-01 11:07+00');
select public.booking_notification_done(c.id, c.claim, 'not_found')
  from public.booking_notifications_claim_ids(array[pg_temp.r('crash2')], 60) c;
select is((select (n.unsettled_at is null)::text || ' ' || n.state from public.booking_notifications n where n.id = pg_temp.r('crash2')),
  'true queued', 'not in the list twice: settled, due again');
create temporary table crash2_claim as select * from public.booking_notifications_claim_ids(array[pg_temp.r('crash2')], 60);
select ok((select n.unsettled_at is null from public.booking_notifications n where n.id = pg_temp.r('crash2')),
  'the next claim after a done is a clean attempt (no new unsettled marker)');
select is((select public.booking_notification_done(c.id, c.claim, 'sent', 'tem-crash2') from pg_temp.crash2_claim c), 'sent', 'and goes');

-- A row whose lapsed attempt reaches its expiry while unsettled (the purge or the job expires it) is unknown.
select pg_temp.clock('2027-03-01 12:00+00');
select pg_temp.keep('stale', pg_temp.row_of('stale', '00000000-0000-4000-8000-0000000000c3', '2027-03-01 12:00+00', '2027-03-01 12:10+00'));
select pg_temp.clock('2027-03-01 12:03+00');
select public.booking_notifications_claim_ids(array[pg_temp.r('stale')], 60);
update public.booking_notifications set claim = null, claimed_until = null where id = pg_temp.r('stale');
select pg_temp.clock('2027-03-01 12:11+00');
select public.booking_notifications_claim(100, 60, true);
select is(pg_temp.state('stale'), 'unknown:0:unsettled', 'an unsettled row that expires becomes unknown, not expired');

-- Review: a lapsed claim that nobody claims again before the expiry is unknown, never expired.
select pg_temp.clock('2027-03-01 13:00+00');
select pg_temp.keep('lone', pg_temp.row_of('lone', '00000000-0000-4000-8000-0000000000c5', '2027-03-01 13:00+00', '2027-03-01 13:04+00'));
select pg_temp.clock('2027-03-01 13:05+00');
select public.booking_notifications_claim(100, 60, true);
select is(pg_temp.state('lone'), 'unknown:0:unsettled', 'a lapsed first send that expires before a second claim is unknown');

-- Review: a reset that drops a lapsed claim (booking_notify without a claim, the owner's resend) keeps the attempt open.
select pg_temp.keep('reset', pg_temp.row_of('reset', '00000000-0000-4000-8000-0000000000c6'));
select pg_temp.clock('2027-03-01 13:08+00');
update public.booking_notifications set claim = null, claimed_until = null, due_at = public.booking_clock() where id = pg_temp.r('reset');
select ok((select n.unsettled_at = '2027-03-01 13:05+00'::timestamptz from public.booking_notifications n where n.id = pg_temp.r('reset')),
  'dropping a lapsed claim leaves its attempt unsettled, so the next claim reconciles first');

-- Review: a timeout that never settles as sent is capped at 6 tries (and backs off between them).
select pg_temp.keep('stuck', pg_temp.row_of('stuck', null, '2027-03-01 13:08+00', '2027-03-20 10:00+00'));
create function pg_temp.round(label text) returns text
language plpgsql as $$
declare
  c record;
  answer text;
begin
  select * into c from public.booking_notifications_claim_ids(array[pg_temp.r(label)], 60);
  answer := public.booking_notification_done(c.id, c.claim, 'uncertain', null, 'timeout');
  perform pg_temp.clock((select (n.due_at)::text from public.booking_notifications n where n.id = pg_temp.r(label)));
  select * into c from public.booking_notifications_claim_ids(array[pg_temp.r(label)], 60);
  perform public.booking_notification_done(c.id, c.claim, 'not_found');
  perform pg_temp.clock((select (n.due_at)::text from public.booking_notifications n where n.id = pg_temp.r(label)));
  select * into c from public.booking_notifications_claim_ids(array[pg_temp.r(label)], 60);
  answer := public.booking_notification_done(c.id, c.claim, 'not_found');
  perform pg_temp.clock((select (n.due_at)::text from public.booking_notifications n where n.id = pg_temp.r(label)));
  return answer;
end;
$$;
select is(pg_temp.round('stuck'), 'queued', 'a timeout settled as not sent: due again');
select is(pg_temp.round('stuck'), 'queued', 'twice');
select pg_temp.round('stuck');
select pg_temp.round('stuck');
select pg_temp.round('stuck');
select is(pg_temp.round('stuck'), 'failed', 'the 6th unanswered try that proves nothing went fails the row');
select is(pg_temp.state('stuck'), 'failed:6:tries', 'with its tries');

-- Review: a sender that runs out of time releases a row it never tried: no attempt, no try.
select pg_temp.clock('2027-03-01 14:00+00');
select pg_temp.keep('spare', pg_temp.row_of('spare', null, '2027-03-01 14:00+00'));
select is((select public.booking_notification_done(c.id, c.claim, 'released')
    from public.booking_notifications_claim_ids(array[pg_temp.r('spare')], 60) c), 'queued', 'released');
select is((select n.attempts::text || ' ' || (n.attempted_at is null)::text || ' ' || (n.claim is null)::text
    from public.booking_notifications n where n.id = pg_temp.r('spare')), '0 true true', 'with no attempt left open');
select is((select count(*)::int from public.booking_notifications_claim(100, 60, true) c where c.id = pg_temp.r('spare')), 1,
  'and the job takes it at once, without settling');
select ok((select n.unsettled_at is null from public.booking_notifications n where n.id = pg_temp.r('spare')), 'clean');

-- A deliberate reset (the owner's resend of a row that had left 'queued') clears the marker.
update public.booking_notifications set state = 'queued', claim = '00000000-0000-4000-8000-0000000000c4',
    claimed_until = public.booking_clock() + interval '2 minutes', expires_at = public.booking_clock() + interval '1 day'
  where id = pg_temp.r('stale');
select ok((select n.unsettled_at is null and n.attempted_at = public.booking_clock() from public.booking_notifications n
    where n.id = pg_temp.r('stale')), 'a reset to queued with a new claim starts clean');

-- ── Delivery polling (EG13d) and the heartbeat ──────────────────────────────────────────────
select pg_temp.clock('2027-03-01 12:30+00');
select is((select array_agg(p.provider_id order by p.provider_id) from public.booking_notifications_polling(50) p
    where p.provider_id like 'tem-%'), array['tem-1', 'tem-crash', 'tem-crash2', 'tem-found'], 'accepted rows of the last 48 h are polled');
select is(public.booking_notification_delivery('tem-1', 'delivered'), 1, 'TEM says delivered');
select is(public.booking_notification_delivery('tem-1', 'undeliverable'), 0, 'and it never moves back');
select is(public.booking_notification_delivery('tem-found', 'undeliverable'), 1, 'a bounce marks it undeliverable');
select is((select count(*)::int from public.booking_notifications_polling(50) p where p.provider_id in ('tem-1', 'tem-found')), 0,
  'settled rows are not polled again');
select is(pg_temp.error_of($$select public.booking_notification_delivery('tem-1', 'accepted')$$), 'P0001 linkyo:invalid',
  'only delivered or undeliverable');
select pg_temp.clock('2027-03-03 12:31+00');
select is((select count(*)::int from public.booking_notifications_polling(50) p where p.provider_id like 'tem-%'), 0,
  'after 48 hours nothing is polled');

-- ── The B5 review (20261222100000_booking_send_review.sql) ──────────────────────────────────
-- B5-R3 and B5-R4: the sender's last word right before a send, under the row's lock. It answers true only while the
-- row is still queued under this claim with the margin left, starts the attempt now and keeps the subject it sends.
select pg_temp.clock('2027-03-04 09:00+00');
select pg_temp.keep('go', pg_temp.row_of('go', null, '2027-03-04 09:00+00', '2027-03-05 09:00+00'));
create temporary table go_claim as select * from public.booking_notifications_claim_ids(array[pg_temp.r('go')], 60);
select pg_temp.clock('2027-03-04 09:00:20+00');
select ok(public.booking_notification_start(pg_temp.r('go'), (select c.claim from pg_temp.go_claim c), 'Neue Buchung: Massage', 15),
  'start: a row queued under its claim with 15 s left may go');
select ok((select n.sent_subject = 'Neue Buchung: Massage' and n.attempted_at = '2027-03-04 09:00:20+00'::timestamptz
    from public.booking_notifications n where n.id = pg_temp.r('go')), 'the attempt starts now, with the exact subject kept (B5-R6)');
select ok(not public.booking_notification_start(pg_temp.r('go'), gen_random_uuid(), 'x', 15), 'never under another claim');
select pg_temp.clock('2027-03-04 09:00:50+00');
select ok(not public.booking_notification_start(pg_temp.r('go'), (select c.claim from pg_temp.go_claim c), 'x', 15),
  'never with less than the margin left on the lease (B5-R4)');
select pg_temp.clock('2027-03-04 09:00:20+00');
update public.booking_notifications set state = 'superseded', last_error = 'cancelled' where id = pg_temp.r('go');
select ok(not public.booking_notification_start(pg_temp.r('go'), (select c.claim from pg_temp.go_claim c), 'x', 15),
  'never once a cancel or a move superseded it between the load and the send (B5-R3)');
select is((select n.sent_subject from public.booking_notifications n where n.id = pg_temp.r('go')), null,
  'the subject goes with the row leaving queued');

-- B5-R5: an id an attempt leaves behind is never taken for a later attempt's e-mail.
select is((select public.booking_notification_done(c.id, c.claim, 'sent', 'rv-lost') from pg_temp.go_claim c), null,
  'a send whose row a cancel superseded changes no state');
select is((select n.previous_provider_ids from public.booking_notifications n where n.id = pg_temp.r('go')), array['rv-lost'],
  'but the row keeps its id');
select pg_temp.keep('again', pg_temp.row_of('again', null, '2027-03-04 09:00+00', '2027-03-05 09:00+00'));
select public.booking_notification_done(c.id, c.claim, 'sent', 'rv-again-1')
  from public.booking_notifications_claim_ids(array[pg_temp.r('again')], 60) c;
update public.booking_notifications set state = 'queued', provider_id = null, delivery = null, sent_at = null, finished_at = null,
    attempts = 0, snapshot = '{"label": "again"}'
  where id = pg_temp.r('again');
select is((select n.previous_provider_ids from public.booking_notifications n where n.id = pg_temp.r('again')), array['rv-again-1'],
  'a reset (the owner''s resend) keeps the id it drops');
select is((select array_agg(o order by o) from public.booking_notification_owned(array['rv-lost', 'rv-again-1', 'rv-free']) o),
  array['rv-again-1', 'rv-lost'], 'booking_notification_owned names both, and not an id no row holds');
select is((select array_agg(o order by o) from public.booking_notification_owned(array['tem-1']) o), array['tem-1'],
  'and an id a sent row holds');

-- The EG1 race of the test review: a row sent this minute is not asked about yet (TEM's state is not final that fast).
select public.booking_notification_done(c.id, c.claim, 'sent', 'rv-fresh')
  from public.booking_notifications_claim_ids(array[pg_temp.r('again')], 60) c;
select is((select count(*)::int from public.booking_notifications_polling(50) p where p.provider_id = 'rv-fresh'), 0,
  'a row sent within the last minute is not polled');
select pg_temp.clock('2027-03-04 09:01:30+00');
select is((select count(*)::int from public.booking_notifications_polling(50) p where p.provider_id = 'rv-fresh'), 1,
  'a minute later it is');

select ok(not public.booking_job_fresh('bookings', 15), 'no heartbeat: not fresh');
select public.booking_heartbeat_beat('bookings', false);
select ok(not public.booking_job_fresh('bookings', 15), 'a run that failed is not fresh');
-- A beat is written by booking_clock() and read by the real now(): this one happens now, not at the fixed clock.
select pg_temp.clock(now()::text);
select public.booking_heartbeat_beat('bookings', true);
select ok(public.booking_job_fresh('bookings', 15), 'a run that ended well is');
select pg_temp.clock('2027-03-04 09:01:30+00');
update public.booking_heartbeat set last_ok_at = now() - interval '16 minutes' where job = 'bookings';
select ok(not public.booking_job_fresh('bookings', 15), 'one older than 15 minutes is not');

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────
select is((select array_agg(f order by f) from unnest(array[
    'booking_notifications_load(uuid[])', 'booking_notification_done(uuid,uuid,text,text,text,boolean)',
    'booking_notifications_polling(integer)', 'booking_notification_delivery(text,text)',
    'booking_heartbeat_beat(text,boolean)', 'booking_notification_start(uuid,uuid,text,integer)',
    'booking_notification_owned(text[])']) f
    where has_function_privilege('anon', ('public.' || f)::regprocedure, 'execute')
      or has_function_privilege('authenticated', ('public.' || f)::regprocedure, 'execute')), null,
  'the sender''s functions are the service role''s alone');
select ok(has_function_privilege('service_role', 'public.booking_notification_done(uuid,uuid,text,text,text,boolean)', 'execute'),
  'the service role may mark a row');
select ok(has_function_privilege('anon', 'public.booking_job_fresh(text,integer)', 'execute'), 'anyone may ask whether a job is fresh');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname in ('booking_notifications_load', 'booking_notification_done',
      'booking_notifications_polling', 'booking_notification_delivery', 'booking_heartbeat_beat', 'booking_job_fresh',
      'worker_call', 'worker_origin_ok', 'booking_notification_attempt', 'booking_notification_start',
      'booking_notification_owned', 'booking_provider_ids_with')
      and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))), null, 'every new function sets search_path = ''''');

select * from finish();
rollback;
