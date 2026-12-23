-- What a database holds, one line each: names, counts and checksums, never any content. It only reads. Run it the same
-- way on the original and on the restored copy and compare the lines; in Supabase's SQL editor choose "No limit" first, it
-- may show 100 rows otherwise. How to use it, and what may differ: docs/BACKUPS.md.
select format('extension|%s|%s', extname, extversion) as line from pg_catalog.pg_extension
union all
select format('table|%s.%s|rls=%s|force=%s|columns=%s|constraints=%s|indexes=%s|triggers=%s|rights=%s', n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity,
  (select count(*) from pg_catalog.pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
  (select count(*) from pg_catalog.pg_constraint k where k.conrelid = c.oid and k.convalidated),
  (select count(*) from pg_catalog.pg_index i where i.indrelid = c.oid and i.indisvalid),
  (select count(*) from pg_catalog.pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgenabled <> 'D'),
  pg_catalog.md5(
    (select string_agg(x::text, ',' order by x::text) from pg_catalog.unnest(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) as x)
    || coalesce((select string_agg(a.attname || ':' || x::text, ',' order by a.attname, x::text)
      from pg_catalog.pg_attribute a, pg_catalog.unnest(a.attacl) as x where a.attrelid = c.oid and not a.attisdropped), '')))
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname in ('public', 'auth', 'storage')
union all
select format('rows|%s.%s|%s', n.nspname, c.relname, case when pg_catalog.has_table_privilege(c.oid, 'select') then
  (pg_catalog.xpath('/row/n/text()', pg_catalog.query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
  else 'not readable' end)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname in ('public', 'auth', 'storage')
union all
select format('function|%s(%s)|definer=%s|%s', p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid), p.prosecdef,
  pg_catalog.md5(p.prosrc || coalesce(p.proconfig::text, '') || coalesce((select string_agg(x::text, ',' order by x::text) from pg_catalog.unnest(p.proacl) as x), '')))
  from pg_catalog.pg_proc p where p.pronamespace = 'public'::pg_catalog.regnamespace
union all
select format('policy|%s.%s|%s|%s|%s', schemaname, tablename, policyname, cmd, pg_catalog.md5(coalesce(qual, '') || '|' || coalesce(with_check, '') || roles::text)) from pg_catalog.pg_policies
  where schemaname in ('public', 'storage')
union all
select format('job|%s|%s|%s', jobname, schedule, active) from cron.job
union all
select format('migration|%s', m.line) from pg_catalog.unnest(pg_catalog.xpath('/table/row/line/text()',
  case when pg_catalog.to_regclass('supabase_migrations.schema_migrations') is null then '<table/>'::xml
    else pg_catalog.query_to_xml('select version || ''|'' || md5(m::text) as line from supabase_migrations.schema_migrations as m', false, false, '') end)) as m(line)
union all
select format('bucket|%s|public=%s', id, public) from storage.buckets
order by 1;
