-- Page versions the creator can restore (ADR 0120, docs/DECISIONS/0120-version-history.md).
--
-- The history itself is as old as the schema (20261119100000_core.sql): public.site_versions, written only by the
-- trigger sites_history, read by the owner through row-level security. Before a change of the page or its look, the
-- trigger keeps the row as it was ({page, theme, legal}), at most once per ten minutes of editing, the newest 30 per
-- account. Settings › Versionen (the dashboard) now lists them and restores one into the working copy, through the
-- normal save, so a restore is an edit like any other (undo, autosave, manual publishing).
--
-- New:
-- - visitors (anon) lose select on site_versions (row-level security gave them no row already);
-- - site_versions.saved_at: when the kept state was saved (the row's updated_at). created_at says when it was
--   replaced, which can be days later; the dashboard dates a version by saved_at (rows from before this migration
--   have none and are dated by created_at).
-- - keep_my_page_version(): the caller's page as it is now becomes the newest version, whatever the ten minutes say,
--   unless the newest version already holds it. The dashboard calls it right before a restore, so the state the
--   restore replaces is always in the list, and restoring it again undoes the restore.
-- Replaced, body copied whole from 20261119100000_core.sql plus saved_at: sites_history() (same trigger, same rule:
-- ten minutes, 30 versions, a change of the legal notice alone keeps nothing). Publishing keeps nothing either
-- (ADR 0120: the published copy is site_releases, and "Änderungen verwerfen" brings it back).
-- Tests: supabase/tests/version_history.test.sql (manual_publishing unchanged).
--
-- Rollback: drop function public.keep_my_page_version(); create sites_history() again as the core migration has it;
-- alter table public.site_versions drop column saved_at; grant select on public.site_versions to anon. The dashboard then lists versions dated by created_at and
-- answers "could not keep" before a restore (it restores nothing then).

-- ── Who reads it ────────────────────────────────────────────────────────────────────────────
-- Row-level security already gave visitors no row (the one policy is for accounts); now they cannot read the table at
-- all, as with site_releases.
revoke select on public.site_versions from anon;

-- ── When a kept state was saved ─────────────────────────────────────────────────────────────
alter table public.site_versions add column saved_at timestamptz;
comment on column public.site_versions.saved_at is
  'When the kept state was saved (the sites row''s updated_at then); null for versions kept before 20261212100000.';

-- Autosave writes often; keep one version per ten minutes of editing, at most 30 per account.
create or replace function public.sites_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.page is distinct from new.page or old.theme is distinct from new.theme then
    if not exists (
      select 1 from public.site_versions
      where profile_id = old.profile_id and created_at > now() - interval '10 minutes'
    ) then
      insert into public.site_versions (profile_id, snapshot, saved_at)
        values (old.profile_id, jsonb_build_object('page', old.page, 'theme', old.theme, 'legal', old.legal), old.updated_at);
      delete from public.site_versions
        where profile_id = old.profile_id
          and id not in (
            select id from public.site_versions where profile_id = old.profile_id
            order by created_at desc, id desc limit 30
          );
    end if;
  end if;
  return new;
end;
$$;

-- ── Before a restore: the page as it is now ─────────────────────────────────────────────────
/**
 * Keeps the caller's page as it is now ({page, theme, legal}, dated by the row's updated_at) as the newest version,
 * unless the newest version already holds the same page and theme; then trims to the newest 30, as the trigger does.
 * Answers when the kept state was saved. Raises linkyo:notFound without a page, linkyo:forbidden for an account that
 * is not active (it cannot save either). Writes only the caller's own history; nothing else changes (the row, its
 * updated_at and the published copy stay).
 */
create function public.keep_my_page_version() returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  site public.sites%rowtype;
  newest jsonb;
begin
  if me is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if not public.is_active(me) then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;
  select * into site from public.sites where profile_id = me;
  if site.profile_id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  select v.snapshot into newest from public.site_versions v
    where v.profile_id = me order by v.created_at desc, v.id desc limit 1;
  if newest is not null and newest -> 'page' = site.page and newest -> 'theme' = site.theme then
    return site.updated_at;
  end if;
  insert into public.site_versions (profile_id, snapshot, saved_at)
    values (me, jsonb_build_object('page', site.page, 'theme', site.theme, 'legal', site.legal), site.updated_at);
  delete from public.site_versions
    where profile_id = me
      and id not in (
        select id from public.site_versions where profile_id = me
        order by created_at desc, id desc limit 30
      );
  return site.updated_at;
end;
$$;

revoke execute on function public.keep_my_page_version() from public, anon;
grant execute on function public.keep_my_page_version() to authenticated;
