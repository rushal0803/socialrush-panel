-- Canonical bounded fixture row fingerprints. No customer data.
select format('select %L,count(*),md5(coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text,''[]'')) from %I.%I t;',n.nspname||'.'||c.relname,n.nspname,c.relname)
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where c.relkind in ('r','p') and (n.nspname in ('auth','public') or (:'scope'='all' and n.nspname='socialrush_ai'))
order by n.nspname,c.relname
\gexec
