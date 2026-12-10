\set ON_ERROR_STOP on
do $$ begin if current_database()<>'ai_credit_fixture' then raise exception 'Fixture database required';end if;end $$;
\ir ../../db/ai-review/008_secure_fixture_identities.sql
insert into auth.users values
 ('00000000-0000-4000-8000-000000000081'),('00000000-0000-4000-8000-000000000082'),('00000000-0000-4000-8000-000000000083'),('00000000-0000-4000-8000-000000000084'),('00000000-0000-4000-8000-000000000085'),('00000000-0000-4000-8000-000000000086'),('00000000-0000-4000-8000-000000000087');
insert into socialrush_ai.mock_agencies(id,plan_id) values('secure-a','agency'),('secure-b','agency');
insert into socialrush_ai.mock_agency_members values
 ('secure-a','00000000-0000-4000-8000-000000000081','Fixture agency owner','owner'),
 ('secure-b','00000000-0000-4000-8000-000000000082','Other agency owner','owner'),
 ('secure-a','00000000-0000-4000-8000-000000000086','Fixture analyst','analyst');
insert into socialrush_ai.mock_agency_clients(agency_id,id,name,platform,goal) values('secure-a','fixture-client','Synthetic client A','Instagram','Demo'),('secure-b','other-client','Synthetic client B','LinkedIn','Demo');
insert into socialrush_ai.mock_fixture_identities(user_id,role,blocked,anonymous,agency_id) values
 ('00000000-0000-4000-8000-000000000081','customer',false,false,'secure-a'),
 ('00000000-0000-4000-8000-000000000082','customer',false,false,'secure-b'),
 ('00000000-0000-4000-8000-000000000083','owner',false,false,null),
 ('00000000-0000-4000-8000-000000000084','customer',true,false,null),
 ('00000000-0000-4000-8000-000000000085','customer',false,true,null),
 ('00000000-0000-4000-8000-000000000086','customer',false,false,'secure-a'),
 ('00000000-0000-4000-8000-000000000087','owner',false,false,null);
insert into socialrush_ai.mock_revenue_owners(user_id) values('00000000-0000-4000-8000-000000000083'),('00000000-0000-4000-8000-000000000087');
insert into socialrush_ai.mock_revenue_months
select o.user_id,m.period,m.free_count,m.creator_count,m.business_count,m.agency_count,m.opening_paid,m.new_paid,m.churned_paid,m.visitors,m.signups,m.acquisition_spend_paise,m.gross_margin_bps,m.month1_retained
from socialrush_ai.mock_revenue_months m cross join (values('00000000-0000-4000-8000-000000000083'::uuid),('00000000-0000-4000-8000-000000000087'::uuid)) o(user_id)
where m.user_id='00000000-0000-4000-8000-000000000074';
set role service_role;
select socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000081','seed','grant',10);
select socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000082','seed','grant',10);
reset role;

-- Attack the reserved event namespaces before and during a lifecycle operation.
insert into auth.users values('00000000-0000-4000-8000-000000000088');
set role service_role;
select socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000088','seed','grant',10);
do $$ declare k text;begin
 foreach k in array array['reserve_collision','refund_collision'] loop
  begin
   perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000088',k,'grant',1);
   raise exception 'Reserved namespace accepted';
  exception when invalid_parameter_value then
   if sqlerrm<>'RESERVED_CREDIT_EVENT_KEY' then raise;end if;
  end;
 end loop;
end $$;
select public.ai_assert((socialrush_ai.reserve_mock_generation('00000000-0000-4000-8000-000000000088','collision',repeat('a',64),'caption')->>'claimed')::boolean,'reserve namespace exclusive');
do $$ begin
 begin
  perform socialrush_ai.apply_credit_event('00000000-0000-4000-8000-000000000088','refund_collision','grant',1);
  raise exception 'Refund namespace accepted';
 exception when invalid_parameter_value then
  if sqlerrm<>'RESERVED_CREDIT_EVENT_KEY' then raise;end if;
 end;
end $$;
select public.ai_assert(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000088','collision','refund')='refunded','refund remains possible');
select public.ai_assert(socialrush_ai.finish_mock_generation('00000000-0000-4000-8000-000000000088','collision','refund')='refunded','refund replay');
select public.ai_assert(balance=10,'exact original balance restored') from socialrush_ai.credit_accounts where user_id='00000000-0000-4000-8000-000000000088';
select public.ai_assert(count(*)=3,'one seed, reserve, refund') from socialrush_ai.credit_ledger where user_id='00000000-0000-4000-8000-000000000088';
do $$ begin
 begin
  update socialrush_ai.mock_fixture_identities set role='owner';
  raise exception 'Identity mutation accepted';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
set role authenticated;
do $$ begin
 begin
  perform socialrush_ai.read_mock_fixture_identity('00000000-0000-4000-8000-000000000081');
  raise exception 'Identity read accepted';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
