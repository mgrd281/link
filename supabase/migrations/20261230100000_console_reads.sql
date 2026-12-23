-- The team console's reads, page by page and counted by the database (programme H2.4; docs/PROGRAMME.md). Until now a
-- console screen loaded every customer with every sign-in of 30 days, invoices and notes (admin_customers) and counted in
-- the browser.
--
-- New, for signed-in team members (each checks its own right first):
--   admin_customers_page(search_text, plans, statuses, place, sort, page, size, after)  -- customers.view: one page
--   admin_customer(target)                                 -- customers.view: one customer, whole
--   admin_customer_lookup(target, page_name)               -- customers.view or bookings.view: a name
--   admin_overview(range_days, months)                     -- customers.view or analytics.view: figures
--   admin_analytics()                                      -- analytics.view: figures
--   admin_sign_ins_page(pane, page, size)                  -- security.view: one page of the log
-- Internal, callable by nobody: customer_name(…), page_views30(), customer_base(ids), customers_found(…),
-- sign_in_flags(since), customer_rows(…).
-- Replaced: admin_customers(), the whole list, which the console of before reads and the new one while this migration is
-- missing: one line, so that one odd page no longer stops it (at the end of this file). admin_page_stats() and
-- admin_blocked_ips() stay as they are. No table, no right and no row changes, so it may run while the site is in use.
--
-- The rules are those of the console (features/admin/customers/{model,stats,trends}.ts); console_reads.test.sql compares
-- the answers with admin_customers(). Prices stay in the web: the database says who pays, not how much.
--
-- No new index. A member's question may take 8 s (`statement_timeout` of `authenticated`). Processor time on the local
-- stack, with pages of 2 KB and ten sign-ins per account: with 20,000 accounts 0.15 s for a page of the list, 0.4 s
-- with a search, 0.6 s for Overview, 0.6 s for Analytics and 1.2 s for the log; with 200,000 accounts 2, 4.5, 7, 8 and
-- 14 s. So the log gets too slow first, at about a million sign-ins in 30 days: then keep a sign-in's flags in a column
-- when it is recorded. An index for the search needs the name in a column of its own first: it stands in `sites.page`.
--
-- Tests: supabase/tests/console_reads.test.sql. Hosted: docs/SUPABASE_SETUP.md. Never apply it to the hosted project
-- without the founder's go-ahead.
--
-- Rollback (the console then loads the whole list again, no web release needed; admin_customers() keeps its new line):
--   drop function public.admin_customers_page(text, text[], text[], text, text, integer, integer, uuid),
--     public.admin_customer(uuid), public.admin_customer_lookup(uuid, text), public.admin_overview(integer, integer),
--     public.admin_analytics(), public.admin_sign_ins_page(text, integer, integer);
--   drop function public.customer_rows(uuid[], boolean, boolean), public.sign_in_flags(timestamptz),
--     public.customers_found(text, text[], text[], text, boolean, boolean), public.customer_base(uuid[]),
--     public.page_views30(), public.customer_name(jsonb, text);

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null
    or to_regprocedure('public.has_permission(text)') is null
    or to_regprocedure('public.admin_customers()') is null then
    raise exception 'console_reads needs 20261119100200_team.sql first';
  end if;
  if to_regclass('public.entitlements') is null or to_regclass('public.cancellations') is null then
    raise exception 'console_reads needs 20261123100200_billing.sql first';
  end if;
  if to_regclass('public.page_stats') is null or to_regprocedure('public.berlin_today()') is null then
    raise exception 'console_reads needs 20261125100000_page_stats.sql first';
  end if;
  if not exists (select 1 from public.role_permissions r where r.permission = 'orders.view') then
    raise exception 'console_reads needs 20261124100100_admin_money.sql first';
  end if;
end;
$$;

-- ── The rules every read shares (internal) ──────────────────────────────────────────────────
-- The first five are read like views: without `security definer` and `set search_path` Postgres writes them into the
-- question that asks them, so one customer costs one customer's rows, and what nobody asks for is not worked out. That is
-- safe here only: nobody may call them, and the functions below that do run as the owner with an empty search_path.

