\set ON_ERROR_STOP on
do $$ begin if current_database()<>'ai_credit_fixture' then raise exception 'FIXTURE_REQUIRED';end if;end $$;
\ir ../../db/ai-review/009_unified_entitlements.sql
insert into auth.users values ('00000000-0000-4000-8000-000000000091'),('00000000-0000-4000-8000-000000000092'),('00000000-0000-4000-8000-000000000093'),('00000000-0000-4000-8000-000000000094');
insert into socialrush_ai.mock_agencies(id,plan_id) values('unified-sql','agency'),('unified-http','agency');
insert into socialrush_ai.mock_agency_members values
 ('unified-sql','00000000-0000-4000-8000-000000000091','Synthetic SQL owner','owner'),
 ('unified-http','00000000-0000-4000-8000-000000000093','Synthetic HTTP owner','owner');
insert into socialrush_ai.mock_agency_clients(agency_id,id,name,platform,goal) values
 ('unified-sql','client','Synthetic SQL client','Instagram','Demo'),
 ('unified-http','client','Synthetic HTTP client','Instagram','Demo');
insert into socialrush_ai.mock_fixture_identities(user_id,role,blocked,anonymous,agency_id) values
 ('00000000-0000-4000-8000-000000000091','customer',false,false,'unified-sql'),
 ('00000000-0000-4000-8000-000000000092','customer',false,false,null),
 ('00000000-0000-4000-8000-000000000093','customer',false,false,'unified-http'),
 ('00000000-0000-4000-8000-000000000094','customer',false,false,null);
