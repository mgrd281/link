-- Limits counted once for the whole site (programme H2.7; docs/PROGRAMME.md). `lib/rate-limit.ts` counts in one server's
-- memory, so somebody spread over several servers gets several times the limit; the routes that send e-mails or let
-- somebody guess a code count here as well.
--
-- What is kept: the limit's name, a key and a number until the window ends, a day at most, then until the next purge,
-- five minutes at most. The key is an HMAC the app server makes of an address, an e-mail address or an account
-- (lib/server/shared-limit.ts): pseudonymous. Without the server's key nobody can read anything back from it, and it is
-- another one every day. A flood of requests, each from an address of its own, leaves a row each (about 250 bytes with the
-- indexes) that only the purge takes away: hence every five minutes and not once an hour.
--
-- New: the table rate_limits (row level security, no policy, functions only); rate_limit_take(limit_name, limit_key,
-- max_count, window_seconds) and rate_limits_purge() for the server; the cron job 'linkyo-purge-rate-limits' (every five
-- minutes). Changes nothing that exists, so it may run while the site is in use: a website that does not know the
-- function never asks for it.
--
-- Tests: supabase/tests/rate_limits.test.sql; ai.test.sql knows the job. Hosted: docs/SUPABASE_SETUP.md. Never apply it
-- to the hosted project without the founder's go-ahead, and not before the privacy policy names these check values. The app
-- behaves without it (missingInDatabase): each server then counts alone, as before.
--
-- Rollback (each server then counts alone again, no web release needed):
--   select cron.unschedule('linkyo-purge-rate-limits');
--   drop function public.rate_limit_take(text, text, integer, integer), public.rate_limits_purge();
--   drop table public.rate_limits;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regnamespace('cron') is null then
    raise exception 'rate_limits needs pg_cron (schema cron)';
  end if;
  if to_regclass('public.rate_limits') is not null then
    raise exception 'rate_limits: public.rate_limits exists already';
  end if;
end;
$$;

-- ── The table ───────────────────────────────────────────────────────────────────────────────
create table public.rate_limits (
  name text not null constraint rate_limits_name check (name ~ '^[a-z][a-z-]{0,39}$'),
  key text not null constraint rate_limits_key check (key ~ '^[A-Za-z0-9_-]{43}$'),
  count integer not null constraint rate_limits_count check (count >= 1),
  ends_at timestamptz not null,
  primary key (name, key)
);
comment on table public.rate_limits is 'How often a key was counted in its window, a day at most. Keys are HMACs made by the app server: pseudonymous, not readable back without its key.';
create index rate_limits_ends on public.rate_limits (ends_at);

alter table public.rate_limits enable row level security;
-- No policies: only the functions below touch it.
revoke all on public.rate_limits from public, anon, authenticated, service_role;

/**
 * Counts one request and says whether it is within the limit (service only): {"ok": boolean, "retryAfter": seconds}.
 * A window starts with a key's first request and ends after `window_seconds`; what is refused neither counts nor makes
 * the window longer. One statement, so two servers at the same moment never both get the last place.
 */
create function public.rate_limit_take(limit_name text, limit_key text, max_count integer, window_seconds integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  moment timestamptz := clock_timestamp();
  taken integer;
  until timestamptz;
begin
  if max_count is null or max_count < 1 or window_seconds is null or window_seconds not between 1 and 86400 then
    raise exception 'linkyo:invalid' using errcode = '22023';
  end if;
  insert into public.rate_limits as r (name, key, count, ends_at)
  values (limit_name, limit_key, 1, moment + make_interval(secs => window_seconds))
  on conflict (name, key) do update
    set count = case when r.ends_at <= moment then 1 else r.count + 1 end,
        ends_at = case when r.ends_at <= moment then excluded.ends_at else r.ends_at end
    where r.ends_at <= moment or r.count < max_count
  returning r.count, r.ends_at into taken, until;
  if taken is not null then
    return jsonb_build_object('ok', true, 'retryAfter', 0);
  end if;
  select r.ends_at into until from public.rate_limits r where r.name = limit_name and r.key = limit_key;
  return jsonb_build_object('ok', false,
    'retryAfter', greatest(1, ceil(extract(epoch from coalesce(until, moment) - moment))::integer));
end;
$$;
revoke execute on function public.rate_limit_take(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_take(text, text, integer, integer) to service_role;

/** Deletes the windows that are over. */
create function public.rate_limits_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from public.rate_limits where ends_at <= now();
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke execute on function public.rate_limits_purge() from public, anon, authenticated;
grant execute on function public.rate_limits_purge() to service_role;

select cron.schedule('linkyo-purge-rate-limits', '*/5 * * * *', 'select public.rate_limits_purge()');