/** A customer's name: the page's, else the page's address. A page takes 60 letters; what is longer came past the app. */
create function public.customer_name(page jsonb, username text) returns text
language sql immutable as $$
  select left(coalesce(nullif(page #>> '{profile,displayName}', ''), username), 120);
$$;

/** The 'page' rows of the last 30 Berlin days (as admin_page_stats): one per page and day. */
create function public.page_views30() returns table (profile_id uuid, views integer, clicks integer)
language sql stable as $$
  select s.profile_id, s.views, s.clicks
  from public.page_stats s
  where s.dimension = 'page' and s.day between (select public.berlin_today()) - 29 and (select public.berlin_today());
$$;

/**
 * These accounts (`ids`; null: every one) with what the figures and the list are made of; no note, no sign-in. An account
 * pays Linkyo from `pays_from` until `pays_until` (`revenueAt`): Pro through Stripe, no trial; both null for everybody
 * else. Creators write `sites.page` and `sites.theme` themselves, past the app if they like: a `blocks` that is no list
 * counts as none, and a kind or template that is no key of ours as "other".
 */
create function public.customer_base(ids uuid[] default null) returns table (
  id uuid, username text, name text, email text, locale text, created_at timestamptz, last_seen_at timestamptz, status text,
  verified boolean, plan text, sub_status text, stripe boolean, started_at timestamptz, renews_at timestamptz,
  trial_ends_at timestamptz, canceled_at timestamptz, pays_from timestamptz, pays_until timestamptz, country text,
  device jsonb, kind text, template text, blocks integer, onboarded boolean)
language sql stable as $$
  select p.id, p.username::text, public.customer_name(s.page, p.username::text), u.email::text, p.locale, p.created_at,
    coalesce(p.last_seen_at, p.created_at), p.status::text, p.verified,
    coalesce(sub.plan::text, 'free'), sub.status::text, stripe.profile_id is not null,
    sub.started_at, sub.renews_at, sub.trial_ends_at, sub.canceled_at,
    case when sub.plan = 'pro' and stripe.profile_id is not null and sub.status in ('active', 'past_due', 'canceled')
      then coalesce(sub.started_at, p.created_at) end,
    case when sub.plan = 'pro' and stripe.profile_id is not null and sub.status in ('active', 'past_due', 'canceled')
      then case when sub.status = 'canceled' then sub.canceled_at else 'infinity' end end,
    coalesce(latest.country, ''), latest.device,
    case when s.kind ~ '^[a-z][a-z0-9-]*$' then s.kind else 'other' end,
    case when coalesce(s.theme ->> 'template', '') = '' then ''
      when left(s.theme ->> 'template', 41) ~ '^[a-z][a-z0-9-]{0,39}$' then s.theme ->> 'template' else 'other' end,
    case when jsonb_typeof(s.page -> 'blocks') = 'array' then jsonb_array_length(s.page -> 'blocks') else 0 end,
    coalesce(s.onboarded, false)
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join public.sites s on s.profile_id = p.id
  left join public.subscriptions sub on sub.profile_id = p.id
  left join (
    select distinct e.profile_id from public.entitlements e
    where e.source = 'stripe' and e.status in ('active', 'past_due') and e.stripe_subscription_id is not null
  ) stripe on stripe.profile_id = p.id
  left join (
    -- In one walk along the index, not once per account: with most of the log about one account (somebody types wrong codes
    -- for it) Postgres would else read the whole log for each of the others.
    select distinct on (l.profile_id) l.profile_id, l.country, l.device from public.sign_ins l
    where l.result = 'success' and (ids is null or l.profile_id = any (ids))
    order by l.profile_id, l.at desc
  ) latest on latest.profile_id = p.id
  where ids is null or p.id = any (ids);
$$;

/**
 * Every account, and whether a search (`needle`, in lower case) and the filters leave it. A state counts for a member who
 * may see money, a sign-in's address for one who may see sign-ins.
 */
create function public.customers_found(needle text, plans text[], statuses text[], place text, billing boolean, security boolean)
returns table (id uuid, country text, created_at timestamptz, last_seen_at timestamptz, started_at timestamptz,
  pays_from timestamptz, pays_until timestamptz, fits boolean)
language sql stable as $$
  select b.id, b.country, b.created_at, b.last_seen_at, b.started_at, b.pays_from, b.pays_until,
    (plans is null or cardinality(plans) = 0 or b.plan = any (plans[1:10]))
    and (statuses is null or cardinality(statuses) = 0
      or (billing and b.sub_status = any (statuses[1:10]))
      or (b.status = 'suspended' and 'suspended' = any (statuses[1:10])))
    and (coalesce(place, '') = '' or b.country = place)
    and (needle = ''
      or strpos(lower(b.name), needle) > 0
      or strpos(lower(b.email), needle) > 0
      or strpos(b.username, needle) > 0
      or (security and needle ~ '^[0-9a-f:.]+$'
        and exists (select 1 from public.sign_ins l where l.profile_id = b.id and starts_with(host(l.ip), needle))))
  from public.customer_base() b;
$$;

/**
 * The sign-ins of the log since `since` (null: all of them) with what is odd about each (`riskFlags`), seen from the
 * account's earlier ones: a blocked address; a device or a country it never signed in with before; three failures in the
 * hour before, or a failure after two of them. The log is read once: somebody who types wrong codes for a month must not
 * make it slower than the rest. A successful sign-in is never before the first one of its own device or country, so it
 * is new when it is that one. The failures of the hour before are those up to this moment without those of this moment.
 */
create function public.sign_in_flags(since timestamptz default null)
returns table (id uuid, profile_id uuid, at timestamptz, result text, flags text[])
language sql stable as $$
  select l.id, l.profile_id, l.at, l.result, array_remove(array[
    case when exists (select 1 from public.blocked_ips b where b.ip = l.ip) then 'blocked-ip' end,
    case when l.result = 'success' and l.first_success < l.at and l.first_device = l.at
      and (l.signature is null or l.first_signature = l.at) then 'new-device' end,
    case when l.result = 'success' and l.first_success < l.at and l.country is not null and l.first_country = l.at then 'new-country' end,
    case when l.failed_hour >= 3 or (l.result = 'failed' and l.failed_hour >= 2) then 'failed-burst' end
  ], null)
  from (
    select s.*,
      min(s.at) filter (where s.result = 'success') over (partition by s.profile_id) as first_success,
      min(s.at) filter (where s.result = 'success') over (partition by s.profile_id, s.device_id) as first_device,
      min(s.at) filter (where s.result = 'success') over (partition by s.profile_id, s.signature) as first_signature,
      min(s.at) filter (where s.result = 'success') over (partition by s.profile_id, s.country) as first_country,
      count(*) filter (where s.result = 'failed') over (partition by s.profile_id order by s.at range between interval '1 hour' preceding and current row)
        - count(*) filter (where s.result = 'failed') over (partition by s.profile_id order by s.at range between current row and current row) as failed_hour
    from public.sign_ins s
    where since is null or s.profile_id in (select r.profile_id from public.sign_ins r where r.at >= since)
  ) l
  where since is null or l.at >= since;
$$;

/**
 * These customers in this order, each with the keys of an admin_customers() element. City, sign-ins, notes and invoices stay
 * empty; "invoiceCount" says how many invoices there are.
 */
create function public.customer_rows(ids uuid[], billing boolean, measured boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'name', b.name, 'email', b.email, 'username', b.username, 'locale', b.locale, 'country', b.country,
    'createdAt', b.created_at, 'lastSeenAt', b.last_seen_at, 'status', b.status, 'verified', b.verified,
    'subscription', jsonb_build_object(
      'plan', b.plan,
      'status', case when billing then b.sub_status end,
      'source', case when billing then case when b.stripe then 'stripe' when b.plan = 'pro' then 'team' end end,
      'startedAt', case when billing then b.started_at end,
      'renewsAt', case when billing then b.renews_at end,
      'trialEndsAt', case when billing then b.trial_ends_at end,
      'canceledAt', case when billing then b.canceled_at end,
      'invoiceCount', case when billing then (select count(*) from public.invoices i where i.profile_id = b.id) else 0 end,
      'invoices', '[]'::jsonb),
    'usage', jsonb_build_object('kind', b.kind, 'template', b.template, 'blocks', b.blocks, 'onboarded', b.onboarded,
      'views30', case when measured then (select coalesce(sum(v.views), 0) from public.page_views30() v where v.profile_id = b.id) else 0 end,
      'clicks30', case when measured then (select coalesce(sum(v.clicks), 0) from public.page_views30() v where v.profile_id = b.id) else 0 end),
    'logins', '[]'::jsonb, 'notes', '[]'::jsonb) order by x.at_place), '[]'::jsonb)
  from unnest(ids) with ordinality x(id, at_place)
  join public.customer_base(ids) b on b.id = x.id);
