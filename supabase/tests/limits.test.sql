-- Limits (ADR 0096, no migration): a gallery of 50 photos and an events block of 100 dates, every text at
-- its maximum and hard to compress, fit a page (site_size), reach visitors whole through public_page() and
-- fit a proposal (proposal_size). Supabase holds no per-block cap: the app's schema is the authority.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file (temporary, called as postgres only) ──────────────────────────────
/**
 * Arabic text that does not compress: hex digits of a chain of hashes mapped to 16 Arabic letters, a new
 * hash every 32 letters, so no stretch repeats inside a text or between two texts with different seeds.
 */
create function pg_temp.arabic(seed text, size integer) returns text
language sql immutable as $$
  select left(string_agg(translate(md5(seed || ':' || k), '0123456789abcdef', 'ابتثجحخدذرزسشصضط'), '' order by k), size)
  from generate_series(1, (size + 31) / 32) as k;
$$;

/** A picture as the editor stores it: a Storage address in the owner's folder, a 300-letter alt, its size and tone. */
create function pg_temp.picture(seed text) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'src', 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/media/a6000000-0000-4000-8000-000000000001/2026/'
      || md5(seed)::uuid || '.webp',
    'alt', pg_temp.arabic(seed, 300),
    'w', 1600, 'h', 1067, 'tone', 'dark', 'focal', jsonb_build_array(0.5, 0.4));
$$;

/**
 * The worst plausible page of ADR 0096, freshly built on every call (as a save sends it): a full gallery
 * first, then a full date list with an Arabic name, city and venue at their maximum and a picture per date.
 */
create function pg_temp.full_page() returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'profile', jsonb_build_object('displayName', 'نور', 'bio', pg_temp.arabic('bio', 160), 'avatar', pg_temp.picture('avatar')),
    'blocks', jsonb_build_array(
      jsonb_build_object('id', 'photos', 'type', 'gallery', 'title', pg_temp.arabic('photos', 80),
        'images', (select jsonb_agg(pg_temp.picture('photo-' || n) order by n) from generate_series(1, 50) as n)),
      jsonb_build_object('id', 'tour', 'type', 'events', 'title', pg_temp.arabic('tour', 80),
        'items', (select jsonb_agg(jsonb_build_object(
            'date', to_char(date '2027-01-03' + (n - 1) * 3, 'YYYY-MM-DD'),
            'time', (18 + n % 4)::text || ':30',
            'name', pg_temp.arabic('name-' || n, 120),
            'city', pg_temp.arabic('city-' || n, 80),
            'venue', pg_temp.arabic('venue-' || n, 120),
            'url', 'https://tickets.example.com/shows/' || n,
            'status', (array['onsale', 'few', 'soldout'])[1 + n % 3],
            'image', pg_temp.picture('show-' || n)) order by n)
          from generate_series(1, 100) as n))));
$$;

-- Nour tours with 100 dates and shows 50 photos; her page is finished and her address confirmed.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  ('a6000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nour@example.com', '{"username":"nour-tour","locale":"ar"}', '{}', now(), now(), now());

