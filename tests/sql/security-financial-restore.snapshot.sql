\set ON_ERROR_STOP on
SET timezone='UTC';
SET datestyle='ISO, YMD';
DO $guard$ BEGIN IF current_database() NOT IN ('security_rpc_fixture','security_rpc_restore_fixture') THEN RAISE EXCEPTION 'DISPOSABLE_FINANCIAL_FIXTURE_REQUIRED'; END IF; END $guard$;
-- Compare table row counts and canonical row hashes for every non-system fixture table.
SELECT format('SELECT %L, count(*), md5(coalesce(string_agg(to_jsonb(t)::text,E''\n'' ORDER BY to_jsonb(t)::text),'''')) FROM %I.%I t;',n.nspname||'.'||c.relname,n.nspname,c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private','auth','billing_review') AND c.relkind='r' ORDER BY n.nspname,c.relname
\gexec
-- Exclude OIDs, which necessarily change across restore. Include effective privileges and function source.
SELECT 'fn',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),md5(pg_get_functiondef(p.oid)),p.prosecdef,p.proconfig,
 has_function_privilege('anon',p.oid,'EXECUTE'),has_function_privilege('authenticated',p.oid,'EXECUTE'),has_function_privilege('service_role',p.oid,'EXECUTE')
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private','auth','billing_review') AND p.prokind='f'
ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid);
-- Test privileges individually: comma-separated has_table_privilege checks ANY, not ALL.
SELECT 'table',n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private','auth','billing_review') AND c.relkind='r' ORDER BY n.nspname,c.relname;
-- Canonical ACL expansion treats NULL as the object default; preserves grantor, grantee, privilege and grant option.
SELECT 'table-acl',n.nspname,c.relname,pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
WHERE n.nspname IN ('public','private','auth','billing_review') AND c.relkind='r' ORDER BY n.nspname,c.relname,4,5,6,7;
SELECT 'table-access',n.nspname,c.relname,r.role_name,v.privilege,has_table_privilege(r.role_name,c.oid,v.privilege)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN (VALUES('anon'),('authenticated'),('service_role')) r(role_name)
CROSS JOIN (VALUES('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')) v(privilege)
WHERE n.nspname IN ('public','private','auth','billing_review') AND c.relkind='r' ORDER BY n.nspname,c.relname,r.role_name,v.privilege;
SELECT 'schema-access',n.nspname,r.role_name,v.privilege,has_schema_privilege(r.role_name,n.oid,v.privilege)
FROM pg_namespace n CROSS JOIN (VALUES('anon'),('authenticated'),('service_role')) r(role_name)
CROSS JOIN (VALUES('USAGE'),('CREATE')) v(privilege)
WHERE n.nspname IN ('public','private','auth','billing_review') ORDER BY n.nspname,r.role_name,v.privilege;
SELECT 'function-owner-acl',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),pg_get_userbyid(p.proowner)
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private','auth','billing_review') AND p.prokind='f'
ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid);
SELECT 'function-acl',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
WHERE n.nspname IN ('public','private','auth','billing_review') AND p.prokind='f' ORDER BY n.nspname,p.proname,4,5,6,7,8;
SELECT 'schema-acl',n.nspname,pg_get_userbyid(n.nspowner),pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable
FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
WHERE n.nspname IN ('public','private','auth','billing_review') ORDER BY n.nspname,3,4,5,6,7;
SELECT 'index',schemaname,tablename,indexname,indexdef FROM pg_indexes WHERE schemaname IN ('public','private','auth','billing_review') ORDER BY schemaname,tablename,indexname;
SELECT 'constraint',n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private','auth','billing_review') ORDER BY n.nspname,c.relname,k.conname;
SELECT 'trigger',n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private','auth','billing_review') AND NOT t.tgisinternal ORDER BY n.nspname,c.relname,t.tgname;
SELECT 'policy',schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname IN ('public','private','auth','billing_review') ORDER BY schemaname,tablename,policyname;
