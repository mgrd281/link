-- The team console's reads, page by page and counted by the database (programme H2.4; docs/PROGRAMME.md). Until now a
-- console screen loaded every customer with every sign-in of 30 days, invoices and notes (admin_customers) and counted in
-- the browser.
--
-- New, for signed-in team members (each checks its own right first):
--   admin_customers_page(search_text, plans, statuses, place, sort, page, size)  -- customers.view: one page of the list
--   admin_customer(target)                                                       -- customers.view: one customer, whole
--   admin_customer_lookup(target, page_name)                                     -- customers.view or bookings.view: a name
--   admin_overview(range_days, months)                                           -- customers.view or analytics.view: figures
--   admin_analytics()                                                            -- analytics.view: figures
--   admin_sign_ins_page(pane, page, size)                                        -- security.view: one page of the log
-- Internal, callable by nobody: customer_base(), customer_pays(…), sign_in_flags(), page_views30().
-- admin_customers(), admin_page_stats() and admin_blocked_ips() stay as they are: the console of before reads them, and the
-- new one while this migration is missing. Nothing is changed or deleted, so it may run while the site is in use.
--
-- The rules are those of the console (features/admin/customers/{model,stats,trends}.ts); console_reads.test.sql compares
-- the answers with admin_customers(). Prices stay in the web: the database says who pays, not how much.
--
-- No new index: a page reads profiles once and each account's newest sign-in through sign_ins_profile. Past about 20,000
-- accounts, measure and add a trigram index for the search.
--
-- Tests: supabase/tests/console_reads.test.sql. Hosted: docs/SUPABASE_SETUP.md. Never apply it to the hosted project
-- without the founder's go-ahead.
--
-- Rollback (the console then loads the whole list again, no web release needed):
--   drop function public.admin_customers_page(text, text[], text[], text, text, integer, integer),
--     public.admin_customer(uuid), public.admin_customer_lookup(uuid, text), public.admin_overview(integer, integer),
--     public.admin_analytics(), public.admin_sign_ins_page(text, integer, integer);
--   drop function public.sign_in_flags(), public.customer_base(), public.page_views30(),
--     public.customer_pays(text, text, boolean, timestamptz, timestamptz, timestamptz, timestamptz);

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
/** Whether a customer pays Linkyo at `moment` (`revenueAt`): Pro through Stripe, begun, no trial, not over yet. */
create function public.customer_pays(plan text, status text, stripe boolean, started_at timestamptz, canceled_at timestamptz,
  created_at timestamptz, moment timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(plan = 'pro' and stripe and status in ('active', 'past_due', 'canceled')
    and coalesce(started_at, created_at) <= moment
    and (status <> 'canceled' or canceled_at > moment), false);
$$;

/** Views and taps of every page in the last 30 Berlin days (the 'page' rows, as admin_page_stats). */
create function public.page_views30() returns table (profile_id uuid, views bigint, clicks bigint)
language sql stable security definer set search_path = '' as $$
  select s.profile_id, sum(s.views), sum(s.clicks)
  from public.page_stats s
  where s.dimension = 'page' and s.day between public.berlin_today() - 29 and public.berlin_today()
  group by s.profile_id;
$$;

/** Every account with what the figures and the list are made of; no address, no note, no sign-in. */
create function public.customer_base() returns table (
  id uuid, username text, locale text, created_at timestamptz, last_seen_at timestamptz, status text, verified boolean,
  plan text, sub_status text, stripe boolean, started_at timestamptz, renews_at timestamptz, trial_ends_at timestamptz,
  canceled_at timestamptz, country text, device jsonb, kind text, template text, blocks integer, onboarded boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username::text, p.locale, p.created_at, coalesce(p.last_seen_at, p.created_at), p.status::text, p.verified,
    coalesce(sub.plan::text, 'free'), sub.status::text,
    exists (select 1 from public.entitlements e where e.profile_id = p.id and e.source = 'stripe'
      and e.status in ('active', 'past_due') and e.stripe_subscription_id is not null),
    sub.started_at, sub.renews_at, sub.trial_ends_at, sub.canceled_at,
    coalesce(latest.country, ''), latest.device,
    coalesce(s.kind, 'other'), coalesce(s.theme ->> 'template', ''), coalesce(jsonb_array_length(s.page -> 'blocks'), 0),
    coalesce(s.onboarded, false)
  from public.profiles p
  left join public.sites s on s.profile_id = p.id
  left join public.subscriptions sub on sub.profile_id = p.id
  left join lateral (
    select l.country, l.device from public.sign_ins l
    where l.profile_id = p.id and l.result = 'success'
    order by l.at desc limit 1
  ) latest on true;
$$;

/**
 * Every sign-in of the log with what is odd about it (`riskFlags`), seen from the account's earlier ones: a blocked
 * address; a device or a country it never signed in with before; three failures in the hour before, or a failure after
 * two of them.
 */
create function public.sign_in_flags() returns table (id uuid, profile_id uuid, at timestamptz, result text, flags text[])
language sql stable security definer set search_path = '' as $$
  select l.id, l.profile_id, l.at, l.result, array_remove(array[
    case when exists (select 1 from public.blocked_ips b where b.ip = l.ip) then 'blocked-ip' end,
    case when l.result = 'success' and earlier.any_success and not earlier.same_device then 'new-device' end,
    case when l.result = 'success' and earlier.any_success and l.country is not null and not earlier.same_country then 'new-country' end,
    case when earlier.failed_hour >= 3 or (l.result = 'failed' and earlier.failed_hour >= 2) then 'failed-burst' end
  ], null)
  from public.sign_ins l
  cross join lateral (
    select
      coalesce(bool_or(o.result = 'success'), false) as any_success,
      coalesce(bool_or(o.result = 'success' and (o.device_id = l.device_id or (l.signature is not null and o.signature = l.signature))), false) as same_device,
      coalesce(bool_or(o.result = 'success' and o.country = l.country), false) as same_country,
      count(*) filter (where o.result = 'failed' and o.at >= l.at - interval '1 hour') as failed_hour
    from public.sign_ins o
    where o.profile_id = l.profile_id and o.at < l.at
  ) earlier;
$$;

revoke execute on function public.customer_pays(text, text, boolean, timestamptz, timestamptz, timestamptz, timestamptz),
  public.page_views30(), public.customer_base(), public.sign_in_flags()
  from public, anon, authenticated, service_role;

-- ── One page of the customers ───────────────────────────────────────────────────────────────
/**
 * {"now", "total", "page", "countries", "viewsMeasured", "rows"}: the customers a search and the filters leave, `size` (1
 * to 100) of them. A page past the end is the last one, and "page" says which was given. A row has the keys of an
 * admin_customers() element, without city, sign-ins, notes and invoices, which stay empty; "invoiceCount" says how many
 * there are. "countries" are those of all customers (the filter's list). `sort`: newest, lastSeen, revenue, views, or
 * started (the plans' newest first; the list of the subscriptions).
 */
create function public.admin_customers_page(
  search_text text default null,
  plans text[] default null,
  statuses text[] default null,
  place text default null,
  sort text default 'newest',
  page integer default 0,
  size integer default 25
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  billing boolean;
  security boolean;
  measured boolean;
  needle text := lower(left(btrim(coalesce(search_text, '')), 80));
  wanted integer := least(greatest(coalesce(size, 25), 1), 100);
  answer jsonb;
begin
  perform public.require_permission('customers.view');
  billing := public.has_permission('billing.view');
  security := public.has_permission('security.view');
  measured := public.has_permission('analytics.view')
    and exists (select 1 from public.page_stats s where s.dimension = 'page');
  with base as materialized (
    select b.*, u.email, coalesce(nullif(s.page #>> '{profile,displayName}', ''), b.username) as name,
      coalesce(v.views, 0) as views30, coalesce(v.clicks, 0) as clicks30
    from public.customer_base() b
    join auth.users u on u.id = b.id
    left join public.sites s on s.profile_id = b.id
    left join public.page_views30() v on v.profile_id = b.id
  ), hit as (
    select b.*, billing and public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, now()) as pays
    from base b
    where (plans is null or cardinality(plans) = 0 or b.plan = any (plans[1:10]))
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
  ), counted as (
    select count(*)::integer as total from hit
  ), placed as (
    select h.*, row_number() over (order by
        case when sort = 'lastSeen' then h.last_seen_at end desc nulls last,
        case when sort = 'revenue' then h.pays end desc nulls last,
        case when sort = 'views' and measured then h.views30 end desc nulls last,
        case when sort = 'started' and billing then h.started_at end desc nulls last,
        h.created_at desc, h.id) - 1 as at_place
    from hit h
  ), chosen as (
    select least(greatest(coalesce(admin_customers_page.page, 0), 0), greatest(ceil(c.total::numeric / wanted)::integer - 1, 0)) as page
    from counted c
  )
  select jsonb_build_object(
    'now', now(),
    'total', (select total from counted),
    'page', (select c.page from chosen c),
    'viewsMeasured', measured,
    'countries', coalesce((select jsonb_agg(distinct b.country) filter (where b.country <> '') from base b), '[]'::jsonb),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'email', p.email, 'username', p.username, 'locale', p.locale, 'country', p.country,
        'createdAt', p.created_at, 'lastSeenAt', p.last_seen_at, 'status', p.status, 'verified', p.verified,
        'subscription', jsonb_build_object(
          'plan', p.plan,
          'status', case when billing then p.sub_status end,
          'source', case when billing then case when p.stripe then 'stripe' when p.plan = 'pro' then 'team' end end,
          'startedAt', case when billing then p.started_at end,
          'renewsAt', case when billing then p.renews_at end,
          'trialEndsAt', case when billing then p.trial_ends_at end,
          'canceledAt', case when billing then p.canceled_at end,
          'invoiceCount', case when billing then (select count(*) from public.invoices i where i.profile_id = p.id) else 0 end,
          'invoices', '[]'::jsonb),
        'usage', jsonb_build_object('kind', p.kind, 'template', p.template, 'blocks', p.blocks, 'onboarded', p.onboarded,
          'views30', case when measured then p.views30 else 0 end, 'clicks30', case when measured then p.clicks30 else 0 end),
        'logins', '[]'::jsonb, 'notes', '[]'::jsonb) order by p.at_place)
      from placed p, chosen c
      where p.at_place >= c.page * wanted and p.at_place < (c.page + 1) * wanted), '[]'::jsonb)
  ) into answer;
  return answer;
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
      'name', coalesce(nullif(s.page #>> '{profile,displayName}', ''), p.username::text),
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
        'template', coalesce(s.theme ->> 'template', ''),
        'blocks', coalesce(jsonb_array_length(s.page -> 'blocks'), 0),
        'onboarded', coalesce(s.onboarded, false),
        'views30', case when measured then coalesce(v.views, 0) else 0 end,
        'clicks30', case when measured then coalesce(v.clicks, 0) else 0 end),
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
    left join public.page_views30() v on v.profile_id = p.id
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
      'name', case when people then coalesce(nullif(s.page #>> '{profile,displayName}', ''), p.username::text) else p.username::text end)
    from public.profiles p
    left join public.sites s on s.profile_id = p.id
    where p.id = target or (target is null and p.username::text = lower(btrim(page_name))));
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
    select b.* from public.customer_base() b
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
        'paying', case when billing then (select count(*) from base b
          where public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, i.at)) end)
      order by i.n) from instants i),
    'signups', jsonb_build_object(
      'now', (select count(*) from base b where b.created_at > moment - span and b.created_at <= moment),
      'before', (select count(*) from base b where b.created_at > moment - 2 * span and b.created_at <= moment - span),
      'slices', (select jsonb_agg((select count(*) from base b
          where b.created_at > moment - span + span * n / 12 and b.created_at <= moment - span + span * (n + 1) / 12) order by n)
        from generate_series(0, 11) n)),
    'days', (select jsonb_agg(jsonb_build_object('date', d.day, 'value',
        (select count(*) from base b where (b.created_at at time zone 'UTC')::date = d.day)) order by d.day)
      from (select ((moment at time zone 'UTC')::date - n) as day from generate_series(0, range_days - 1) n) d),
    'churn', case when billing then (
      select jsonb_agg(jsonb_build_object(
        'base', (select count(*) from base b
          where public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, w.from_at)),
        'ended', (select count(*) from base b
          where public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, w.from_at)
            and b.sub_status = 'canceled' and b.canceled_at > w.from_at and b.canceled_at <= w.from_at + span)) order by w.from_at desc)
      from (values (moment - span), (moment - 2 * span)) w(from_at)) end,
    'months', case when billing then (
      select jsonb_agg(jsonb_build_object('date', (m.at at time zone 'UTC')::date,
        'paying', (select count(*) from base b
          where public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, m.at)),
        'cents', (select coalesce(sum(i.amount_cents), 0) from public.invoices i
          where i.status = 'paid' and i.at >= m.starts at time zone 'UTC' and i.at < m.at + interval '1 millisecond')) order by m.n)
      from month_ends m) end,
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
      select count(distinct f.profile_id) from public.sign_in_flags() f
      where f.at >= moment - interval '24 hours' and cardinality(f.flags) > 0) end,
    'countries', (select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value) order by c.value desc, c.key), '[]'::jsonb)
      from (select coalesce(nullif(b.country, ''), 'unknown') as key, count(*) as value from base b group by 1) c),
    'devices', case when security then (
      select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value) order by c.value desc, c.key), '[]'::jsonb)
      from (select b.device ->> 'type' as key, count(*) as value from base b where b.device ->> 'type' is not null group by 1) c) end,
    'newest', case when people then public.admin_customers_page(size => 5) -> 'rows' end,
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
    select b.*, coalesce(v.views, 0) as views30, coalesce(v.clicks, 0) as clicks30
    from public.customer_base() b left join public.page_views30() v on v.profile_id = b.id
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
        'size', (select count(*) from base b where b.created_at >= c.starts and b.created_at < c.starts + interval '168 hours'),
        'kept', (select jsonb_agg(case when n = 0 or c.starts + (n + 1) * interval '168 hours' <= moment then (
            select count(*) from base b where b.created_at >= c.starts and b.created_at < c.starts + interval '168 hours'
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
    select l.*, row_number() over (order by l.at desc, l.id) - 1 as at_place
    from log l
    where case pane when 'failed' then l.result = 'failed' when 'risky' then l.risky else true end
  ), chosen as (
    select count(*)::integer as total,
      least(greatest(coalesce(admin_sign_ins_page.page, 0), 0), greatest(ceil(count(*)::numeric / wanted)::integer - 1, 0)) as page
    from hit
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
          then coalesce(nullif(t.page #>> '{profile,displayName}', ''), p.username::text) else p.username::text end),
        'flags', to_jsonb(h.flags)) order by h.at_place)
      from hit h
      cross join chosen c
      join public.sign_ins s on s.id = h.id
      join public.profiles p on p.id = h.profile_id
      left join public.sites t on t.profile_id = p.id
      where h.at_place >= c.page * wanted and h.at_place < (c.page + 1) * wanted), '[]'::jsonb)
  ) into answer;
  return answer;
end;
$$;

revoke execute on function public.admin_customers_page(text, text[], text[], text, text, integer, integer),
  public.admin_customer(uuid), public.admin_customer_lookup(uuid, text), public.admin_overview(integer, integer),
  public.admin_analytics(), public.admin_sign_ins_page(text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_customers_page(text, text[], text[], text, text, integer, integer),
  public.admin_customer(uuid), public.admin_customer_lookup(uuid, text), public.admin_overview(integer, integer),
  public.admin_analytics(), public.admin_sign_ins_page(text, integer, integer)
  to authenticated;
