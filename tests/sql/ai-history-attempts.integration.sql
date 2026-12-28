-- Phase 1E fixture schema install and fixed-minute exact-count checks.
\set ON_ERROR_STOP on
do $$ begin
  if current_database()<>'ai_credit_fixture' then raise exception 'Fixture database required'; end if;
end $$;
\ir ../../db/ai-review/003_generation_history_attempts.sql
-- Freeze the transaction only for exact bucket checks by seeding current bucket
-- and testing in a tight loop. The separate JS fixture tests committed calls.
insert into auth.users values('00000000-0000-4000-8000-000000000020');
set role service_role;
do $$ declare n integer:=0; v_start timestamptz:=date_trunc('minute',clock_timestamp()); begin
  for i in 1..21 loop
    if socialrush_ai.record_mock_attempt('00000000-0000-4000-8000-000000000020') then n:=n+1; end if;
  end loop;
  if date_trunc('minute',clock_timestamp())=v_start and n<>20 then raise exception 'Attempt limit failed'; end if;
end $$;
reset role;
select 'AI_HISTORY_SCHEMA_FIXTURE_PASS' as result;
