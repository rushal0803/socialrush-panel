-- Run after the Phase 1B fixture, in the same disposable database only.
\set ON_ERROR_STOP on
do $$ begin
  if current_database() <> 'ai_credit_fixture' then raise exception 'Fixture database required'; end if;
end $$;
\ir ../../db/ai-review/002_generation_lifecycle.sql
insert into auth.users values
('00000000-0000-4000-8000-000000000003'),
('00000000-0000-4000-8000-000000000004'),
('00000000-0000-4000-8000-000000000005'),
('00000000-0000-4000-8000-000000000006'),
('00000000-0000-4000-8000-000000000007'),
('00000000-0000-4000-8000-000000000008');

-- No budget configuration is fail-closed.
set role service_role;
do $$ begin
  begin
    perform socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','disabled',repeat('a',64),'caption');
    raise exception 'Unexpected admission';
  exception when invalid_parameter_value then
    if sqlerrm <> 'AI_BUDGET_DISABLED' then raise; end if;
  end;
end $$;
reset role;
insert into socialrush_ai.mock_budget_policy(daily_paise_cap,daily_attempt_cap) values(1000,1000);

set role service_role;
select public.ai_assert((socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','ok',repeat('a',64),'reel-script')->>'claimed')::boolean,'fresh reservation');
select public.ai_assert(not (socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','ok',repeat('a',64),'reel-script')->>'claimed')::boolean,'replay no claim');
select public.ai_assert(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000001','ok','complete')='completed','completion');
select public.ai_assert(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000001','ok','refund')='completed','terminal state immutable');
select public.ai_assert(balance=5,'completion charged once') from socialrush_ai.credit_accounts where user_id='00000000-0000-4000-8000-000000000001';
select socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','failure',repeat('b',64),'content-calendar');
select public.ai_assert(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000001','failure','refund')='refunded','failure refunded');
select public.ai_assert(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000001','failure','refund')='refunded','refund replay');
select public.ai_assert(balance=5,'refund exactly once') from socialrush_ai.credit_accounts where user_id='00000000-0000-4000-8000-000000000001';
select public.ai_assert(estimated_paise=7 and attempts=2,'refund does not reopen budget') from socialrush_ai.mock_daily_budget;

do $$ begin
  begin
    perform socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','ok',repeat('b',64),'reel-script');
    raise exception 'Conflicting request accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'GENERATION_CONFLICT' then raise; end if;
  end;
  begin
    perform socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','overspend',repeat('a',64),'growth-plan');
    raise exception 'Overspend accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'INSUFFICIENT_AI_CREDITS' then raise; end if;
  end;
end $$;

-- Recovery after the admission transaction is committed.
select socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','interrupted',repeat('c',64),'caption');
select socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000002','late',repeat('c',64),'caption');
select public.ai_assert(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000001','interrupted','recover')='reserved','fresh reservation not recovered');
reset role;
-- Simulate clock expiry in the fixture; no waiting or external provider.
update socialrush_ai.generation_reservations set expires_at=clock_timestamp()-interval '1 second' where request_id in ('interrupted','late');
set role service_role;
select public.ai_assert(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000002','late','complete')='refunded','late completion refunds');
select public.ai_assert(socialrush_ai.recover_one_mock_generation()='refunded','interrupted reservation recovered');
select public.ai_assert(socialrush_ai.recover_one_mock_generation()='none','no duplicate recovery');
select public.ai_assert(balance=5,'recovered balance') from socialrush_ai.credit_accounts where user_id='00000000-0000-4000-8000-000000000001';

-- Rate cap shared by all callers to database, terminal attempts still count.
select socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000003','seed','grant',100);
do $$ begin
  for i in 1..10 loop
    perform socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000003','rate'||i,repeat('d',64),'caption');
  end loop;
  begin
    perform socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000003','rate11',repeat('d',64),'caption');
    raise exception 'Rate cap bypassed';
  exception when invalid_parameter_value then
    if sqlerrm <> 'AI_RATE_LIMIT' then raise; end if;
  end;
end $$;
-- Outstanding refund headroom cannot be consumed by subsequent grants.
select socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000004','seed','grant',10);
select socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000004','headroom',repeat('e',64),'growth-plan');
do $$ begin
  for i in 1..9 loop
    perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000004','top'||i,'grant',10000);
  end loop;
  perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000004','top10','grant',9990);
  begin
    perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000004','overflow','grant',1);
    raise exception 'Refund headroom bypassed';
  exception when invalid_parameter_value then
    if sqlerrm <> 'AI_CREDIT_HEADROOM' then raise; end if;
  end;
end $$;
select public.ai_assert(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000004','headroom','refund')='refunded','refund at cap');
select public.ai_assert(balance=100000,'cap maintained') from socialrush_ai.credit_accounts where user_id='00000000-0000-4000-8000-000000000004';
select socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000005','seed','grant',5);
select socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000006','seed','grant',2);
select socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000007','seed','grant',2);
select socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000008','seed','grant',2);
reset role;

-- Authorization: customer cannot call lifecycle functions, change policy or read private rows.
set role authenticated;
do $$ begin
  begin
    perform socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000002','forged',repeat('a',64),'caption');
    raise exception 'Customer reserve accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000001','ok','refund');
    raise exception 'Customer refund accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform socialrush_ai.recover_one_mock_generation();
    raise exception 'Customer recovery accepted';
  exception when insufficient_privilege then null; end;
  begin
    update socialrush_ai.mock_budget_policy set daily_paise_cap=99999;
    raise exception 'Customer budget update accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from socialrush_ai.generation_reservations;
    raise exception 'Customer reservation read accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$ begin
  begin
    perform socialrush_ai.recover_one_mock_generation();
    raise exception 'Anonymous recovery accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'AI_GENERATION_LIFECYCLE_FIXTURE_PASS' as result;
