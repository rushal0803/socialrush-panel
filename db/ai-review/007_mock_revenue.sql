-- REVIEW ONLY: synthetic revenue data in disposable PostgreSQL. Never a production migration.
create table socialrush_ai.mock_revenue_owners(
 user_id uuid primary key references auth.users(id),
 revision integer not null default 0 check(revision between 0 and 20)
);
create table socialrush_ai.mock_revenue_months(
 user_id uuid not null references socialrush_ai.mock_revenue_owners(user_id),
 period date not null check(extract(day from period)=1),
 free_count integer not null check(free_count between 0 and 100000),
 creator_count integer not null check(creator_count between 0 and 100000),
 business_count integer not null check(business_count between 0 and 100000),
 agency_count integer not null check(agency_count between 0 and 100000),
 opening_paid integer not null check(opening_paid between 0 and 300000),
 new_paid integer not null check(new_paid between 0 and 300000),
 churned_paid integer not null check(churned_paid between 0 and opening_paid),
 visitors integer not null check(visitors between 0 and 1000000),
 signups integer not null check(signups between new_paid and visitors),
 acquisition_spend_paise bigint not null check(acquisition_spend_paise between 0 and 100000000000),
 gross_margin_bps integer not null check(gross_margin_bps between 0 and 10000),
 month1_retained integer check(month1_retained between 0 and new_paid),
 primary key(user_id,period),
 check(opening_paid+new_paid-churned_paid=creator_count+business_count+agency_count)
);
create table socialrush_ai.mock_revenue_scenarios(
 user_id uuid not null references socialrush_ai.mock_revenue_owners(user_id),
 scenario_id text not null check(scenario_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 revision integer not null check(revision between 1 and 20),
 name text not null check(char_length(btrim(name)) between 1 and 80),
 creator_count integer not null check(creator_count between 0 and 100000),
 business_count integer not null check(business_count between 0 and 100000),
 agency_count integer not null check(agency_count between 0 and 100000),
 -- Prices versioned in the v1 synthetic catalog; no caller-supplied amount.
 mrr_paise bigint generated always as (creator_count::bigint*99900+business_count::bigint*199900+agency_count::bigint*499900) stored,
 primary key(user_id,scenario_id),unique(user_id,revision)
);
do $$ declare t text;begin
 foreach t in array array['mock_revenue_owners','mock_revenue_months','mock_revenue_scenarios'] loop
  execute format('alter table socialrush_ai.%I enable row level security',t);
  execute format('revoke all on socialrush_ai.%I from public,anon,authenticated,service_role',t);
  execute format('create policy fixture_service on socialrush_ai.%I for all to service_role using(true) with check(true)',t);
 end loop;
end $$;
grant select,update on socialrush_ai.mock_revenue_owners to service_role;
grant select on socialrush_ai.mock_revenue_months to service_role;
grant select,insert on socialrush_ai.mock_revenue_scenarios to service_role;
create function socialrush_ai.read_mock_revenue(p_user uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare rev integer;
begin
 select revision into rev from socialrush_ai.mock_revenue_owners where user_id=p_user;
 if not found then raise exception 'OWNER_REQUIRED';end if;
 return jsonb_build_object('ownerId',p_user::text,'revision',rev,
 'months',coalesce((select jsonb_agg(jsonb_build_object('period',to_char(m.period,'YYYY-MM'),'month1Retained',m.month1_retained,'input',jsonb_build_object('counts',jsonb_build_object('free',m.free_count,'creator',m.creator_count,'business',m.business_count,'agency',m.agency_count),'openingPaid',m.opening_paid,'newPaid',m.new_paid,'churnedPaid',m.churned_paid,'visitors',m.visitors,'signups',m.signups,'acquisitionSpendPaise',m.acquisition_spend_paise,'grossMarginBps',m.gross_margin_bps)) order by m.period) from socialrush_ai.mock_revenue_months m where m.user_id=p_user),'[]'::jsonb),
 'scenarios',coalesce((select jsonb_agg(jsonb_build_object('id',s.scenario_id,'name',s.name,'counts',jsonb_build_object('creator',s.creator_count,'business',s.business_count,'agency',s.agency_count),'totalPaise',s.mrr_paise) order by s.revision) from socialrush_ai.mock_revenue_scenarios s where s.user_id=p_user),'[]'::jsonb));
end $$;
create function socialrush_ai.save_mock_revenue_scenario(p_user uuid,p_id text,p_name text,p_creator integer,p_business integer,p_agency integer,p_revision integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare rev integer;prior socialrush_ai.mock_revenue_scenarios%rowtype;
begin
 if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,64}$' or p_name is null or char_length(p_name)>80 or char_length(btrim(p_name))=0 or p_creator is null or p_business is null or p_agency is null or p_creator not between 0 and 100000 or p_business not between 0 and 100000 or p_agency not between 0 and 100000 or p_revision is null or p_revision not between 0 and 20 then raise exception 'INVALID_SCENARIO';end if;
 select revision into rev from socialrush_ai.mock_revenue_owners where user_id=p_user for update;
 if not found then raise exception 'OWNER_REQUIRED';end if;
 select * into prior from socialrush_ai.mock_revenue_scenarios where user_id=p_user and scenario_id=p_id;
 if found then
  if prior.name is distinct from btrim(p_name) or prior.creator_count is distinct from p_creator or prior.business_count is distinct from p_business or prior.agency_count is distinct from p_agency then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return socialrush_ai.read_mock_revenue(p_user);
 end if;
 if rev<>p_revision then raise exception 'SCENARIO_CONFLICT';end if;
 if rev>=20 then raise exception 'SCENARIO_LIMIT';end if;
 insert into socialrush_ai.mock_revenue_scenarios(user_id,scenario_id,revision,name,creator_count,business_count,agency_count) values(p_user,p_id,rev+1,btrim(p_name),p_creator,p_business,p_agency);
 update socialrush_ai.mock_revenue_owners set revision=rev+1 where user_id=p_user;
 return socialrush_ai.read_mock_revenue(p_user);
end $$;
revoke all on function socialrush_ai.read_mock_revenue(uuid),socialrush_ai.save_mock_revenue_scenario(uuid,text,text,integer,integer,integer,integer) from public,anon,authenticated,service_role;
grant execute on function socialrush_ai.read_mock_revenue(uuid),socialrush_ai.save_mock_revenue_scenario(uuid,text,text,integer,integer,integer,integer) to service_role;
