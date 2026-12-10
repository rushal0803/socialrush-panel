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
