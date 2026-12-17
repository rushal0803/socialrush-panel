\set ON_ERROR_STOP on
do $$ begin if current_database()<>'ai_credit_fixture' then raise exception 'Fixture database required';end if;end $$;
\ir ../../db/ai-review/007_mock_revenue.sql
insert into auth.users values ('00000000-0000-4000-8000-000000000071'),('00000000-0000-4000-8000-000000000072'),('00000000-0000-4000-8000-000000000073'),('00000000-0000-4000-8000-000000000074'),('00000000-0000-4000-8000-000000000075');
insert into socialrush_ai.mock_revenue_owners(user_id) values ('00000000-0000-4000-8000-000000000071'),('00000000-0000-4000-8000-000000000072'),('00000000-0000-4000-8000-000000000074'),('00000000-0000-4000-8000-000000000075');
insert into socialrush_ai.mock_revenue_months
select o.user_id,m.period::date,m.free_count,m.creator_count,m.business_count,m.agency_count,m.opening_paid,m.new_paid,m.churned_paid,m.visitors,m.signups,m.spend,m.margin,m.retained
from socialrush_ai.mock_revenue_owners o cross join (values
 ('2027-01-01',680,80,32,8,110,20,10,15000,800,2500000,7500,16),
 ('2027-02-01',790,100,40,10,120,40,10,18000,900,4000000,7500,30),
 ('2027-03-01',850,100,40,10,150,15,15,20000,1000,3000000,7500,null::integer)
) m(period,free_count,creator_count,business_count,agency_count,opening_paid,new_paid,churned_paid,visitors,signups,spend,margin,retained);