-- ── 1. The page is the raw worst case, and none of its text repeats ─────────────────────────
select is(jsonb_array_length(pg_temp.full_page() #> '{blocks,0,images}'), 50, 'the gallery holds 50 photos');
select is(jsonb_array_length(pg_temp.full_page() #> '{blocks,1,items}'), 100, 'the events block holds 100 dates');
select ok((select bool_and(char_length(i ->> 'alt') = 300) from jsonb_array_elements(pg_temp.full_page() #> '{blocks,0,images}') i),
  'every photo has a 300-letter alt text');
select ok((
    select bool_and(char_length(i ->> 'name') = 120 and char_length(i ->> 'city') = 80 and char_length(i ->> 'venue') = 120
      and char_length(i #>> '{image,alt}') = 300 and octet_length(i ->> 'name') = 240)
    from jsonb_array_elements(pg_temp.full_page() #> '{blocks,1,items}') i),
  'every date has its name, city and venue at their maximum in Arabic (two bytes a letter) and a picture');
select is((
    select count(distinct t)::int from (
      select i ->> 'alt' from jsonb_array_elements(pg_temp.full_page() #> '{blocks,0,images}') i
      union all
      select v.t from jsonb_array_elements(pg_temp.full_page() #> '{blocks,1,items}') i,
        lateral (values (i ->> 'name'), (i ->> 'city'), (i ->> 'venue'), (i #>> '{image,alt}')) v (t)
    ) texts (t)),
  450, 'no two of its 450 texts are the same (repeated text would compress to nothing and prove nothing)');
select ok(octet_length(pg_temp.full_page()::text) between 150000 and 1000000,
  'the page is 150 KB to 1 MB of JSON: the raw worst case of ADR 0096 is really there');

-- ── 2. It fits a page: site_size holds ──────────────────────────────────────────────────────
select lives_ok($$
  insert into public.sites (profile_id, onboarded, theme, page)
  values ('a6000000-0000-4000-8000-000000000001', true, '{"template":"nocturne"}', pg_temp.full_page())
$$, 'a page with a full gallery and a full date list is saved (site_size holds)');
select is((select page -> 'blocks' from public.sites where profile_id = 'a6000000-0000-4000-8000-000000000001'),
  pg_temp.full_page() -> 'blocks', 'and stored whole');
select throws_ok($$
  update public.sites
  set page = pg_temp.full_page() || jsonb_build_object('blocks',
    (select jsonb_agg(pg_temp.full_page() #> '{blocks,1}') from generate_series(1, 8)))
  where profile_id = 'a6000000-0000-4000-8000-000000000001'
$$, '23514', 'new row for relation "sites" violates check constraint "site_size"',
  'while eight full date lists on one page (over 1 MB) are still refused: site_size stays the guard');

-- ── 3. Visitors get every photo and every date: nothing in SQL truncates ────────────────────
create temporary table expected (blocks jsonb not null) on commit drop;
insert into expected select pg_temp.full_page() -> 'blocks';
grant select on expected to anon;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select is(jsonb_array_length(public.public_page('nour-tour') #> '{page,blocks,0,images}'), 50, 'visitors get all 50 photos');
select is(jsonb_array_length(public.public_page('nour-tour') #> '{page,blocks,1,items}'), 100, 'and all 100 dates');
select is(public.public_page('nour-tour') #> '{page,blocks}', (select blocks from expected),
  'with every text and picture as saved');
reset role;

-- ── 4. The same page fits a proposal: proposal_size holds ───────────────────────────────────
-- An order for the team's page service, inserted like the fixtures of billing.test.sql.
insert into public.orders (profile_id, customer_email, package, status, locale, amount_cents, vat_mode, early_start,
    start_after, promised_due_at, due_at, revisions_allowed, stripe_session_id, confirmation_sent_at, briefing) values
  ('a6000000-0000-4000-8000-000000000001', 'nour@example.com', 'premium', 'in_progress', 'ar', 4999, 'standard19', false,
    now(), now() + interval '10 days', now() + interval '10 days', 2, 'cs_limits_full', now(), '{}');

select lives_ok($$
  insert into public.site_proposals (order_id, profile_id, round, status, page, theme)
  values ((select id from public.orders where stripe_session_id = 'cs_limits_full'),
    'a6000000-0000-4000-8000-000000000001', 0, 'draft', pg_temp.full_page(), '{"template":"nocturne"}')
$$, 'the team can propose the same page (proposal_size holds)');
select is((select p.page from public.site_proposals p join public.orders o on o.id = p.order_id
    where o.stripe_session_id = 'cs_limits_full'),
  pg_temp.full_page(), 'and the proposal keeps it whole');

select * from finish();
rollback;
