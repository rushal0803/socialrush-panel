-- Only synthetic identities and balances. No external providers.
\set ON_ERROR_STOP on
do $$ begin if current_database()<>'ai_migration_rehearsal' then raise exception 'REHEARSAL_DATABASE_REQUIRED';end if;end $$;
insert into socialrush_ai.mock_budget_policy(daily_paise_cap,daily_attempt_cap) values(100,100);
set role service_role;
select public.assert_true(socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001','seed','grant',10)=10,'AI balance seeded independently');
select public.assert_true(socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000002','seed','grant',5)=5,'other balance seeded independently');
do $$ declare k text;begin
 foreach k in array array['reserve_rehearsal','refund_rehearsal'] loop
  begin
   perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000001',k,'grant',1);
   raise exception 'Reserved key accepted';
  exception when invalid_parameter_value then
   if sqlerrm<>'RESERVED_CREDIT_EVENT_KEY' then raise;end if;
  end;
 end loop;
end $$;
select public.assert_true((socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','rehearsal',repeat('a',64),'caption')->>'claimed')::boolean,'reserve once');
select public.assert_true(not (socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','rehearsal',repeat('a',64),'caption')->>'claimed')::boolean,'reserve replay');
select public.assert_true(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000001','rehearsal','refund')='refunded','refund once');
select public.assert_true(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000001','rehearsal','refund')='refunded','refund replay');
reset role;
select public.assert_true(balance=10,'refunded balance intact') from socialrush_ai.credit_accounts where user_id='00000000-0000-4000-8000-000000000001';
select public.assert_true(count(*)=3,'one grant reserve refund') from socialrush_ai.credit_ledger where user_id='00000000-0000-4000-8000-000000000001';
begin;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
select public.assert_true(count(*)=1 and min(balance)=5,'authenticated account isolation') from socialrush_ai.credit_accounts;
select public.assert_true(count(*)=1,'authenticated ledger isolation') from socialrush_ai.credit_ledger;
commit;
select public.assert_true(balance=180,'AI operations leave real wallet fixture untouched') from public.profiles;

-- Populate each migration's relations to exercise dump/restore, including generated columns.
insert into socialrush_ai.mock_agencies(id,plan_id) values('rehearsal','agency');
insert into socialrush_ai.mock_agency_members values('rehearsal','00000000-0000-4000-8000-000000000001','Synthetic member','owner');
insert into socialrush_ai.mock_fixture_identities(user_id,role,blocked,anonymous,agency_id) values('00000000-0000-4000-8000-000000000001','customer',false,false,'rehearsal');
insert into socialrush_ai.mock_revenue_owners(user_id) values('00000000-0000-4000-8000-000000000002');
insert into socialrush_ai.mock_revenue_months values('00000000-0000-4000-8000-000000000002','2027-01-01',850,100,40,10,150,15,15,20000,1000,3000000,7500,null);
set role service_role;
select public.assert_true(socialrush_ai.record_mock_attempt('00000000-0000-4000-8000-000000000001'),'attempt counter seeded');
select socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000001','saved',repeat('b',64),'caption');
select public.assert_true(socialrush_ai.finalize_mock_result('00000000-0000-4000-8000-000000000001','saved','[MOCK ONLY] Rehearsal result')='completed','durable result saved');
select socialrush_ai.save_growth_plan('00000000-0000-4000-8000-000000000001','plan','{"fixture":true}','{"fixture":true}');
select socialrush_ai.set_growth_task('00000000-0000-4000-8000-000000000001','plan',1,true,0);
select socialrush_ai.apply_mock_subscription('00000000-0000-4000-8000-000000000001','{"eventId":"upgrade","action":"checkout","planId":"agency","outcome":"success"}',0);
select socialrush_ai.apply_mock_agency('rehearsal','00000000-0000-4000-8000-000000000001','{"eventId":"client","action":"addClient","clientId":"sample","name":"Synthetic client","platform":"Instagram","goal":"Demo"}',0);
select socialrush_ai.apply_mock_agency('rehearsal','00000000-0000-4000-8000-000000000001','{"eventId":"report","action":"generateReport","clientId":"sample"}',1);
select socialrush_ai.save_mock_revenue_scenario('00000000-0000-4000-8000-000000000002','target','Synthetic target',0,0,201,0);
reset role;
select public.assert_true(balance=9,'saved generation charged once') from socialrush_ai.credit_accounts where user_id='00000000-0000-4000-8000-000000000001';
select public.assert_true(balance=180,'all new workspace writes isolated from wallet') from public.profiles;

-- Exercise the new shared allocation after all older workspace fixtures exist.
set role service_role;
select public.assert_true((socialrush_ai.read_unified_subscription('00000000-0000-4000-8000-000000000001')->'unifiedCredits'->>'remaining')::integer=600,'unified agency monthly allowance');
select socialrush_ai.reserve_unified_generation('00000000-0000-4000-8000-000000000001','unified',repeat('c',64),'caption');
select public.assert_true(socialrush_ai.finish_unified_generation('00000000-0000-4000-8000-000000000001','unified','complete','[MOCK ONLY] unified rehearsal')='completed','unified result saved');
select public.assert_true((socialrush_ai.unified_studio_snapshot('00000000-0000-4000-8000-000000000001')->>'balance')::integer=599,'unified debit persisted');
reset role;
select public.assert_true(balance=9,'legacy AI ledger untouched by unified operations') from socialrush_ai.credit_accounts where user_id='00000000-0000-4000-8000-000000000001';
select public.assert_true(balance=180,'wallet unaffected by unified operations') from public.profiles;