end;
$$;

revoke execute on function public.customer_name(jsonb, text), public.page_views30(), public.customer_base(uuid[]),
  public.customers_found(text, text[], text[], text, boolean, boolean), public.sign_in_flags(timestamptz),
  public.customer_rows(uuid[], boolean, boolean)
  from public, anon, authenticated, service_role;

-- ── One page of the customers ───────────────────────────────────────────────────────────────
/**
 * {"now", "total", "page", "countries", "viewsMeasured", "rows"}: the customers a search and the filters leave, `size` (1
 * to 100) of them, as customer_rows() gives them. A page past the end is the last one, and "page" says which was given.
 * "countries" are those of all customers (the filter's list). `sort`: newest, lastSeen, revenue, views, or started (the
 * plans' newest first; the list of the subscriptions).
 *
 * To read all of them (the CSV file), ask with `after`: first 00000000-0000-0000-0000-000000000000, then the last id of
 * the answer before, until one has fewer than `size` rows. Pages are cut anew each time, so somebody who signs in between
 * two of them moves past the reader; by their ids nobody moves. The order is then the ids', `sort` and `page` do not
 * count, and the answer is {"now", "viewsMeasured", "rows"}.
 */
create function public.admin_customers_page(
  search_text text default null,
  plans text[] default null,
  statuses text[] default null,
  place text default null,
  sort text default 'newest',
  page integer default 0,
  size integer default 25,
  after uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  moment timestamptz := now();
  billing boolean;
  security boolean;
  measured boolean;
  needle text := lower(left(btrim(coalesce(search_text, '')), 80));
  wanted integer := least(greatest(coalesce(size, 25), 1), 100);
  by_views boolean;
  ids uuid[];
  answer jsonb;
begin
  perform public.require_permission('customers.view');
  billing := public.has_permission('billing.view');
  security := public.has_permission('security.view');
  measured := public.has_permission('analytics.view')
    and exists (select 1 from public.page_stats s where s.dimension = 'page');
  answer := jsonb_build_object('now', moment, 'viewsMeasured', measured);
  if after is not null then
    ids := array(
      select f.id from public.customers_found(needle, plans, statuses, place, billing, security) f
      where f.fits and f.id > after order by f.id limit wanted);
    return answer || jsonb_build_object('rows', public.customer_rows(ids, billing, measured));
  end if;
  -- Which ones first: their pages, invoices and views are read for these alone.
  by_views := coalesce(sort = 'views' and measured, false);
  with base as materialized (
    select f.id, f.country, f.created_at, f.fits,
      case when sort = 'lastSeen' then f.last_seen_at when sort = 'started' and billing then f.started_at end as latest,
      case when by_views then coalesce(v.views, 0)
        when sort = 'revenue' and billing then coalesce(f.pays_from <= moment and f.pays_until > moment, false)::integer end as most
    from public.customers_found(needle, plans, statuses, place, billing, security) f
    left join (select d.profile_id, sum(d.views) as views from public.page_views30() d group by 1) v on by_views and v.profile_id = f.id
  ), counted as (
    select count(*)::integer as total from base b where b.fits
  ), chosen as (
    select c.total, least(greatest(coalesce(admin_customers_page.page, 0), 0), greatest(ceil(c.total::numeric / wanted)::integer - 1, 0)) as page
    from counted c
  )
  select array(select b.id from base b where b.fits
      order by b.latest desc nulls last, b.most desc nulls last, b.created_at desc, b.id offset c.page * wanted limit wanted),
    answer || jsonb_build_object('total', c.total, 'page', c.page, 'countries', coalesce(
      (select jsonb_agg(x.country order by x.country) from (select distinct b.country from base b where b.country <> '') x), '[]'::jsonb))
  into ids, answer from chosen c;
  return answer || jsonb_build_object('rows', public.customer_rows(ids, billing, measured));
end;
$$;

-- ── One customer, whole ─────────────────────────────────────────────────────────────────────
/**
 * {"now", "viewsMeasured", "customer"}: the customer as admin_customers() gives them, with the page's views and taps of 30
 * days where they are measured; "customer" is null when there is no such account.
 */
create function public.admin_customer(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  billing boolean;
  security boolean;
  measured boolean;
begin
  perform public.require_permission('customers.view');
  billing := public.has_permission('billing.view');
  security := public.has_permission('security.view');
  measured := public.has_permission('analytics.view')
    and exists (select 1 from public.page_stats s where s.dimension = 'page');
  return jsonb_build_object('now', now(), 'viewsMeasured', measured, 'customer', (
    select jsonb_build_object(
      'id', p.id,
      'name', public.customer_name(s.page, p.username::text),
      'email', u.email,
      'username', p.username::text,
      'locale', p.locale,
      'country', coalesce(latest.country, ''),
      'city', latest.city,
      'createdAt', p.created_at,
      'lastSeenAt', coalesce(p.last_seen_at, p.created_at),
      'status', p.status,
      'verified', p.verified,
      'subscription', jsonb_build_object(
        'plan', coalesce(sub.plan, 'free'),
        'status', case when billing then sub.status end,
        'source', case when billing then
          case when stripe.subscription is not null then 'stripe' when sub.plan = 'pro' then 'team' end end,
        'cancelAtPeriodEnd', case when billing and stripe.subscription is not null
          then stripe.cancel_at_period_end or stripe.cancel_at is not null end,
        'endsAt', case when billing and stripe.subscription is not null
          then coalesce(stripe.cancel_at, case when stripe.cancel_at_period_end then stripe.current_period_end end) end,
        'cancelledByCustomer', case when billing and stripe.subscription is not null then exists (
          select 1 from public.cancellations c
          where c.entitlement_id = stripe.id
            and (c.decision = 'scheduled' or (c.decision is null and c.handled_at is null))) end,
        'startedAt', case when billing then sub.started_at end,
        'renewsAt', case when billing then sub.renews_at end,
        'trialEndsAt', case when billing then sub.trial_ends_at end,
        'canceledAt', case when billing then sub.canceled_at end,
        'invoices', case when billing then coalesce((
          select jsonb_agg(jsonb_build_object('id', i.id, 'at', i.at, 'amount', i.amount_cents, 'status', i.status) order by i.at desc)
          from public.invoices i where i.profile_id = p.id), '[]'::jsonb) else '[]'::jsonb end),
      'usage', jsonb_build_object(
        'kind', coalesce(s.kind, 'other'),
        'template', left(coalesce(s.theme ->> 'template', ''), 40),
        'blocks', case when jsonb_typeof(s.page -> 'blocks') = 'array' then jsonb_array_length(s.page -> 'blocks') else 0 end,
        'onboarded', coalesce(s.onboarded, false),
        'views30', case when measured then (select coalesce(sum(v.views), 0) from public.page_views30() v where v.profile_id = p.id) else 0 end,
        'clicks30', case when measured then (select coalesce(sum(v.clicks), 0) from public.page_views30() v where v.profile_id = p.id) else 0 end),
      'logins', case when security then coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'at', l.at, 'ip', host(l.ip), 'country', l.country, 'city', l.city,
          'device', l.device, 'deviceId', l.device_id, 'signature', l.signature, 'result', l.result,
          'active', l.session_id is not null and exists (select 1 from auth.sessions x where x.id = l.session_id)
        ) order by l.at desc)
        from public.sign_ins l where l.profile_id = p.id), '[]'::jsonb) else '[]'::jsonb end,
      'notes', coalesce((
        select jsonb_agg(jsonb_build_object('id', n.id, 'at', n.at, 'author', n.author, 'text', n.body) order by n.at desc)
        from public.customer_notes n where n.customer_id = p.id), '[]'::jsonb))
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.sites s on s.profile_id = p.id
    left join public.subscriptions sub on sub.profile_id = p.id
    left join lateral (
      select e.id, e.stripe_subscription_id as subscription, e.cancel_at_period_end, e.cancel_at, e.current_period_end
      from public.entitlements e
      where e.profile_id = p.id and e.source = 'stripe' and e.status in ('active', 'past_due')
      order by e.created_at desc limit 1
    ) stripe on true
    left join lateral (
      select l.country, l.city from public.sign_ins l
      where l.profile_id = p.id and l.result = 'success'
      order by l.at desc limit 1
    ) latest on true
    where p.id = target));
