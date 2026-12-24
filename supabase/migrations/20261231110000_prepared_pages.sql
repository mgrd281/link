-- Prepared pages on the server (programme H3.4, phase 1 of ADR 0016): the pages the team builds for a creator are kept
-- for the whole team, published with one button and taken over by the invited creator.
--
-- What is kept: prepared_pages holds a page's working copy and, apart from it, the version that is online;
-- prepared_invites holds who may take it over, as the SHA-256 of the e-mail address (as in the repository today), never
-- the address. Pages prepared in the repository (features/previews) keep working and always come first.
--
-- New: the tables prepared_pages and prepared_invites (row level security, no policy, functions only); eleven functions
-- for the team, admin_prepared_*, each with its permission from role_permissions; prepared_page(slug),
-- prepared_claim(invite, email_sha256, wanted) and queue_prepared_orphans(most) for the server; one policy on
-- storage.objects, so that who edits pages may put pictures into media/prepared/<slug>/. Changes no table, function or
-- policy that exists.
--
-- Tests: supabase/tests/prepared_pages.test.sql; team_mfa.test.sql knows that admin_prepared_delete asks for a fresh
-- code. Hosted: docs/SUPABASE_SETUP.md. Never apply it to the hosted project without the founder's go-ahead. The app
-- behaves without it (missingInDatabase): drafts then stay in the browser, as before.
--
-- Rollback (deletes every page prepared here, not its pictures: empty media/prepared/ through the Storage API or in the
-- dashboard first; download the pages in the team area first):
--   drop policy "media insert prepared" on storage.objects;
--   drop function public.admin_prepared_pages(), public.admin_prepared_page(text), public.admin_prepared_create(jsonb, text),
--     public.admin_prepared_save(text, integer, jsonb), public.admin_prepared_status(text, integer, text),
--     public.admin_prepared_verify(text, integer, boolean), public.admin_prepared_invite(text, text),
--     public.admin_prepared_uninvite(text, uuid), public.admin_prepared_publish(text, integer, jsonb),
--     public.admin_prepared_unpublish(text), public.admin_prepared_delete(text), public.prepared_page(text),
--     public.prepared_claim(text, text, text), public.queue_prepared_orphans(integer),
--     public.prepared_row(public.prepared_pages, boolean);
--   drop table public.prepared_invites, public.prepared_pages;
--   drop function public.prepared_documents(jsonb);

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null or to_regprocedure('public.audit(text,uuid,text,jsonb)') is null then
    raise exception 'prepared_pages needs 20261119100200_team.sql first (public.require_permission, public.audit)';
  end if;
  if to_regprocedure('public.require_step_up(boolean)') is null then
    raise exception 'prepared_pages needs 20261224100000_team_mfa.sql first (public.require_step_up)';
  end if;
  if to_regprocedure('public.username_status(text)') is null then
    raise exception 'prepared_pages needs 20261119100000_core.sql first (public.username_status)';
  end if;
  if not exists (select 1 from storage.buckets b where b.id = 'media') then
    raise exception 'prepared_pages needs 20261123100100_media.sql first (the bucket media)';
  end if;
  if to_regclass('public.prepared_pages') is not null then
    raise exception 'prepared_pages: public.prepared_pages exists already';
  end if;
end;
$$;

