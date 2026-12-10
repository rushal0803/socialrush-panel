-- Run ONLY against a fresh disposable PostgreSQL database. No network providers.
\set ON_ERROR_STOP on
do $$ begin
  if current_database() <> 'ai_credit_fixture' then raise exception 'Fixture database required'; end if;
end $$;
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
\ir ../../db/ai-review/001_credit_ledger.sql

create function public.ai_assert(ok boolean, message text) returns void language plpgsql as
'begin if ok is distinct from true then raise exception ''Assertion failed: %'', message; end if; end';

-- Server-side events, separate identities, exact replay and rollback.
begin;
set local role service_role;
select public.ai_assert(socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001','grant1','grant',10)=10,'grant');
select public.ai_assert(socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001','use1','consume',3)=7,'consume');
select public.ai_assert(socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001','use1','consume',3)=7,'replay');
select public.ai_assert(socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000002','grant1','grant',2)=2,'separate account');
do $$ begin
  begin
    perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001','use1','consume',4);
    raise exception 'Conflict was accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'CREDIT_EVENT_CONFLICT' then raise; end if;
  end;
  begin
    perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001','use2','consume',8);
    raise exception 'Overspend was accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'INSUFFICIENT_AI_CREDITS' then raise; end if;
  end;
  begin
    perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001','bad','grant',null);
    raise exception 'Null units accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'INVALID_CREDIT_EVENT' then raise; end if;
  end;
  begin
    update socialrush_ai.credit_ledger set units=1;
    raise exception 'Ledger mutation accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- Check persistence across transaction boundaries and customer isolation.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select public.ai_assert((select balance from socialrush_ai.credit_accounts)=7,'persisted own balance');
select public.ai_assert((select count(*) from socialrush_ai.credit_ledger)=2,'own ledger only, no replay or failed event');
select public.ai_assert(not exists(select 1 from socialrush_ai.credit_accounts where user_id='00000000-0000-4000-8000-000000000002'),'cannot read other account');
do $$ begin
  begin
    update socialrush_ai.credit_accounts set balance=100;
    raise exception 'Customer balance mutation accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into socialrush_ai.credit_ledger(user_id,event_key,event_kind,units,balance_after)
      values('00000000-0000-4000-8000-000000000001','fake','grant',10,17);
    raise exception 'Customer ledger insert accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001','fake','grant',10);
    raise exception 'Customer credit RPC accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
select public.ai_assert((select balance from socialrush_ai.credit_accounts)=2,'second customer isolated');
set local request.jwt.claim.sub = '';
select public.ai_assert((select count(*) from socialrush_ai.credit_accounts)=0,'missing identity denied');
commit;

begin;
set local role anon;
do $$ begin
  begin
    perform count(*) from socialrush_ai.credit_accounts;
    raise exception 'Anonymous read accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001','anon','grant',10);
    raise exception 'Anonymous credit RPC accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;
select 'AI_CREDIT_FIXTURE_PASS' as result;