end;
$$;

/**
 * {"id", "name", "username", "status"} of the account with this id, or of the page with this address; null when there is none. For
 * the bookings' look-up. Without customers.view the name is the page's address.
 */
create function public.admin_customer_lookup(target uuid default null, page_name text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  people boolean := public.has_permission('customers.view');
begin
  if not people then
    perform public.require_permission('bookings.view');
  end if;
  return (
    select jsonb_build_object('id', p.id, 'username', p.username::text, 'status', p.status,
      'name', case when people then public.customer_name(s.page, p.username::text) else p.username::text end)
    from public.profiles p
    left join public.sites s on s.profile_id = p.id
    -- citext's own `=`, by its schema: with an empty search_path a bare one is text's, which the name's index does not serve.
    where p.id = target or (target is null and p.username operator(extensions.=) btrim(page_name)::extensions.citext));
end;
$$;

-- ── The figures of Overview and Subscriptions ───────────────────────────────────────────────
/**
 * Counts for the last `range_days` (1 to 366) and `months` (1 to 24) calendar months (UTC), at now(). Money appears as the
 * number of paying customers and as cents of paid invoices, only with billing.view; "risky" and "devices" only with
 * security.view; "newest" (five rows as in admin_customers_page) only with customers.view; else null.
 */
create function public.admin_overview(range_days integer default 30, months integer default 6) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  moment timestamptz := now();
  people boolean := public.has_permission('customers.view');
  billing boolean := public.has_permission('billing.view');
  security boolean := public.has_permission('security.view');
  measured boolean;
  span interval;
  first_month timestamp;
  answer jsonb;
begin
  if not people then
    perform public.require_permission('analytics.view');
  end if;
  if range_days is null or range_days not between 1 and 366 or months is null or months not between 1 and 24 then
    raise exception 'linkyo:invalid' using errcode = '22023';
  end if;
  span := make_interval(hours => range_days * 24);
  first_month := date_trunc('month', moment at time zone 'UTC');
  measured := public.has_permission('analytics.view')
    and exists (select 1 from public.page_stats s where s.dimension = 'page');
  with base as materialized (
    select b.created_at, b.last_seen_at, b.status, b.plan, b.sub_status, b.trial_ends_at, b.pays_from, b.pays_until, b.country,
      b.device ->> 'type' as device
    from public.customer_base() b
  ), payer as materialized (
    select b.pays_from, b.pays_until from base b where b.pays_from is not null
  ), instants as (
    select n, moment - span + span * n / 11 as at from generate_series(0, 11) n
  ), month_ends as (
    select n, first_month - make_interval(months => months - 1 - n) as starts,
      least(moment, (first_month - make_interval(months => months - 2 - n)) at time zone 'UTC' - interval '1 millisecond') as at
    from generate_series(0, months - 1) n
  )
  select jsonb_build_object(
    'now', moment,
    'customers', (select count(*) from base),
    'active7', (select count(*) from base b where b.last_seen_at >= moment - interval '168 hours'),
    'suspended', (select count(*) from base b where b.status = 'suspended'),
    'moments', (select jsonb_agg(jsonb_build_object(
        'customers', (select count(*) from base b where b.created_at <= i.at),
        'paying', case when billing then (select count(*) from payer b where b.pays_from <= i.at and b.pays_until > i.at) end)
      order by i.n) from instants i),
    'signups', jsonb_build_object(
      'now', (select count(*) from base b where b.created_at > moment - span and b.created_at <= moment),
      'before', (select count(*) from base b where b.created_at > moment - 2 * span and b.created_at <= moment - span),
      'slices', (select jsonb_agg((select count(*) from base b
          where b.created_at > moment - span + span * n / 12 and b.created_at <= moment - span + span * (n + 1) / 12) order by n)
        from generate_series(0, 11) n)),
    'days', (select jsonb_agg(jsonb_build_object('date', d.day, 'value', coalesce(c.value, 0)) order by d.day)
      from (select ((moment at time zone 'UTC')::date - n) as day from generate_series(0, range_days - 1) n) d
      left join (select (b.created_at at time zone 'UTC')::date as day, count(*) as value from base b group by 1) c on c.day = d.day),
    'churn', case when billing then (
      select jsonb_agg(jsonb_build_object(
        'base', (select count(*) from payer b where b.pays_from <= w.from_at and b.pays_until > w.from_at),
        'ended', (select count(*) from payer b
          where b.pays_from <= w.from_at and b.pays_until > w.from_at and b.pays_until <= w.from_at + span)) order by w.from_at desc)
      from (values (moment - span), (moment - 2 * span)) w(from_at)) end,
    'months', case when billing then (
      select jsonb_agg(jsonb_build_object('date', (m.at at time zone 'UTC')::date,
        'paying', (select count(*) from payer b where b.pays_from <= m.at and b.pays_until > m.at),
        'cents', coalesce(paid.cents, 0)) order by m.n)
      from month_ends m
      left join (
        select date_trunc('month', i.at at time zone 'UTC') as starts, sum(i.amount_cents) as cents from public.invoices i
        where i.status = 'paid' and i.at < moment + interval '1 millisecond' group by 1
      ) paid on paid.starts = m.starts) end,
    'centsBefore', case when billing then (
      select coalesce(sum(i.amount_cents), 0) from public.invoices i
      where i.status = 'paid' and i.at >= (first_month - interval '1 month') at time zone 'UTC'
        -- As far into last month as now is into this one, never past its end (`monthToDate`).
        and i.at < least(first_month, first_month - interval '1 month' + (moment at time zone 'UTC' - first_month)) at time zone 'UTC') end,
    'states', case when billing then (
      select jsonb_build_object('pro', count(*) filter (where b.plan <> 'free'),
        'active', count(*) filter (where b.plan <> 'free' and b.sub_status = 'active'),
        'trialing', count(*) filter (where b.plan <> 'free' and b.sub_status = 'trialing'),
        'past_due', count(*) filter (where b.plan <> 'free' and b.sub_status = 'past_due'),
        'canceled', count(*) filter (where b.plan <> 'free' and b.sub_status = 'canceled'),
        'trialsEnding', count(*) filter (where b.sub_status = 'trialing' and b.trial_ends_at <= moment + interval '72 hours'))
      from base b) end,
    'risky', case when security then (
      select count(distinct f.profile_id) from public.sign_in_flags(moment - interval '24 hours') f where cardinality(f.flags) > 0) end,
    'countries', (select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value) order by c.value desc, c.key), '[]'::jsonb)
      from (select coalesce(nullif(b.country, ''), 'unknown') as key, count(*) as value from base b group by 1) c),
    'devices', case when security then (
      select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value) order by c.value desc, c.key), '[]'::jsonb)
      from (select b.device as key, count(*) as value from base b where b.device is not null group by 1) c) end,
    'newest', case when people then public.customer_rows(
      array(select p.id from public.profiles p order by p.created_at desc, p.id limit 5), billing, measured) end,
    'views', jsonb_build_object('measured', measured,
      'views', case when measured then (select coalesce(sum(v.views), 0) from public.page_views30() v) else 0 end)
  ) into answer;
  return answer;
