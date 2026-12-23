-- The whole activity log, page by page (programme D6.7; docs/PROGRAMME.md).
--
-- New: admin_activity_page(before_id, kinds, search_text, actors, about_id, max_rows): entries of public.audit_log, newest
-- first, from `before_id` on backwards (keyset on the primary key, so a new entry never moves a page). `kinds` are LIKE
-- patterns ("customer.%"); `search_text` is looked for as plain text in what was changed and in who did it; `actors` are the
-- e-mail addresses of members whose name matches the search (the console knows the names); `about_id` is one account.
-- Entries of the bookings come only for members with bookings.view, inside the condition, as in admin_activity(integer).
-- admin_activity(integer) stays as it is: the console of before reads it, and the new one while this migration is missing.
--
-- No new index: the primary key serves the pages; a search reads backwards until its page is full. When the log passes
-- about 500,000 entries, measure and add a trigram index.
--
-- Tests: supabase/tests/activity_page.test.sql. Hosted: docs/SUPABASE_SETUP.md. Never apply it to the hosted project
-- without the founder's go-ahead.
--
-- Rollback (the console then shows the last 300 entries again and says so):
--   drop function public.admin_activity_page(bigint, text[], text, text[], uuid, integer);

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null
    or to_regprocedure('public.has_permission(text)') is null
    or to_regclass('public.audit_log') is null then
    raise exception 'activity_pages needs 20261119100200_team.sql first';
  end if;
end;
$$;

-- ── One page of the log ─────────────────────────────────────────────────────────────────────
/**
 * {"rows": [entry, …], "next": "<id>" | null}. An entry has the keys of admin_activity(integer). `next` goes into
 * `before_id` for the page after this one; null on the last page. 1 to 100 entries.
 */
create function public.admin_activity_page(
  before_id bigint default null,
  kinds text[] default null,
  search_text text default null,
  actors text[] default null,
  about_id uuid default null,
  max_rows integer default 50
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  sees_bookings boolean;
  needle text := lower(left(btrim(coalesce(search_text, '')), 80));
  wanted integer := least(greatest(coalesce(max_rows, 50), 1), 100);
  answer jsonb;
begin
  perform public.require_permission('activity.view');
  sees_bookings := public.has_permission('bookings.view');
  with hits as (
    select l.id, l.at, l.actor, l.action, l.target, l.target_id, l.details
    from public.audit_log l
    -- Not "before_id is null or …": a plan kept for every call would then walk down from the newest entry each time.
    where l.id < coalesce(before_id, 9223372036854775807)
      and (sees_bookings or l.action not like 'booking.%')
      and (kinds is null or l.action like any (kinds[1:40]))
      and (about_id is null or l.target_id = about_id)
      and (needle = ''
        or strpos(lower(l.target), needle) > 0
        or strpos(lower(l.actor), needle) > 0
        or l.actor = any (coalesce(actors[1:40], '{}'::text[])))
    order by l.id desc
    limit wanted + 1
  ), placed as (
    select h.*, row_number() over (order by h.id desc) as place from hits h
  )
  select jsonb_build_object(
    'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id::text, 'at', p.at, 'actor', p.actor, 'action', p.action,
      'target', p.target, 'targetId', p.target_id, 'details', p.details
    ) order by p.id desc) filter (where p.place <= wanted), '[]'::jsonb),
    'next', case when count(*) > wanted then (min(p.id) filter (where p.place <= wanted))::text end
  ) into answer
  from placed p;
  return answer;
end;
$$;
revoke execute on function public.admin_activity_page(bigint, text[], text, text[], uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_activity_page(bigint, text[], text, text[], uuid, integer) to authenticated;