-- ── The tables ──────────────────────────────────────────────────────────────────────────────
/** One page per language: an object of de, en, ar, at least one, each { profile, blocks }. */
create function public.prepared_documents(pages jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(pages) is distinct from 'object' then false else
    pages <> '{}'::jsonb and pages - array['de', 'en', 'ar'] = '{}'::jsonb
    and not exists (
      select 1 from jsonb_each(pages) p
      where jsonb_typeof(p.value -> 'profile') is distinct from 'object' or jsonb_typeof(p.value -> 'blocks') is distinct from 'array')
  end;
$$;

create table public.prepared_pages (
  slug text primary key constraint prepared_pages_slug check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  username text not null constraint prepared_pages_username check (username ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$'),
  -- Who it is for, per language.
  name jsonb not null default '{}'::jsonb constraint prepared_pages_name check (
    case when jsonb_typeof(name) = 'object' then name - array['de', 'en', 'ar'] = '{}'::jsonb and octet_length(name::text) <= 1000 else false end),
  theme jsonb not null constraint prepared_pages_theme check (jsonb_typeof(theme) = 'object'),
  pages jsonb not null constraint prepared_pages_pages check (public.prepared_documents(pages)),
  status text not null default 'draft' constraint prepared_pages_status check (status in ('draft', 'ready')),
  verified boolean not null default false,
  -- One more with every change to name, username, theme, pages or the badge; a save, a publish, the approval and the badge
  -- name the version they started from. It starts at the seconds since 2026, not at 1: a link that is deleted and used again
  -- never comes back to a version an open tab still knows.
  version integer not null default (extract(epoch from now() - timestamptz '2026-01-01 00:00:00+00'))::integer,
  -- What the last save asked for, and who (a digest): the same save sent twice, because its answer got lost, is one.
  last_save text,
  -- The version that is online: { username, name, theme, pages, verified }; null while the page is not.
  published jsonb,
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  -- The working copy differs from what is online.
  changed boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  constraint prepared_pages_online check ((published is null) = (published_at is null)),
  constraint prepared_pages_size check (octet_length(pages::text) + octet_length(theme::text) < 1000000)
);
comment on table public.prepared_pages is 'Pages the team prepares for creators: the working copy and the version online under /p/<slug>. Team functions only.';
-- Two pages online never promise the same address.
create unique index prepared_pages_online_username on public.prepared_pages ((published ->> 'username')) where published is not null;

create table public.prepared_invites (
  id uuid primary key default gen_random_uuid(),
  slug text not null references public.prepared_pages (slug) on delete cascade,
  -- SHA-256 of the trimmed, lower-case address (features/previews/private.ts). Never the address.
  email_sha256 text not null constraint prepared_invites_hash check (email_sha256 ~ '^[0-9a-f]{64}$'),
  added_at timestamptz not null default now(),
  added_by uuid references auth.users (id) on delete set null,
  constraint prepared_invites_once unique (slug, email_sha256)
);
comment on table public.prepared_invites is 'Who may take a prepared page over: hashes of e-mail addresses, never the addresses.';
create index prepared_invites_hash_idx on public.prepared_invites (email_sha256);

alter table public.prepared_pages enable row level security;
alter table public.prepared_invites enable row level security;
-- No policies: only the functions below touch them.
revoke all on public.prepared_pages, public.prepared_invites from public, anon, authenticated, service_role;

-- ── Reading, for the team ───────────────────────────────────────────────────────────────────
/** A page as the console reads it; without `whole` each language has its profile only and no blocks (the list). */
create function public.prepared_row(p public.prepared_pages, whole boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', p.slug, 'username', p.username, 'name', p.name, 'theme', p.theme, 'status', p.status, 'verified', p.verified,
    'version', p.version, 'changed', p.changed, 'whole', whole,
    'pages', case when whole then p.pages else (
      select jsonb_object_agg(l.key, jsonb_build_object('profile', l.value -> 'profile', 'blocks', '[]'::jsonb)) from jsonb_each(p.pages) l) end,
    'createdBy', (select u.email from auth.users u where u.id = p.created_by),
    'updatedAt', p.updated_at,
    'updatedBy', (select u.email from auth.users u where u.id = p.updated_by),
    'published', case when p.published is null then null else jsonb_build_object(
      'at', p.published_at, 'by', (select u.email from auth.users u where u.id = p.published_by),
      'username', p.published ->> 'username',
      'locales', (select jsonb_agg(k order by k) from jsonb_object_keys(p.published -> 'pages') k)) end,
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'at', i.added_at, 'by', (select u.email from auth.users u where u.id = i.added_by))
        order by i.added_at, i.id)
      from public.prepared_invites i where i.slug = p.slug), '[]'::jsonb));
$$;
revoke execute on function public.prepared_row(public.prepared_pages, boolean), public.prepared_documents(jsonb) from public, anon, authenticated, service_role;

/** Every prepared page, the one changed last first, without blocks. `activity.view` is the right every role has. */
create function public.admin_prepared_pages() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_permission('activity.view');
  return (select coalesce(jsonb_agg(public.prepared_row(p, false) order by p.updated_at desc, p.slug), '[]'::jsonb) from public.prepared_pages p);
end;
$$;