end;
$$;

-- ── The figures of Analytics ────────────────────────────────────────────────────────────────
/**
 * Growth, activation, retention and who the customers are, at now(): sign-ups of 84 UTC days in 12 weeks, the four steps
 * from sign-up to Pro, eight weekly cohorts ("kept": how many were still seen n weeks later; null while the week is not
 * over for all of them), and counts per country, kind, template, language, system and browser (the last two only with
 * security.view), largest first.
 */
create function public.admin_analytics() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  moment timestamptz := now();
  billing boolean := public.has_permission('billing.view');
  security boolean := public.has_permission('security.view');
  measured boolean;
  answer jsonb;
begin
  perform public.require_permission('analytics.view');
  measured := exists (select 1 from public.page_stats s where s.dimension = 'page');
  with base as materialized (
    select b.created_at, b.last_seen_at, b.locale, b.plan, b.sub_status, b.country, b.device, b.kind, b.template, b.blocks,
      b.onboarded, coalesce(v.views, 0) as views30, coalesce(v.clicks, 0) as clicks30
    from public.customer_base() b
    left join (
      select d.profile_id, sum(d.views) as views, sum(d.clicks) as clicks from public.page_views30() d group by 1
    ) v on v.profile_id = b.id
  ), recent as materialized (
    select b.created_at, b.last_seen_at from base b where b.created_at >= moment - 8 * interval '168 hours'
  ), counted as (
    select c.dimension, c.key, count(*) as value
    from base b
    cross join lateral (values
      ('countries', coalesce(nullif(b.country, ''), 'unknown')),
      ('kinds', b.kind),
      ('templates', coalesce(nullif(b.template, ''), 'none')),
      ('languages', b.locale),
      ('systems', case when security then b.device ->> 'os' end),
      ('browsers', case when security then b.device ->> 'browser' end)) c(dimension, key)
    where c.key is not null
    group by c.dimension, c.key
  ), listed as (
    select c.dimension, jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value) order by c.value desc, c.key) as list
    from counted c group by c.dimension
  )
  select jsonb_build_object(
    'now', moment,
    'customers', (select count(*) from base),
    'weeks', (select jsonb_agg(jsonb_build_object('date', w.first_day, 'value', (select count(*) from base b
        where (b.created_at at time zone 'UTC')::date between w.first_day and w.first_day + 6)) order by w.first_day)
      from (select (moment at time zone 'UTC')::date - 83 + 7 * n as first_day from generate_series(0, 11) n) w),
    'funnel', (select jsonb_build_object('onboarded', count(*) filter (where b.onboarded),
        'built', count(*) filter (where b.onboarded and b.blocks >= 3),
        'paid', count(*) filter (where b.onboarded and b.blocks >= 3 and b.plan = 'pro'
          and (not billing or b.sub_status is distinct from 'canceled')))
      from base b),
    'cohorts', (select jsonb_agg(jsonb_build_object('start', (c.starts at time zone 'UTC')::date,
        'size', (select count(*) from recent b where b.created_at >= c.starts and b.created_at < c.starts + interval '168 hours'),
        'kept', (select jsonb_agg(case when n = 0 or c.starts + (n + 1) * interval '168 hours' <= moment then (
            select count(*) from recent b where b.created_at >= c.starts and b.created_at < c.starts + interval '168 hours'
              and b.last_seen_at >= b.created_at + n * interval '168 hours') end order by n)
          from generate_series(0, 7) n)) order by c.starts)
      from (select moment - (8 - i) * interval '168 hours' as starts from generate_series(0, 7) i) c),
    'countries', coalesce((select l.list from listed l where l.dimension = 'countries'), '[]'::jsonb),
    'kinds', coalesce((select l.list from listed l where l.dimension = 'kinds'), '[]'::jsonb),
    'templates', coalesce((select l.list from listed l where l.dimension = 'templates'), '[]'::jsonb),
    'languages', coalesce((select l.list from listed l where l.dimension = 'languages'), '[]'::jsonb),
    'systems', coalesce((select l.list from listed l where l.dimension = 'systems'), '[]'::jsonb),
    'browsers', coalesce((select l.list from listed l where l.dimension = 'browsers'), '[]'::jsonb),
    'views', (select jsonb_build_object('measured', measured, 'views', case when measured then coalesce(sum(b.views30), 0) else 0 end,
        'clicks', case when measured then coalesce(sum(b.clicks30), 0) else 0 end,
        'visited', case when measured then count(*) filter (where b.views30 > 0) else 0 end) from base b)
  ) into answer;
  return answer;
