\set ON_ERROR_STOP on
do $$ begin if current_database()<>'ai_credit_fixture' then raise exception 'Fixture database required'; end if; end $$;
\ir ../../db/ai-review/006_mock_agencies.sql
insert into auth.users values
 ('00000000-0000-4000-8000-000000000061'),('00000000-0000-4000-8000-000000000062'),('00000000-0000-4000-8000-000000000063'),('00000000-0000-4000-8000-000000000064'),('00000000-0000-4000-8000-000000000065'),
 ('00000000-0000-4000-8000-000000000066'),('00000000-0000-4000-8000-000000000067'),('00000000-0000-4000-8000-000000000068');
insert into socialrush_ai.mock_agencies(id,plan_id) values ('sql-agency','agency'),('sql-other','agency'),('sql-business','business'),('browser-agency','agency'),('browser-other','agency');
insert into socialrush_ai.mock_agency_members values
 ('sql-agency','00000000-0000-4000-8000-000000000061','Demo Owner','owner'),
 ('sql-agency','00000000-0000-4000-8000-000000000062','Demo Manager','manager'),
 ('sql-agency','00000000-0000-4000-8000-000000000063','Demo Analyst','analyst'),
 ('sql-other','00000000-0000-4000-8000-000000000064','Other Owner','owner'),
 ('sql-business','00000000-0000-4000-8000-000000000065','Business Owner','owner'),
 ('browser-agency','00000000-0000-4000-8000-000000000066','Demo Owner','owner'),
 ('browser-agency','00000000-0000-4000-8000-000000000067','Demo Manager','manager'),
 ('browser-other','00000000-0000-4000-8000-000000000068','Other Owner','owner');
insert into socialrush_ai.mock_agency_clients(agency_id,id,name,platform,goal,reach,previous_reach,interactions,leads)
select a.id,c.id,c.name,c.platform,c.goal,c.reach,c.previous_reach,c.interactions,c.leads
from (values ('sql-agency'),('browser-agency')) a(id)
cross join (values ('bakery','Maple Bakery','Instagram','Local awareness',12000,10000,420,18),('cycle','City Cycle Repair','Facebook','Qualified inquiries',8500,8000,255,12),('studio','North Design Studio','LinkedIn','Brand credibility',6000,5000,180,7)) c(id,name,platform,goal,reach,previous_reach,interactions,leads);