/** One prepared page with everything on it; null when there is none. */
create function public.admin_prepared_page(page_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_permission('activity.view');
  return (select public.prepared_row(p, true) from public.prepared_pages p where p.slug = page_slug);
end;
$$;

-- ── Changing, for the team ──────────────────────────────────────────────────────────────────
/**
 * A new page: { slug, username, name, theme, pages, verified?, invites?: [hash, …] }. `origin` says where from: 'new', or
 * 'import' (a draft from this browser). Invites and the badge need their own permissions. A link whose pictures still wait
 * for their removal is taken: the removal would take the new page's with it. So is one whose pictures were removed before
 * the page came: they go up again under another link. 500 pages at most. Answers the page.
 */
create function public.admin_prepared_create(draft jsonb, origin text default 'new') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  made public.prepared_pages;
  hashes text[];
begin
  perform public.require_permission('pages.create');
  if jsonb_typeof(draft) is distinct from 'object' or origin is null or origin not in ('new', 'import') then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  if draft ? 'invites' and draft -> 'invites' <> '[]'::jsonb then
    perform public.require_permission('invites.manage');
    if jsonb_typeof(draft -> 'invites') <> 'array' or jsonb_array_length(draft -> 'invites') > 20 then
      raise exception 'linkyo:invalid' using errcode = 'P0001';
    end if;
    select array_agg(distinct h) into hashes from jsonb_array_elements_text(draft -> 'invites') h;
  end if;
  -- One at a time, and never while queue_prepared_orphans() looks for folders without a page.
  perform pg_advisory_xact_lock(hashtextextended('linkyo:prepared_pages', 0));
  if exists (select 1 from public.prepared_pages p where p.slug = draft ->> 'slug')
    or exists (select 1 from public.storage_purge q where q.bucket = 'media' and starts_with(q.prefix, 'prepared/' || (draft ->> 'slug') || '/')) then
    raise exception 'linkyo:slugTaken' using errcode = 'P0001';
  end if;
  -- Its pictures go up before it. The upkeep may have taken them since, when an import stopped for a day and went on.
  if exists (
    select 1 from regexp_matches((draft -> 'pages')::text, '/storage/v1/object/public/media/(prepared/[^"?#\\]+)', 'g') m
    where starts_with(m[1], 'prepared/' || (draft ->> 'slug') || '/')
      and not exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = m[1])) then
    raise exception 'linkyo:slugTaken' using errcode = 'P0001';
  end if;
  if (select count(*) from public.prepared_pages) >= 500 then
    raise exception 'linkyo:limit' using errcode = 'P0001';
  end if;
  insert into public.prepared_pages (slug, username, name, theme, pages, verified, created_by, updated_by)
  values (draft ->> 'slug', draft ->> 'username', coalesce(draft -> 'name', '{}'::jsonb), draft -> 'theme', draft -> 'pages',
    coalesce(draft -> 'verified' = 'true'::jsonb, false) and public.has_permission('creators.verify'), me, me)
  returning * into made;
  insert into public.prepared_invites (slug, email_sha256, added_by) select made.slug, h, me from unnest(hashes) h;
  perform public.audit(case origin when 'import' then 'page.import' else 'page.create' end, null, made.slug);
  return public.prepared_row(made, true);
exception
  when check_violation or not_null_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
end;
$$;

/**
 * Saves what `changes` holds of username, name, theme and pages. `expected` is the version the editor started from:
 * somebody else's save in between is 'linkyo:conflict' and nothing is written. The very same save once more, by the same
 * member and with nothing else in between, is answered as the first one was, and writes nothing. What was approved is
 * what somebody with pages.publish has seen: a change by anybody else takes a page that is 'ready' back to 'draft'. The
 * log gets one entry per member and page in 15 minutes, and one whenever a language came or went or the approval ended.
 * Answers { version, status, updatedAt }.
 */