end;
$$;

-- ── One page of the sign-in log ─────────────────────────────────────────────────────────────
/**
 * {"now", "page", "total", "counts", "figures", "rows"}: the sign-ins of all accounts, newest first, `size` (1 to 100) of
 * them. `pane`: all, failed or risky. "counts" are the panes' totals, "figures" the tiles' numbers (24 hours; new devices
 * of 7 days). A row is {"login", "customer": {"id", "name"}, "flags"}; without customers.view the name is the page's address.
 */
create function public.admin_sign_ins_page(pane text default 'all', page integer default 0, size integer default 25) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  moment timestamptz := now();
  people boolean;
  wanted integer := least(greatest(coalesce(size, 25), 1), 100);
  answer jsonb;
begin
  perform public.require_permission('security.view');
  people := public.has_permission('customers.view');
  with log as materialized (
    select f.*, cardinality(f.flags) > 0 as risky from public.sign_in_flags() f
  ), hit as (
    select l.* from log l
    where case pane when 'failed' then l.result = 'failed' when 'risky' then l.risky else true end
  ), chosen as (
    select count(*)::integer as total,
      least(greatest(coalesce(admin_sign_ins_page.page, 0), 0), greatest(ceil(count(*)::numeric / wanted)::integer - 1, 0)) as page
    from hit
  ), shown as (
    select h.* from hit h order by h.at desc, h.id offset (select c.page * wanted from chosen c) limit wanted
  )
  select jsonb_build_object(
    'now', moment,
    'page', (select c.page from chosen c),
    'total', (select c.total from chosen c),
    'counts', (select jsonb_build_object('all', count(*), 'failed', count(*) filter (where l.result = 'failed'),
        'risky', count(*) filter (where l.risky)) from log l),
    'figures', (select jsonb_build_object(
        'signIns', count(*) filter (where l.result = 'success' and l.at >= moment - interval '24 hours'),
        'failed', count(*) filter (where l.result = 'failed' and l.at >= moment - interval '24 hours'),
        'burst', coalesce(bool_or('failed-burst' = any (l.flags) and l.at >= moment - interval '24 hours'), false),
        'newDevices', count(*) filter (where 'new-device' = any (l.flags) and l.at >= moment - interval '168 hours')) from log l),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'login', jsonb_build_object('id', s.id, 'at', s.at, 'ip', host(s.ip), 'country', s.country, 'city', s.city,
          'device', s.device, 'deviceId', s.device_id, 'signature', s.signature, 'result', s.result),
        'customer', jsonb_build_object('id', p.id, 'name', case when people
          then public.customer_name(t.page, p.username::text) else p.username::text end),
        'flags', to_jsonb(h.flags)) order by h.at desc, h.id)
      from shown h
      join public.sign_ins s on s.id = h.id
      join public.profiles p on p.id = h.profile_id
      left join public.sites t on t.profile_id = p.id), '[]'::jsonb)
  ) into answer;
  return answer;
