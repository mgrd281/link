-- What a database holds, one line each: names, numbers and checksums, never any content. It only reads. Run it the same way
-- on the original and on the restored copy and compare the lines; the last one, `whole`, says how many there must be. In
-- Supabase's SQL editor choose "No limit" first. How to use it, what may differ and what it does not see: docs/BACKUPS.md.
--
-- Checksums of rules leave out brackets and spaces: Postgres writes some of them differently after a restore.
with places as (
  select n.oid, n.nspname as name, n.nspowner as owner, n.nspacl as acl from pg_catalog.pg_namespace n
  where n.nspname in ('public', 'auth', 'storage', 'vault', 'cron', 'extensions', 'supabase_migrations')
), things as (
  select c.oid, p.name || '.' || c.relname as name, p.name as place, c.relname, c.relkind as kind, pg_catalog.pg_get_userbyid(c.relowner) as owner, c.relrowsecurity as rls, c.relforcerowsecurity as force,
    pg_catalog.left(pg_catalog.md5(coalesce(c.reloptions::text, '')
      || (select string_agg(x::text, ',' order by x::text) from pg_catalog.unnest(coalesce(c.relacl, pg_catalog.acldefault(case c.relkind when 'S' then 's'::"char" else 'r'::"char" end, c.relowner))) as x)
      || coalesce((select string_agg(a.attname || ':' || x::text, ',' order by a.attname, x::text) from pg_catalog.pg_attribute a, pg_catalog.unnest(a.attacl) as x where a.attrelid = c.oid and not a.attisdropped), '')), 12) as rights
  from pg_catalog.pg_class c join places p on p.oid = c.relnamespace where p.name in ('public', 'auth', 'storage', 'vault') and c.relkind in ('r', 'p', 'v', 'm', 'S')
), lines as (
  select format('extension|%s|%s|%s', e.extname, e.extversion, e.extnamespace::pg_catalog.regnamespace) as line from pg_catalog.pg_extension e
  union all
  select format('schema|%s|owner=%s|rights=%s', p.name, pg_catalog.pg_get_userbyid(p.owner), pg_catalog.left(pg_catalog.md5(
    (select string_agg(x::text, ',' order by x::text) from pg_catalog.unnest(coalesce(p.acl, pg_catalog.acldefault('n', p.owner))) as x)
    || coalesce((select string_agg(d.defaclrole::pg_catalog.regrole || ':' || d.defaclobjtype::text || ':' || x::text, ',' order by d.defaclrole::pg_catalog.regrole::text, d.defaclobjtype, x::text)
      from pg_catalog.pg_default_acl d, pg_catalog.unnest(d.defaclacl) as x where d.defaclnamespace = p.oid), '')), 12)) from places p
  union all
  select format('role|%s|%s|member of %s', r.rolname,
    concat_ws(' ', case when r.rolsuper then 'superuser' end, case when r.rolbypassrls then 'bypassrls' end, case when r.rolcanlogin then 'login' end, case when r.rolinherit then 'inherit' end,
      case when r.rolcreaterole then 'createrole' end, case when r.rolcreatedb then 'createdb' end, case when r.rolreplication then 'replication' end, r.rolconnlimit),
    coalesce((select string_agg(concat_ws(':', g.rolname, to_jsonb(m) ->> 'admin_option', to_jsonb(m) ->> 'inherit_option', to_jsonb(m) ->> 'set_option'), ' ' order by g.rolname) from pg_catalog.pg_auth_members m join pg_catalog.pg_roles g on g.oid = m.roleid where m.member = r.oid), 'none'))
    from pg_catalog.pg_roles r where r.rolname !~ '^pg_'
  union all
  select format('setting|%s|%s', case when s.setrole = 0 then 'everyone' else s.setrole::pg_catalog.regrole::text end,
    pg_catalog.left(pg_catalog.md5((select string_agg(x, ',' order by x) from pg_catalog.unnest(s.setconfig) as x)), 12))
    from pg_catalog.pg_db_role_setting s where s.setdatabase in (0, (select d.oid from pg_catalog.pg_database d where d.datname = pg_catalog.current_database()))
  union all
  select format('table|%s|owner=%s|rls=%s|force=%s|columns=%s|constraints=%s|indexes=%s|rights=%s', t.name, t.owner, t.rls, t.force,
    (select format('%s %s', count(*), pg_catalog.left(pg_catalog.md5(string_agg(concat_ws(' ', a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, a.attgenerated, a.attcollation::pg_catalog.regcollation,
        pg_catalog.translate(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '() ', '')), ',' order by a.attnum)), 12))
      from pg_catalog.pg_attribute a left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped),
    (select format('%s %s', count(*), pg_catalog.left(pg_catalog.md5(string_agg(k.conname || pg_catalog.translate(pg_catalog.pg_get_constraintdef(k.oid), '() ', ''), ',' order by k.conname)), 12)) from pg_catalog.pg_constraint k where k.conrelid = t.oid),
    (select format('%s %s', count(*), pg_catalog.left(pg_catalog.md5(string_agg(i.indisvalid::text || pg_catalog.translate(pg_catalog.pg_get_indexdef(i.indexrelid), '() ', ''), ',' order by i.indexrelid::pg_catalog.regclass::text)), 12)) from pg_catalog.pg_index i where i.indrelid = t.oid),
    t.rights) from things t where t.kind in ('r', 'p')
  union all
  select format('rows|%s|%s', t.name, case when pg_catalog.has_table_privilege(t.oid, 'select') then
    (pg_catalog.xpath('/row/n/text()', pg_catalog.query_to_xml(format('select count(*) as n from %I.%I', t.place, t.relname), false, true, '')))[1]::text else 'not readable' end)
    from things t where t.kind in ('r', 'p')
  union all
  select format('view|%s|owner=%s|%s|rights=%s', t.name, t.owner, pg_catalog.left(pg_catalog.md5(pg_catalog.translate(pg_catalog.pg_get_viewdef(t.oid), '() ', '')), 12), t.rights) from things t where t.kind in ('v', 'm')
  union all
  select format('sequence|%s|owner=%s|%s|rights=%s', t.name, t.owner, concat_ws(' ', q.start_value, q.min_value, q.max_value, q.increment_by, q.cycle, q.cache_size), t.rights)
    from things t join pg_catalog.pg_sequences q on q.schemaname = t.place and q.sequencename = t.relname
  union all
  select format('counter|%s|%s', t.name, coalesce(q.last_value::text, 'unused')) from things t join pg_catalog.pg_sequences q on q.schemaname = t.place and q.sequencename = t.relname
  union all
  select format('type|%s.%s|%s', p.name, y.typname, (select string_agg(l.enumlabel, ' ' order by l.enumsortorder) from pg_catalog.pg_enum l where l.enumtypid = y.oid))
    from pg_catalog.pg_type y join places p on p.oid = y.typnamespace where y.typtype = 'e'
  union all
  select format('function|%s.%s(%s)|definer=%s|owner=%s|%s', p.name, f.proname, pg_catalog.pg_get_function_identity_arguments(f.oid), f.prosecdef, pg_catalog.pg_get_userbyid(f.proowner),
    pg_catalog.left(pg_catalog.md5(concat_ws('|', f.prosrc, pg_catalog.pg_get_function_sqlbody(f.oid), f.proconfig::text, pg_catalog.pg_get_function_arguments(f.oid), pg_catalog.pg_get_function_result(f.oid), (select g.lanname from pg_catalog.pg_language g where g.oid = f.prolang), f.provolatile, f.proisstrict, f.proleakproof, f.proparallel,
      (select string_agg(x::text, ',' order by x::text) from pg_catalog.unnest(coalesce(f.proacl, pg_catalog.acldefault('f', f.proowner))) as x))), 12))
    from pg_catalog.pg_proc f join places p on p.oid = f.pronamespace where p.name in ('public', 'auth', 'storage')
  union all
  select format('trigger|%s|%s|%s|%s', t.name, g.tgname, case g.tgenabled when 'D' then 'off' else 'on' end, pg_catalog.left(pg_catalog.md5(pg_catalog.translate(pg_catalog.pg_get_triggerdef(g.oid), '() ', '')), 12))
    from pg_catalog.pg_trigger g join things t on t.oid = g.tgrelid where not g.tgisinternal
  union all
  select format('event trigger|%s|%s|%s|%s', v.evtname, v.evtevent, case v.evtenabled when 'D' then 'off' else 'on' end, v.evtfoid::pg_catalog.regproc) from pg_catalog.pg_event_trigger v
  union all
  select format('policy|%s.%s|%s|%s|%s|%s', schemaname, tablename, policyname, cmd, pg_catalog.lower(permissive), pg_catalog.left(pg_catalog.md5(coalesce(qual, '') || '|' || coalesce(with_check, '') || roles::text), 12))
    from pg_catalog.pg_policies where schemaname in (select p.name from places p)
  union all
  select format('publication|%s|%s|%s', b.pubname, concat_ws(' ', case when b.puballtables then 'all' end, b.pubinsert, b.pubupdate, b.pubdelete, b.pubtruncate),
    (select pg_catalog.left(pg_catalog.md5(string_agg(concat_ws('|', x.schemaname, x.tablename, x.attnames::text, x.rowfilter), ',' order by x.schemaname, x.tablename)), 12) from pg_catalog.pg_publication_tables x where x.pubname = b.pubname))
    from pg_catalog.pg_publication b
  union all
  select format('job|%s|%s|%s|%s|%s|%s', j.jobname, j.schedule, j.database, j.username, pg_catalog.left(pg_catalog.md5(j.command), 12), j.active) from cron.job j
  union all
  select format('migration|%s', m.line) from pg_catalog.unnest(pg_catalog.xpath('/table/row/line/text()',
    case when pg_catalog.to_regclass('supabase_migrations.schema_migrations') is null then '<table/>'::xml
      else pg_catalog.query_to_xml('select version || ''|'' || left(md5(m::text), 12) as line from supabase_migrations.schema_migrations as m', false, false, '') end)) as m(line)
  union all
  select format('bucket|%s|public=%s|limit=%s|types=%s', b.id, b.public, coalesce(b.file_size_limit::text, 'none'), coalesce(pg_catalog.array_to_string(b.allowed_mime_types, ' '), 'all')) from storage.buckets b
)
select line from lines
union all
select format('whole|%s', count(*)) from lines
order by 1;