create function public.admin_prepared_save(page_slug text, expected integer, changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  asked text := md5(concat_ws(' ', auth.uid(), changes));
  old public.prepared_pages;
  saved public.prepared_pages;
begin
  perform public.require_permission('pages.edit');
  if (case when jsonb_typeof(changes) = 'object' then changes - array['username', 'name', 'theme', 'pages'] <> '{}'::jsonb else true end) then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select * into old from public.prepared_pages p where p.slug = page_slug for update;
  if old.slug is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if old.version - 1 = expected and old.last_save = asked then
    return jsonb_build_object('version', old.version, 'status', old.status, 'updatedAt', old.updated_at);
  end if;
  if old.version is distinct from expected then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  update public.prepared_pages p set
    username = case when changes ? 'username' then changes ->> 'username' else p.username end,
    name = case when changes ? 'name' then changes -> 'name' else p.name end,
    theme = case when changes ? 'theme' then changes -> 'theme' else p.theme end,
    pages = case when changes ? 'pages' then changes -> 'pages' else p.pages end,
    status = case when p.status = 'ready' and not public.has_permission('pages.publish') then 'draft' else p.status end,
    version = p.version + 1, last_save = asked, changed = true, updated_at = clock_timestamp(), updated_by = me
  where p.slug = page_slug
  returning * into saved;
  if (select array_agg(k order by k) from jsonb_object_keys(old.pages) k) <> (select array_agg(k order by k) from jsonb_object_keys(saved.pages) k) then
    perform public.audit('page.language', null, page_slug);
  elsif not exists (
    select 1 from public.audit_log l
    where l.action = 'page.edit' and l.target = page_slug and l.actor_id = me and l.at > now() - interval '15 minutes') then
    perform public.audit('page.edit', null, page_slug);
  end if;
  if saved.status <> old.status then
    perform public.audit('page.draft', null, page_slug);
  end if;
  return jsonb_build_object('version', saved.version, 'status', saved.status, 'updatedAt', saved.updated_at);
exception
  when check_violation or not_null_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
end;
$$;

/** 'ready' (may go online) or 'draft'. Nobody approves a version they have not seen: another one than `expected` is 'linkyo:conflict'. */
create function public.admin_prepared_status(page_slug text, expected integer, next_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  old public.prepared_pages;
begin
  perform public.require_permission('pages.publish');
  if next_status is null or next_status not in ('draft', 'ready') then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select * into old from public.prepared_pages p where p.slug = page_slug for update;
  if old.slug is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if old.version is distinct from expected then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  if old.status <> next_status then
    update public.prepared_pages p set status = next_status, updated_at = clock_timestamp(), updated_by = auth.uid() where p.slug = page_slug;
    perform public.audit(case next_status when 'ready' then 'page.ready' else 'page.draft' end, null, page_slug);
  end if;
end;
$$;

/**
 * The badge the creator keeps when they take the page over. Online with the next publish, so it is a new version: nobody
 * publishes it without having seen it, and nobody gives it to a page they have not seen: another version than `expected`
 * is 'linkyo:conflict', also when the badge stands as wanted. Answers { version }.
 */
create function public.admin_prepared_verify(page_slug text, expected integer, is_verified boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  old public.prepared_pages;
begin
  perform public.require_permission('creators.verify');
  if is_verified is null then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select * into old from public.prepared_pages p where p.slug = page_slug for update;
  if old.slug is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if old.version is distinct from expected then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  if old.verified = is_verified then
    return jsonb_build_object('version', old.version);
  end if;
  update public.prepared_pages p set verified = is_verified, version = p.version + 1, last_save = null, changed = true,
      updated_at = clock_timestamp(), updated_by = auth.uid()
    where p.slug = page_slug;
  perform public.audit(case when is_verified then 'page.verify' else 'page.unverify' end, null, page_slug);
  return jsonb_build_object('version', old.version + 1);
end;
$$;

/** One more address that may take the page over; at once, also while the page is online. */
create function public.admin_prepared_invite(page_slug text, email_sha256 text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('invites.manage');
  perform 1 from public.prepared_pages p where p.slug = page_slug for update;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if (select count(*) from public.prepared_invites i where i.slug = page_slug) >= 20 then
    raise exception 'linkyo:limit' using errcode = 'P0001';
  end if;
  insert into public.prepared_invites (slug, email_sha256, added_by) values (page_slug, admin_prepared_invite.email_sha256, auth.uid());
  perform public.audit('invite.add', null, page_slug);
exception
  when unique_violation then
    raise exception 'linkyo:alreadyDone' using errcode = 'P0001';
  when check_violation or not_null_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
end;
$$;

/** Takes an invite back, at once. Who has taken the page over keeps it. */
create function public.admin_prepared_uninvite(page_slug text, invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('invites.manage');
  delete from public.prepared_invites i where i.slug = page_slug and i.id = invite_id;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('invite.remove', null, page_slug);
end;
$$;

/**
 * Puts the page online under /p/<slug>. Only a page that is 'ready', and only the version the member saw. `final_pages` is
 * the same page with its pictures' lasting addresses (the server copied them); it becomes the working copy too. The page
 * goes back to 'draft', so its next version is approved again. Answers the page.
 */
create function public.admin_prepared_publish(page_slug text, expected integer, final_pages jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  old public.prepared_pages;
  saved public.prepared_pages;
begin
  perform public.require_permission('pages.publish');
  select * into old from public.prepared_pages p where p.slug = page_slug for update;
  if old.slug is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if old.version is distinct from expected then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  if old.status <> 'ready' then
    raise exception 'linkyo:notReady' using errcode = 'P0001';
  end if;
  if not public.prepared_documents(final_pages)
    or (select array_agg(k order by k) from jsonb_object_keys(final_pages) k) <> (select array_agg(k order by k) from jsonb_object_keys(old.pages) k) then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  -- An address somebody has, the member's own account included (username_status() leaves that one out), or that is reserved,
  -- can not be promised. One that is online already is: its creator may have it.
  if old.published ->> 'username' is distinct from old.username and (public.username_status(old.username) <> 'ok'
    or exists (select 1 from public.profiles where username = old.username::extensions.citext)) then
    raise exception 'linkyo:usernameTaken' using errcode = 'P0001';
  end if;
  update public.prepared_pages p set
    pages = final_pages,
    version = case when final_pages = p.pages then p.version else p.version + 1 end,
    last_save = null,
    published = jsonb_build_object('username', p.username, 'name', p.name, 'theme', p.theme, 'pages', final_pages, 'verified', p.verified),
    published_at = clock_timestamp(), published_by = me, changed = false, status = 'draft', updated_at = clock_timestamp(), updated_by = me
  where p.slug = page_slug
  returning * into saved;
  perform public.audit('page.publish', null, page_slug);
  return public.prepared_row(saved, true);
exception
  when unique_violation then
    raise exception 'linkyo:usernameTaken' using errcode = 'P0001';
  when check_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
end;
$$;

/** Takes the page offline: its link leads nowhere and nobody can take it over until it is published again. */
create function public.admin_prepared_unpublish(page_slug text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('pages.publish');
  update public.prepared_pages p set published = null, published_at = null, published_by = null, changed = true,
      updated_at = clock_timestamp(), updated_by = auth.uid()
    where p.slug = page_slug and p.published is not null;
  if found then
    perform public.audit('page.unpublish', null, page_slug);
  elsif not exists (select 1 from public.prepared_pages p where p.slug = page_slug) then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
end;
$$;

/**
 * Deletes the page and its invites for good. Its folder goes into the storage purge queue in the same step, so the link stays
 * taken until the pictures are gone. The server that asked removes them right away and the row with them; the row is due only
 * later, for the case that it could not.
 */
create function public.admin_prepared_delete(page_slug text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('pages.delete');
  perform public.require_step_up();
  delete from public.prepared_pages p where p.slug = page_slug;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  insert into public.storage_purge (bucket, prefix, due_at) values ('media', 'prepared/' || page_slug || '/', now() + interval '15 minutes');
  perform public.audit('page.delete', null, page_slug);
end;
$$;

revoke execute on function public.admin_prepared_pages(), public.admin_prepared_page(text), public.admin_prepared_create(jsonb, text),
  public.admin_prepared_save(text, integer, jsonb), public.admin_prepared_status(text, integer, text), public.admin_prepared_verify(text, integer, boolean),
  public.admin_prepared_invite(text, text), public.admin_prepared_uninvite(text, uuid), public.admin_prepared_publish(text, integer, jsonb),
  public.admin_prepared_unpublish(text), public.admin_prepared_delete(text) from public, anon;
grant execute on function public.admin_prepared_pages(), public.admin_prepared_page(text), public.admin_prepared_create(jsonb, text),
  public.admin_prepared_save(text, integer, jsonb), public.admin_prepared_status(text, integer, text), public.admin_prepared_verify(text, integer, boolean),
  public.admin_prepared_invite(text, text), public.admin_prepared_uninvite(text, uuid), public.admin_prepared_publish(text, integer, jsonb),
  public.admin_prepared_unpublish(text), public.admin_prepared_delete(text) to authenticated;

-- ── The page online and the takeover, for the server ────────────────────────────────────────
/** The version online under /p/<slug>: { slug, username, name, theme, pages, verified, invited }; null when there is none. */
create function public.prepared_page(page_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select p.published || jsonb_build_object('slug', p.slug, 'invited', exists (select 1 from public.prepared_invites i where i.slug = p.slug))
  from public.prepared_pages p where p.slug = page_slug and p.published is not null;
$$;

/**
 * What a new account gets, as features/previews/claim.ts decides it for the pages in the repository: { kind: 'mismatch' }
 * for an invite of a page this address was not invited to; { kind: 'match', … } with the page that invited it (without a
 * link the one made first, whatever is published again); { kind: 'reserved' } when the wanted name belongs to a page made
 * for somebody; else { kind: 'none' }. Pages online only.
 */
create function public.prepared_claim(invite text, email_sha256 text, wanted text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('kind', 'mismatch') from public.prepared_pages p
      where p.slug = prepared_claim.invite and p.published is not null
        and not exists (select 1 from public.prepared_invites i where i.slug = p.slug and i.email_sha256 = prepared_claim.email_sha256)),
    (select p.published || jsonb_build_object('kind', 'match', 'slug', p.slug)
      from public.prepared_invites i join public.prepared_pages p on p.slug = i.slug and p.published is not null
      where i.email_sha256 = prepared_claim.email_sha256
      order by (p.slug is not distinct from prepared_claim.invite) desc, p.created_at, p.slug limit 1),
    (select jsonb_build_object('kind', 'reserved') from public.prepared_pages p
      where p.published ->> 'username' = lower(btrim(prepared_claim.wanted))
        and exists (select 1 from public.prepared_invites i where i.slug = p.slug)),
    jsonb_build_object('kind', 'none'));
$$;
revoke execute on function public.prepared_page(text), public.prepared_claim(text, text, text) from public, anon, authenticated;
grant execute on function public.prepared_page(text), public.prepared_claim(text, text, text) to service_role;

-- ── Pictures ────────────────────────────────────────────────────────────────────────────────
-- A prepared page's pictures belong to the page, not to the member who uploaded them: media/prepared/<slug>/<yyyy>/….
-- They stay when the member goes, and all of them go with the page (the server removes the folder through the Storage
-- API). Nobody may change or delete there with a browser's rights. The folder has the shape of a link, so the server's
-- upkeep finds it when it never gets a page: pictures are uploaded before a draft from a browser becomes one.
create policy "media insert prepared" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'media' and (storage.foldername(name))[1] = 'prepared'
    and (storage.foldername(name))[2] ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' and public.has_permission('pages.edit')
  );

/**
 * Folders below media/prepared/ without a page, whose newest picture is over a day old, go into the storage purge queue, at
 * most `most` of them, the oldest first (an import that stopped half way; a picture that went up while its page was being
 * deleted). Called by the server's upkeep before it works through that queue. Answers how many.
 */
create function public.queue_prepared_orphans(most integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  queued integer;
begin
  -- Nobody makes a page for one of these links meanwhile (admin_prepared_create).
  perform pg_advisory_xact_lock(hashtextextended('linkyo:prepared_pages', 0));
  insert into public.storage_purge (bucket, prefix)
    select 'media', 'prepared/' || f.slug || '/'
    from (
      select split_part(o.name, '/', 2) as slug, max(greatest(o.created_at, o.updated_at)) as newest
      from storage.objects o where o.bucket_id = 'media' and o.name like 'prepared/%/%' group by 1) f
    -- Only what is a link: an empty name would queue the folder of every page.
    where f.slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' and f.newest < now() - interval '1 day'
      and not exists (select 1 from public.prepared_pages p where p.slug = f.slug)
      and not exists (select 1 from public.storage_purge q where q.bucket = 'media' and q.prefix = 'prepared/' || f.slug || '/')
    order by f.newest, f.slug limit greatest(coalesce(most, 0), 0);
  get diagnostics queued = row_count;
  return queued;
end;
$$;
revoke execute on function public.queue_prepared_orphans(integer) from public, anon, authenticated;
grant execute on function public.queue_prepared_orphans(integer) to service_role;
