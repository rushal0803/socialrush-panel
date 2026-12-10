-- Disposable migration rehearsal only. Run after existing manual wallet fixture.
\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'ai_migration_rehearsal' or current_setting('server_version_num')::int<160000 or exists(select 1 from pg_namespace where nspname='socialrush_ai') then
  raise exception 'REHEARSAL_DATABASE_REQUIRED';
 end if;
end $$;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as
 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
insert into auth.users values
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002');
select public.assert_true(balance=180,'existing wallet baseline') from public.profiles;