end;
$$;

-- ── The whole list, for the console of before ───────────────────────────────────────────────
-- Copied from 20261124100100_admin_money.sql; only the line with 'blocks' is new. Until now one page whose `blocks` is no
-- list, which a creator can write through the ordinary API, made the answer an error for the whole team.
create or replace function public.admin_customers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  people boolean := public.has_permission('customers.view');
  billing boolean := public.has_permission('billing.view');
  security boolean := public.has_permission('security.view');
begin
  if not people then
    -- Overview and Analytics count customers; without customers.view nobody is named.
    perform public.require_permission('analytics.view');
  end if;
  return coalesce((
    select jsonb_agg(customer order by created desc)
    from (
      select p.created_at as created, jsonb_build_object(
        'id', p.id,
        'name', case when people then coalesce(nullif(s.page #>> '{profile,displayName}', ''), p.username::text)
                     else p.username::text end,
        'email', case when people then u.email end,
        'username', p.username::text,
        'locale', p.locale,
        'country', coalesce(latest.country, ''),
        'city', case when people then latest.city end,
        'createdAt', p.created_at,
        'lastSeenAt', coalesce(p.last_seen_at, p.created_at),
        'status', p.status,
        'verified', p.verified,
        'subscription', jsonb_build_object(
          'plan', coalesce(sub.plan, 'free'),
          'status', case when billing then sub.status end,
          -- Stripe: a running Stripe subscription; team: Pro the team set by hand (no money).
          'source', case when billing then
            case when stripe.subscription is not null then 'stripe'
                 when sub.plan = 'pro' then 'team' end end,
          'cancelAtPeriodEnd', case when billing and stripe.subscription is not null
            then stripe.cancel_at_period_end or stripe.cancel_at is not null end,
          'endsAt', case when billing and stripe.subscription is not null
            then coalesce(stripe.cancel_at, case when stripe.cancel_at_period_end then stripe.current_period_end end) end,
          -- The customer cancelled through /kuendigen (open or scheduled): the console offers no "resume".
          'cancelledByCustomer', case when billing and stripe.subscription is not null then exists (
            select 1 from public.cancellations c
            where c.entitlement_id = stripe.id
              and (c.decision = 'scheduled' or (c.decision is null and c.handled_at is null))
          ) end,
          'startedAt', case when billing then sub.started_at end,
          'renewsAt', case when billing then sub.renews_at end,
          'trialEndsAt', case when billing then sub.trial_ends_at end,
          'canceledAt', case when billing then sub.canceled_at end,
          'invoices', case when billing then coalesce((
            select jsonb_agg(jsonb_build_object('id', i.id, 'at', i.at, 'amount', i.amount_cents, 'status', i.status)
                             order by i.at desc)
            from public.invoices i where i.profile_id = p.id
          ), '[]'::jsonb) else '[]'::jsonb end
        ),
        'usage', jsonb_build_object(
          'kind', coalesce(s.kind, 'other'),
          'template', coalesce(s.theme ->> 'template', ''),
          'blocks', case when jsonb_typeof(s.page -> 'blocks') = 'array' then jsonb_array_length(s.page -> 'blocks') else 0 end,
          'onboarded', coalesce(s.onboarded, false),
          -- Not measured yet (cookie-free analytics comes later): the console says so.
          'views30', 0,
          'clicks30', 0
        ),
        'logins', case when security then coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id, 'at', l.at, 'ip', host(l.ip), 'country', l.country, 'city', l.city,
            'device', l.device, 'deviceId', l.device_id, 'signature', l.signature, 'result', l.result,
            'active', l.session_id is not null and exists (select 1 from auth.sessions x where x.id = l.session_id)
          ) order by l.at desc)
          from public.sign_ins l where l.profile_id = p.id
        ), '[]'::jsonb) else '[]'::jsonb end,
        'notes', case when people then coalesce((
          select jsonb_agg(jsonb_build_object('id', n.id, 'at', n.at, 'author', n.author, 'text', n.body)
                           order by n.at desc)
          from public.customer_notes n where n.customer_id = p.id
        ), '[]'::jsonb) else '[]'::jsonb end
      ) as customer
      from public.profiles p
      join auth.users u on u.id = p.id
      left join public.sites s on s.profile_id = p.id
      left join public.subscriptions sub on sub.profile_id = p.id
      left join lateral (
        select e.id, e.stripe_subscription_id as subscription, e.cancel_at_period_end, e.cancel_at, e.current_period_end
        from public.entitlements e
        where e.profile_id = p.id and e.source = 'stripe' and e.status in ('active', 'past_due')
        order by e.created_at desc limit 1
      ) stripe on true
      left join lateral (
        select l.country, l.city from public.sign_ins l
        where l.profile_id = p.id and l.result = 'success'
        order by l.at desc limit 1
      ) latest on true
    ) rows
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.admin_customers_page(text, text[], text[], text, text, integer, integer, uuid),
  public.admin_customer(uuid), public.admin_customer_lookup(uuid, text), public.admin_overview(integer, integer),
  public.admin_analytics(), public.admin_sign_ins_page(text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_customers_page(text, text[], text[], text, text, integer, integer, uuid),
  public.admin_customer(uuid), public.admin_customer_lookup(uuid, text), public.admin_overview(integer, integer),
  public.admin_analytics(), public.admin_sign_ins_page(text, integer, integer)
  to authenticated;
